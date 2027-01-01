import {
  digestJson,
  FIXED_DIGEST,
  sha256,
  type CapturePageTest,
  type CaptureRowImage,
  type ProfileRecord,
} from "@visonaut/protocol";
import { createGitHubClient, GitHubUnavailableError, SecurityError } from "@visonaut/security";
import {
  ConflictError,
  IncompleteError,
  maximumImageRegistrationBatchSize,
  type ReferenceCaptureInput,
  type RunRow,
  type ValidatedImage,
} from "@visonaut/service";
import { storeCaptureProfiles } from "../profiles.ts";
import { recordEvent, resolveEvents } from "../operations/common.ts";
import { noteCause, type CountedCause } from "../operations/failure.ts";
import { assertConfiguredProject, type ApiContext } from "./context.js";
import { verifyAncestry, finalizeSubmittedComparison } from "./ingest.js";
import {
  checkedComparison,
  comparisonBuilder,
  currentReference,
  referenceReader,
  validateAdmittedMainReference,
  validateRunPage,
  type CheckedComparison,
  type CheckedRow,
} from "./local-comparison.ts";
import {
  capturePagesPointer,
  openCaptureInventory,
  writeCapturePages,
} from "../capture-inventory.ts";
import type { CapturePagesStream, CapturesPage } from "../capture-pages.ts";
import { inventoryPointer, openInventory } from "../inventory-records.ts";
import { relatedRunEvidence } from "./lineage.js";
import { failReplacedAttemptCheck, findPreRunCheck, requireVisualPlan } from "./pre-run.js";
import {
  ReplacedAttemptError,
  reconcileWorkflowJobSet,
  verifiedWorkflowContinuation,
  type ReconciledBundle,
} from "./workflow-reconcile.js";
import { stagedAttemptRetentionMs, stagedMaterializationLeaseMs } from "./workflow-retention.js";
import { eachStagedPage, evidenceImages, runPageUploads } from "./workflow-evidence.ts";
import { afterRestoreSql } from "../operations/recovery.ts";

interface StagedObjectMetadata {
  size: number;
  sha256?: ArrayBuffer;
}

interface MaterializationMeasurements {
  imageCount: number;
  imageBytes: number;
  registrationBatches: number;
  verificationMs: number;
  registrationMs: number;
  shardCommitMs: number;
}

interface StagedImageRecordsParams {
  context: ApiContext;
  runId: string;
  bundle: ReconciledBundle;
}

interface RegisterStagedImagesParams {
  context: ApiContext;
  /** The record of each staged image, by its digest. */
  records: ReadonlyMap<string, ValidatedImage>;
  /** The images that the job uploaded: each new or changed capture, and each mask. */
  uploads: ReadonlyMap<string, CaptureRowImage>;
  /** Each upload with the digest of a row. Each other upload is a mask. */
  originals: ReadonlySet<string>;
  currentRunImages: ReadonlyMap<string, StagedObjectMetadata>;
  measurements: MaterializationMeasurements;
}

interface MaterializeBundleParams {
  context: ApiContext;
  run: RunRow;
  bundle: ReconciledBundle;
  proof: string;
  currentRunImages: ReadonlyMap<string, StagedObjectMetadata>;
  measurements: MaterializationMeasurements;
}

/** Distinguish lost validated bytes from retryable GitHub or D1 failures. */
class StagedOriginalUnavailableError extends IncompleteError {}

// Six R2 operations match the Worker connection limit; batches stay byte-bounded.
const maximumMaterializationReads = 6;
const maximumMaterializationReadBytes = 8 * 1024 * 1024;
// R2 accepts at most 1,000 objects per list request.
const maximumR2ListPageSize = 1000;

function hexChecksum(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function listCurrentRunImages(context: ApiContext, runId: string) {
  const images = new Map<string, StagedObjectMetadata>();
  let cursor: string | undefined;
  while (true) {
    const page = await context.images.list({
      prefix: `runs/${runId}/images/`,
      limit: maximumR2ListPageSize,
      cursor,
    });
    for (const image of page.objects) {
      images.set(image.key, { size: image.size, sha256: image.checksums.sha256 });
    }
    if (!page.truncated) {
      return images;
    }
    if (!page.cursor || page.cursor === cursor) {
      throw new IncompleteError("The staged image inventory is incomplete.");
    }
    cursor = page.cursor;
  }
}

export function materializationBatchEnd(images: readonly { bytes: number }[], offset: number) {
  let end = offset;
  let batchBytes = 0;
  while (end < images.length && end - offset < maximumMaterializationReads) {
    const image = images[end];
    if (!image) throw new IncompleteError("The validated staged image set changed.");
    // A single image remains a batch when its declared size exceeds the cap.
    if (end > offset && batchBytes + image.bytes > maximumMaterializationReadBytes) break;
    batchBytes += image.bytes;
    end += 1;
  }
  return end;
}

async function leaseStagedSources(context: ApiContext, stagedRunId: string) {
  const target = await context.database
    .prepare(
      `SELECT repository_id, workflow_run_id, workflow_attempt, tested_sha, workflow_source_digest, created_at FROM ingest_staged_runs WHERE id = ? AND retention_state = 'live' AND submitted_at IS NOT NULL AND ${afterRestoreSql("ingest_staged_runs.created_at")}`,
    )
    .bind(stagedRunId)
    .first<{
      repository_id: string;
      workflow_run_id: string;
      workflow_attempt: number;
      tested_sha: string;
      workflow_source_digest: string;
      created_at: number;
    }>();
  if (!target || target.repository_id !== context.configuration.github.repositoryId) {
    throw new IncompleteError("The submitted workflow stage is unavailable.");
  }
  const now = Date.now();
  if (target.created_at <= now - stagedAttemptRetentionMs) {
    throw new IncompleteError("The submitted workflow stage expired before conversion.");
  }
  await context.database
    .prepare(
      "UPDATE ingest_staged_runs SET materialization_lease_until = MAX(COALESCE(materialization_lease_until, 0), ?) WHERE id = ? AND retention_state = 'live' AND submitted_at IS NOT NULL",
    )
    .bind(now + stagedMaterializationLeaseMs, stagedRunId)
    .run();
}

/**
 * The record of each staged image of the Submit job, by its digest, from the
 * staged image rows of D1. Each image must be a complete PNG image. The pages
 * check the size of each image, and the registration checks its bytes.
 */
async function stagedImageRecords({ context, runId, bundle }: StagedImageRecordsParams) {
  if (bundle.sourceRunId !== runId) {
    throw new IncompleteError("Submit must upload a fresh combined bundle for this attempt.");
  }
  const images = await evidenceImages(context, bundle.sourceRunId, bundle.jobId);
  // The records keep the order of the digest, so the registration batches stay the same.
  const records = new Map<string, ValidatedImage>();
  for (const image of images) {
    if (image.complete !== 1 || image.media_type !== "image/png") {
      throw new IncompleteError("A staged image differs from its validated page.");
    }
    records.set(image.digest, {
      id: image.image_id,
      runId,
      digest: image.digest,
      objectKey: image.object_key,
      contentType: image.media_type,
      bytes: image.bytes,
      width: image.width,
      height: image.height,
    });
  }
  return records;
}

/** Check the images that a page uploads against the staged image records. */
function checkPageUploads(
  uploads: ReadonlyMap<string, CaptureRowImage>,
  records: ReadonlyMap<string, ValidatedImage>,
) {
  for (const [digest, declared] of uploads) {
    const record = records.get(digest);
    if (!record) {
      throw new IncompleteError("The validated staged image set changed.");
    }
    if (
      record.bytes !== declared.bytes ||
      record.width !== declared.width ||
      record.height !== declared.height
    ) {
      throw new IncompleteError("A staged image differs from its validated page.");
    }
  }
}

/**
 * Verify the bytes of the staged images and register them, after the pages
 * checked each one. An upload with the digest of a row is an original, and
 * each other upload is a mask.
 */
async function registerStagedImages({
  context,
  records,
  uploads,
  originals,
  currentRunImages,
  measurements,
}: RegisterStagedImagesParams) {
  // Each upload has a record, so equal counts make equal sets. This check
  // comes before the bytes, so a changed set is not a lost original.
  if (records.size !== uploads.size) {
    throw new IncompleteError("The validated staged image set changed.");
  }
  const images = [...records.values()];
  const pending: ValidatedImage[] = [];
  const registerPending = async () => {
    if (!pending.length) return;
    const started = performance.now();
    await context.service.registerImages(pending.splice(0));
    measurements.registrationMs += performance.now() - started;
    measurements.registrationBatches += 1;
  };
  const verifyImage = async (image: ValidatedImage) => {
    // R2 checksums come from a validated PUT; older objects still need a body check.
    const metadata = currentRunImages.get(image.objectKey);
    const checksum = metadata?.sha256;
    if (metadata?.size === image.bytes && checksum && hexChecksum(checksum) === image.digest) {
      return image;
    }
    const stored = await context.images.get(image.objectKey);
    if (!stored || stored.size !== image.bytes) {
      throw new StagedOriginalUnavailableError("A validated original image is unavailable.");
    }
    const bytes = new Uint8Array(await stored.arrayBuffer());
    if ((await sha256(bytes)) !== image.digest) {
      throw new StagedOriginalUnavailableError("A validated original image changed after upload.");
    }
    return image;
  };
  for (let offset = 0; offset < images.length;) {
    const end = materializationBatchEnd(images, offset);
    const verificationStarted = performance.now();
    const results = await Promise.allSettled(images.slice(offset, end).map(verifyImage));
    measurements.verificationMs += performance.now() - verificationStarted;
    const verified: ValidatedImage[] = [];
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      verified.push(result.value);
    }
    // Register only after every image in the bounded batch passes verification.
    for (const image of verified) {
      pending.push(originals.has(image.digest) ? image : { ...image, role: "mask" });
      measurements.imageCount += 1;
      measurements.imageBytes += image.bytes;
      if (pending.length === maximumImageRegistrationBatchSize) {
        await registerPending();
      }
    }
    offset = end;
  }
  await registerPending();
}

/**
 * Store the capture list of a run from the staged pages of its Submit job, and
 * commit its one shard. The result has the count of its captures, and the
 * input of its comparison with the reference that the pass read.
 */
async function materializeBundle({
  context,
  run,
  bundle,
  proof,
  currentRunImages,
  measurements,
}: MaterializeBundleParams) {
  const { index } = bundle;
  await currentReference(context, index.reference, run.kind === "pull_request");
  const staged = { context, runId: bundle.sourceRunId, jobId: bundle.jobId, index };
  const records = await stagedImageRecords({ context, runId: run.id, bundle });
  const shardCommitStarted = performance.now();
  const verificationBefore = measurements.verificationMs;
  const registrationBefore = measurements.registrationMs;
  const pageUploads = runPageUploads();
  // An upload with the digest of a row is an original. Each other upload is a mask.
  const originals = new Set<string>();
  let captureCount = 0;
  // One test can have captures on two pages.
  const tests = new Map<string, CapturePageTest>();
  const references = await referenceReader(context, index.reference.snapshotId);
  // The pass also makes the comparison of the run, so no read of the committed
  // pages follows the seal.
  const comparison = comparisonBuilder(index.reference, references);
  // The writer checks a page when the next page arrives, so this holds the
  // checked rows of at most two pages.
  const checkedPages: CheckedRow[][] = [];
  let removed: ReferenceCaptureInput[] | undefined;
  // One pass checks each staged page against its reference, and gives it to
  // the writer with the kept image of each row. The pass holds one page of the
  // run and one page of the reference.
  const storedPages = async function* () {
    for await (const page of eachStagedPage(staged)) {
      const pageRows = await validateRunPage(page, references);
      checkedPages.push(pageRows);
      checkPageUploads(pageUploads.add(page), records);
      captureCount += page.rows.length;
      for (const test of page.tests) {
        if (!tests.has(test.id)) {
          tests.set(test.id, test);
        }
      }
      yield {
        page,
        images: page.rows.map((row, rowAt) => {
          const [, , , , , , , digest, , , , result] = row;
          if (records.has(digest)) {
            originals.add(digest);
          }
          // An unchanged capture keeps the image of its reference.
          const pageRow = pageRows[rowAt];
          const kept = pageRow?.kept ? pageRow.original : undefined;
          const image = kept?.image ?? records.get(digest);
          const mask = typeof result === "object" ? result.mask : undefined;
          const maskImageId = mask ? records.get(mask.digest)?.id : undefined;
          if (!image || (mask && !maskImageId)) {
            throw new IncompleteError("A capture lost its validated image.");
          }
          return maskImageId ? { image, maskImageId } : { image };
        }),
      };
    }
    removed = await references.finish();
  };
  const input: CapturePagesStream = {
    projectId: run.project_id,
    runId: run.id,
    testedSha: run.tested_sha,
    referenceSnapshotId: index.reference.snapshotId,
    // The index of the Submit job is the receipt of a run in pages.
    receipt: index,
    pages: storedPages(),
  };
  // The writer gives the validated captures of each page. The profile of each
  // changed capture goes to D1, and the run of each kept image gets a pin.
  const changedProfiles = new Map<string, ProfileRecord>();
  const imageRunIds = new Set<string>();
  const collect = ({ captures, profiles }: CapturesPage) => {
    const rows = checkedPages.shift();
    if (rows?.length !== captures.length) {
      throw new IncompleteError("The committed inventory differs from the verified submission.");
    }
    const changed = new Set<string>();
    for (const [at, capture] of captures.entries()) {
      const row = rows[at];
      if (row?.itemKey !== capture.itemKey || row.variantKey !== capture.variantKey) {
        throw new IncompleteError("The committed inventory differs from the verified submission.");
      }
      comparison.add(capture, row.original);
      imageRunIds.add(capture.image.runId);
      const localResult = capture.metadata.localResult;
      if (
        localResult !== null &&
        typeof localResult === "object" &&
        Object.hasOwn(localResult, "outcome") &&
        Reflect.get(localResult, "outcome") === "changed"
      ) {
        changed.add(capture.profileDigest);
      }
    }
    for (const profile of profiles) {
      if (changed.has(profile.digest)) {
        changedProfiles.set(profile.digest, profile);
      }
    }
  };
  let inventory = inventoryPointer(run);
  if (inventory) {
    // An earlier try stored the pages. The same pages and images give the same
    // index, so its digest proves the committed capture list.
    const pointer = await capturePagesPointer(input, collect);
    if (
      pointer.objectKey !== inventory.objectKey ||
      pointer.digest !== inventory.digest ||
      pointer.bytes !== inventory.bytes ||
      pointer.captureCount !== inventory.captureCount
    ) {
      throw new IncompleteError("The committed inventory differs from the verified submission.");
    }
  } else {
    inventory = await writeCapturePages(context.images, input, collect);
  }
  if (!removed) {
    throw new IncompleteError("The committed inventory differs from the verified submission.");
  }
  const comparisonInput = comparison.finish(removed);
  const { uploads } = pageUploads;
  await registerStagedImages({
    context,
    records,
    uploads,
    originals,
    currentRunImages,
    measurements,
  });
  // The Submit staging computed the bytes of the distinct row images from the
  // same pages, so the pass does not keep the digest of each row.
  const { declaredBytes } = bundle;
  await storeCaptureProfiles(context.database, [...changedProfiles.values()]);
  // The committed capture list, with the complete validation, one page at a time.
  const committed = await openCaptureInventory(context.images, inventory);
  const committedPages = async function* () {
    for await (const page of committed.pages()) {
      yield page.captures;
    }
  };
  await context.service.commitShard({
    runId: run.id,
    key: bundle.key,
    manifestDigest: bundle.manifestDigest,
    captures: committedPages(),
    inventory,
    imageRunIds: [...imageRunIds],
    localReferenceSnapshotId: index.reference.snapshotId,
    verifiedDiscovery: {
      executorDigest: FIXED_DIGEST,
      configurationDigest: FIXED_DIGEST,
      inventoryDigest: await digestJson(
        [...tests.values()].map(({ id, file, titlePath }) => ({ id, file, titlePath })),
      ),
      verificationDigest: await digestJson({ proof, receipt: bundle.evidence }),
      jobId: bundle.jobId,
      externalRunId: run.external_run_id,
      attempt: bundle.sourceAttempt,
      testedSha: run.tested_sha,
      tests: [...tests.keys()],
      // The service checks each capture of the pages against the tests.
      captures: [],
    },
    // A capture job sends a capture only for a test that passed.
    finalTestOutcomes: [...tests.values()].map((test) => ({
      testId: test.id,
      retry: test.retry,
      status: "passed" as const,
    })),
    now: Date.now(),
  });
  await context.database
    .prepare(
      "INSERT INTO ingest_manifests (run_id, shard_key, digest, object_key, job_id, capture_count, declared_bytes, finalized, created_at, storage_version) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 1) ON CONFLICT(run_id, shard_key) DO NOTHING",
    )
    .bind(
      run.id,
      bundle.key,
      bundle.manifestDigest,
      bundle.manifestObjectKey,
      bundle.jobId,
      captureCount,
      declaredBytes,
      Date.now(),
    )
    .run();
  const stored = await context.database
    .prepare(
      "SELECT digest, object_key, job_id, capture_count, declared_bytes, finalized, storage_version FROM ingest_manifests WHERE run_id = ? AND shard_key = ?",
    )
    .bind(run.id, bundle.key)
    .first<{
      digest: string;
      object_key: string;
      job_id: string;
      capture_count: number;
      declared_bytes: number;
      finalized: number;
      storage_version: number;
    }>();
  if (
    stored?.digest !== bundle.manifestDigest ||
    stored.object_key !== bundle.manifestObjectKey ||
    stored.storage_version !== 1 ||
    stored.capture_count !== captureCount ||
    stored.job_id !== bundle.jobId ||
    stored.declared_bytes !== declaredBytes ||
    stored.finalized !== 1
  ) {
    throw new IncompleteError("The committed shard manifest changed.");
  }
  // The verification and the registration of the images in this phase have
  // their own measurements.
  const images =
    measurements.verificationMs -
    verificationBefore +
    measurements.registrationMs -
    registrationBefore;
  measurements.shardCommitMs += performance.now() - shardCommitStarted - images;
  return { captureCount, reference: index.reference, comparison: comparisonInput };
}

/** Create the comparison of a sealed run from its comparison input. */
function createRunComparison(context: ApiContext, run: RunRow, comparison: CheckedComparison) {
  const { reference } = comparison.localComparison;
  return context.service.createComparison({
    id: crypto.randomUUID(),
    runId: run.id,
    referenceSnapshotId: reference.snapshotId,
    expectedBaselineRevision: reference.baselineRevision,
    ...comparison,
    now: Date.now(),
  });
}

/** Create the comparison of a run that its materialization sealed, from its pass. */
async function passComparison(
  context: ApiContext,
  run: RunRow,
  { reference, comparison }: Awaited<ReturnType<typeof materializeBundle>>,
) {
  // As on a retry, the reference must still be current after the seal.
  await currentReference(context, reference, run.kind === "pull_request");
  return createRunComparison(context, run, comparison);
}

/**
 * Make the comparison of a sealed run from its stored page index and its
 * committed capture list. The materialization pass makes the comparison input
 * of its run, so only a retry after the seal takes this path.
 */
async function committedComparison(context: ApiContext, run: RunRow) {
  const pointer = inventoryPointer(run);
  const inventory = pointer
    ? await openInventory(context, {
        ...pointer,
        runId: run.id,
        projectId: run.project_id,
        testedSha: run.tested_sha,
      })
    : null;
  const receipt = inventory?.index?.receipt;
  if (!inventory || !receipt) {
    throw new IncompleteError(
      "The durable Submit receipt is unavailable. Capture and submit a new complete run.",
    );
  }
  const { reference } = receipt;
  await currentReference(context, reference, run.kind === "pull_request");
  const references = await referenceReader(context, reference.snapshotId);
  const comparison = await checkedComparison({
    pages: inventory.pages(),
    reference,
    references,
  });
  return createRunComparison(context, run, comparison);
}

/** Build a service run only from the final complete GitHub matrix and staged evidence. */
export async function materializeWorkflowRun(context: ApiContext, stagedRunId: string) {
  await assertConfiguredProject(context);
  const identity = await context.database
    .prepare(
      `SELECT tested_sha,workflow_run_id,workflow_attempt FROM ingest_staged_runs WHERE id=? AND ${afterRestoreSql("ingest_staged_runs.created_at")}`,
    )
    .bind(stagedRunId)
    .first<{ tested_sha: string; workflow_run_id: string; workflow_attempt: number }>();
  if (!identity) throw new IncompleteError("The staged workflow identity is unavailable.");
  await requireVisualPlan(context, {
    testedSha: identity.tested_sha,
    workflowRunId: identity.workflow_run_id,
    workflowAttempt: identity.workflow_attempt,
  });
  const alreadyStored = await context.database
    .prepare("SELECT id FROM visonaut_runs WHERE id = ?")
    .bind(stagedRunId)
    .first<{ id: string }>();
  const previous = alreadyStored ? await context.service.run(stagedRunId) : null;
  if (previous) {
    if (previous.sealed_at !== null) {
      if (previous.active && !previous.comparison_id) {
        const comparison = await committedComparison(context, previous);
        await finalizeSubmittedComparison(context, comparison.id);
      }
      if (previous.active && previous.comparison_id)
        await finalizeSubmittedComparison(context, previous.comparison_id);
      await resolveEvents(
        context.database,
        "staged-reconciliation",
        `${previous.external_run_id}:${previous.attempt}`,
        Date.now(),
      );
      return context.service.run(previous.id);
    }
    if (!previous.active || previous.state === "failed") {
      throw new IncompleteError("The incomplete workflow run can no longer be converted.");
    }
  }
  const started = performance.now();
  const measurements: MaterializationMeasurements = {
    imageCount: 0,
    imageBytes: 0,
    registrationBatches: 0,
    verificationMs: 0,
    registrationMs: 0,
    shardCommitMs: 0,
  };
  await leaseStagedSources(context, stagedRunId);
  // Stored reference staleness survives a later change of the configuration.
  if (
    previous?.kind === "main" &&
    previous.state === "uploading" &&
    previous.project_id === context.configuration.projectId
  ) {
    await validateAdmittedMainReference(context, previous.id);
  }
  const {
    run: staged,
    submit,
    bundles,
    jobSetDigest,
  } = await reconcileWorkflowJobSet(context, stagedRunId);
  const reconciledAt = performance.now();
  const github = await createGitHubClient(context.configuration.github);
  const lineage = await relatedRunEvidence(context, github, submit);
  const ancestors = await verifyAncestry(context, github, submit.testedSha);
  const precreatedCheck = await findPreRunCheck(context, github, {
    testedSha: submit.testedSha,
    workflowRunId: staged.workflow_run_id,
    workflowAttempt: staged.workflow_attempt,
  });
  const proof = await digestJson({ submit, jobSetDigest, lineage: lineage.proof });
  const combined = bundles[0];
  if (bundles.length !== 1 || combined?.key !== "combined") {
    throw new IncompleteError("Local comparison must admit one complete combined Submit bundle.");
  }
  // A page index names no executor and no configuration: the signed Submit job
  // is the one producer. So the plan has the fixed digest for the two values.
  const executorDigest = FIXED_DIGEST;
  const plan = {
    digest: jobSetDigest,
    shards: await Promise.all(
      bundles.map(async (bundle) => ({
        key: bundle.key,
        profileDigest: await digestJson({ environmentProfilePolicy: "measured" }),
        environmentProfilePolicy: "measured" as const,
        sourceAttempt: bundle.sourceAttempt,
        discovery: { executorDigest, configurationDigest: FIXED_DIGEST },
        tests: [],
        captures: [],
      })),
    ),
  };
  const lineageKey =
    submit.event === "push" || submit.event === "workflow_dispatch"
      ? "main"
      : submit.event === "pull_request"
        ? `pr:${submit.pullRequestNumber}`
        : `merge:${submit.testedSha}`;
  const reservation = {
    id: staged.id,
    projectId: context.configuration.projectId,
    externalRunId: staged.workflow_run_id,
    attempt: staged.workflow_attempt,
    kind:
      submit.event === "workflow_dispatch" || submit.event === "push"
        ? ("main" as const)
        : submit.event,
    testedSha: staged.tested_sha,
    lineageKey,
    plan,
    verifiedRelatedRunIds: lineage.runIds,
    verifiedAncestorShas: ancestors,
    verificationDigest: proof,
    rerunShardKeys: bundles.map((bundle) => bundle.key),
    precreatedCheck,
    now: Date.now(),
  };
  // The provenance row holds the plan evidence. Its key names that D1 record,
  // and storage version 2 tells each reader that no R2 document has this key.
  const planObjectKey = `d1:provenance/${staged.id}/${jobSetDigest}`;
  const liveStage = await context.database
    .prepare("SELECT id FROM ingest_staged_runs WHERE id = ? AND retention_state = 'live'")
    .bind(staged.id)
    .first<{ id: string }>();
  if (!liveStage) {
    throw new IncompleteError("The staged workflow expired before conversion.");
  }
  let run: RunRow;
  try {
    const admission = await context.admission?.(reservation);
    run = await context.service.reserveRun({ ...reservation, ...admission });
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
    const concurrent = await context.database
      .prepare(
        "SELECT id FROM visonaut_runs WHERE project_id = ? AND external_run_id = ? AND attempt = ?",
      )
      .bind(reservation.projectId, reservation.externalRunId, reservation.attempt)
      .first<{ id: string }>();
    if (!concurrent) {
      await context.admission?.(reservation);
      throw error;
    }
    run = await context.service.reserveRun(reservation);
  }
  await context.database
    .prepare(
      "INSERT INTO ingest_run_provenance (run_id, verified_json, plan_object_key, created_at, storage_version) VALUES (?, ?, ?, ?, 2) ON CONFLICT(run_id) DO NOTHING",
    )
    .bind(
      run.id,
      JSON.stringify({
        ...submit,
        workflowSourceDigest: staged.workflow_source_digest,
        callerWorkflowPath: staged.caller_workflow_path,
        bundles: bundles.map(({ key, sourceAttempt, jobId, manifestDigest }) => ({
          key,
          sourceAttempt,
          jobId,
          manifestDigest,
        })),
        lineageProof: lineage.proof,
        reusableWorkflowRef: staged.reusable_workflow_ref,
        executorDigest,
        jobSetDigest,
      }),
      planObjectKey,
      Date.now(),
    )
    .run();
  if (!run.active) {
    throw new IncompleteError("The workflow attempt was superseded before conversion.");
  }
  const reservedAt = performance.now();
  const inventoryStarted = performance.now();
  const currentRunImages = await listCurrentRunImages(context, run.id);
  measurements.verificationMs += performance.now() - inventoryStarted;
  const materialized = await materializeBundle({
    context,
    run,
    bundle: combined,
    proof,
    currentRunImages,
    measurements,
  });
  const materializedAt = performance.now();
  const current = await verifiedWorkflowContinuation(context, github, submit);
  if (current.path !== staged.caller_workflow_path) {
    throw new IncompleteError("The workflow attempt changed before sealing.");
  }
  const checkedAt = performance.now();
  const sealTimestamp = Date.now();
  await context.service.sealRun({ runId: run.id, now: sealTimestamp });
  const sealedAt = performance.now();
  console.info(
    JSON.stringify({
      event: "workflow_materialized",
      runId: run.id,
      workflowRunId: staged.workflow_run_id,
      attempt: staged.workflow_attempt,
      bundles: bundles.length,
      captures: materialized.captureCount,
      images: measurements.imageCount,
      imageBytes: measurements.imageBytes,
      registrationBatches: measurements.registrationBatches,
      reconcileMs: Math.round(reconciledAt - started),
      reserveMs: Math.round(reservedAt - reconciledAt),
      materializeMs: Math.round(materializedAt - reservedAt),
      verifyImagesMs: Math.round(measurements.verificationMs),
      registerImagesMs: Math.round(measurements.registrationMs),
      commitShardsMs: Math.round(measurements.shardCommitMs),
      finalJobCheckMs: Math.round(checkedAt - materializedAt),
      sealMs: Math.round(sealedAt - checkedAt),
      totalMs: Math.round(sealedAt - started),
      submitToSealMs: staged.submitted_at === null ? null : sealTimestamp - staged.submitted_at,
    }),
  );
  const latest = await context.service.run(run.id);
  const comparison = latest.comparison_id
    ? await context.service.comparison(latest.comparison_id)
    : await passComparison(context, latest, materialized);
  await finalizeSubmittedComparison(context, comparison.id);
  await resolveEvents(
    context.database,
    "staged-reconciliation",
    `${run.external_run_id}:${run.attempt}`,
    Date.now(),
  );
  return context.service.run(run.id);
}

interface StagedAttempt {
  id: string;
  workflow_run_id: string;
  workflow_attempt: number;
}

/** Show the failure of an attempt that can no longer complete, so that its status does not wait. */
async function failReplacedAttempt(context: ApiContext, staged: StagedAttempt) {
  const reason =
    "A later workflow attempt ran a required visual job again and ended. Rerun its failed jobs.";
  const run = await context.database
    .prepare("SELECT state FROM visonaut_runs WHERE id = ?")
    .bind(staged.id)
    .first<{ state: string }>();
  try {
    if (run) {
      await context.service.failRun({ runId: staged.id, reason, now: Date.now() });
      return;
    }
    await failReplacedAttemptCheck(
      context,
      { workflowRunId: staged.workflow_run_id, workflowAttempt: staged.workflow_attempt },
      reason,
    );
  } catch (error) {
    // The next pass finds the same replaced attempt and tries again.
    if (!(error instanceof ConflictError) && !(error instanceof SecurityError)) throw error;
  }
}

/** Retry incomplete conversion after transient GitHub, D1, or R2 failures. */
export async function reconcileStagedWorkflows(
  context: ApiContext,
  limit = 25,
): Promise<{
  checked: number;
  progressed: number;
  errors: Array<{ runId: string; code: string }>;
  causes?: CountedCause[];
}> {
  if (!context.configuration.workflowOwned) return { checked: 0, progressed: 0, errors: [] };
  const retryBurst = 5;
  const delayedRetryMs = 60 * 60 * 1000;
  const failedUnmaterializedStage = `NOT EXISTS
    (SELECT 1 FROM visonaut_runs materialized WHERE materialized.id = staged.id)
    AND EXISTS (SELECT 1 FROM pre_run_checks candidate
      WHERE candidate.repository_id = staged.repository_id
        AND candidate.workflow_run_id = staged.workflow_run_id
        AND candidate.workflow_attempt = staged.workflow_attempt
        AND candidate.tested_sha = staged.tested_sha
        AND candidate.state = 'failed')`;
  // A webhook may finish conversion outside this sweep. Clear stale alerts
  // after the same or a newer workflow attempt has a sealed run and comparison.
  await context.database
    .prepare(`UPDATE operations_events SET resolved_at = ? WHERE id IN (
      SELECT event.id FROM operations_events event
      JOIN ingest_staged_runs staged
        ON event.subject_id = staged.workflow_run_id || ':' || staged.workflow_attempt
      JOIN visonaut_runs run
        ON run.external_run_id = staged.workflow_run_id
          AND run.attempt >= staged.workflow_attempt
      WHERE event.kind = 'staged-reconciliation' AND event.resolved_at IS NULL
        AND staged.repository_id = ? AND run.project_id = ? AND run.sealed_at IS NOT NULL
        AND run.comparison_id IS NOT NULL
      ORDER BY event.last_seen_at LIMIT ?)`)
    .bind(
      Date.now(),
      context.configuration.github.repositoryId,
      context.configuration.projectId,
      Math.min(limit, 100),
    )
    .run();
  // A failed App check is terminal. Keep its staged bytes for retention, but
  // do not retry a conversion that can no longer publish a passing check.
  await context.database
    .prepare(`UPDATE operations_events SET resolved_at = ? WHERE id IN (
      SELECT event.id FROM operations_events event
      JOIN ingest_staged_runs staged
        ON event.subject_id = staged.workflow_run_id || ':' || staged.workflow_attempt
      WHERE event.kind = 'staged-reconciliation' AND event.resolved_at IS NULL
        AND staged.repository_id = ? AND ${failedUnmaterializedStage}
      ORDER BY event.last_seen_at LIMIT ?)`)
    .bind(Date.now(), context.configuration.github.repositoryId, Math.min(limit, 100))
    .run();
  // Sealing and comparison creation commit separately. Resume either boundary.
  const runs = await context.database
    .prepare(
      `SELECT staged.id, staged.workflow_run_id, staged.workflow_attempt, staged.reconcile_failures, staged.missing_original_failures FROM ingest_staged_runs staged LEFT JOIN visonaut_runs run ON run.id = staged.id WHERE staged.repository_id = ? AND staged.retention_state = 'live' AND staged.submitted_at IS NOT NULL AND staged.created_at > ? AND ${afterRestoreSql("staged.created_at")} AND (run.id IS NULL OR (run.active = 1 AND ((run.sealed_at IS NULL AND run.state = 'uploading') OR (run.sealed_at IS NOT NULL AND run.state = 'comparing' AND run.comparison_id IS NULL)))) AND NOT (${failedUnmaterializedStage}) AND NOT EXISTS (SELECT 1 FROM visonaut_runs newer WHERE newer.project_id = ? AND newer.external_run_id = staged.workflow_run_id AND newer.attempt > staged.workflow_attempt AND newer.sealed_at IS NOT NULL) AND (staged.reconcile_failures < ? OR staged.last_checked_at <= ?) ORDER BY COALESCE(staged.last_checked_at, 0), staged.created_at LIMIT ?`,
    )
    .bind(
      context.configuration.github.repositoryId,
      Date.now() - stagedAttemptRetentionMs,
      context.configuration.projectId,
      retryBurst,
      Date.now() - delayedRetryMs,
      Math.min(limit, 100),
    )
    .all<StagedAttempt & { reconcile_failures: number; missing_original_failures: number }>();
  const errors: Array<{ runId: string; code: string }> = [];
  const report: { causes?: CountedCause[] } = {};
  let progressed = 0;
  for (const row of runs.results) {
    const subject = `${row.workflow_run_id}:${row.workflow_attempt}`;
    let failures = row.reconcile_failures;
    let missingOriginalFailures = row.missing_original_failures;
    try {
      await materializeWorkflowRun(context, row.id);
      progressed += 1;
      failures = 0;
      missingOriginalFailures = 0;
      await resolveEvents(context.database, "staged-reconciliation", subject, Date.now());
    } catch (error) {
      noteCause(report, error);
      errors.push({
        runId: row.id,
        code: error instanceof SecurityError ? error.code : "incomplete",
      });
      const replaced = error instanceof ReplacedAttemptError;
      const transient = error instanceof GitHubUnavailableError && error.transient;
      // A GitHub outage can outlast the burst and end at any time. It must not
      // delay the next try by an hour, while the status shows a running capture.
      const maximumFailures = replaced || transient ? retryBurst - 1 : retryBurst;
      failures = Math.min(row.reconcile_failures + 1, maximumFailures);
      if (transient && failures === maximumFailures) {
        await recordEvent(context.database, {
          kind: "staged-reconciliation",
          subject,
          code: "github-unavailable",
          now: Date.now(),
        });
      }
      if (replaced) {
        await failReplacedAttempt(context, row);
        await resolveEvents(context.database, "staged-reconciliation", subject, Date.now());
      }
      missingOriginalFailures =
        error instanceof StagedOriginalUnavailableError
          ? Math.min(row.missing_original_failures + 1, retryBurst)
          : 0;
      // A main receipt stays bound to its old baseline across every retry.
      const staleReference = error instanceof SecurityError && error.code === "stale_reference";
      if (staleReference || failures === retryBurst) {
        const run =
          staleReference || missingOriginalFailures === retryBurst
            ? await context.database
                .prepare(
                  "SELECT state FROM visonaut_runs WHERE id = ? AND active = 1 AND sealed_at IS NULL",
                )
                .bind(row.id)
                .first<{ state: string }>()
            : null;
        const terminalFailure = run?.state === "uploading";
        const failureCode = staleReference ? "stale-reference" : "original-unavailable";
        if (terminalFailure) {
          await resolveEvents(context.database, "staged-reconciliation", subject, Date.now());
        }
        if (terminalFailure || failures === retryBurst) {
          await recordEvent(context.database, {
            kind: "staged-reconciliation",
            subject,
            code: terminalFailure ? failureCode : "retry-delayed",
            now: Date.now(),
          });
        }
        if (terminalFailure) {
          try {
            // Keep the pre-run record active so the status sender can publish failure.
            await context.service.failRun({
              runId: row.id,
              reason: staleReference
                ? "The baseline changed after trusted Submit. Run trusted Submit again with the current reference."
                : "The validated original is unavailable after repeated reconciliation.",
              now: Date.now(),
            });
          } catch (failure) {
            if (!(failure instanceof ConflictError)) throw failure;
          }
        }
      }
    } finally {
      await context.database
        .prepare(
          "UPDATE ingest_staged_runs SET last_checked_at = ?, reconcile_failures = ?, missing_original_failures = ? WHERE id = ?",
        )
        .bind(Date.now(), failures, missingOriginalFailures, row.id)
        .run();
    }
  }
  return { checked: runs.results.length, progressed, errors, causes: report.causes };
}

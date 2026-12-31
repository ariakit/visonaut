import {
  concurrentChange,
  decisionReceipt,
  enqueueReview,
  failedDecision,
  processReviewQueue,
  reviewTaskId,
  type QueuedReviewInput,
} from "../operations/review-queue.ts";
import {
  compactReviewItems,
  compactReviewModel,
  type CompactCapturePage,
  reviewImageUrl,
} from "../review/compact-model.ts";
import type { ReviewModel, ComparisonState } from "../review/model.ts";
import { dashboard, type RunsAnswer } from "./dashboard.js";
import { PullNotFoundError, pullAnswer } from "./pulls.js";
import { SecurityError } from "@visonaut/security";
import { CAPTURE_PAGE_ROWS, identityKey, runClosedReasons } from "@visonaut/protocol";
import {
  readReviewCapturePage,
  readReviewInventory,
  releasedReviewRows,
  unchangedReviewRows,
  withImageByteState,
  type CapturePagePlace,
  type ReviewPageEvidence,
} from "./review-inventory.ts";
import {
  ArchivedCommandResultError,
  comparisonReviewCountsSql,
  reviewCountsOrZero,
  storedReviewCounts,
  ConcurrentWriteError,
  ConflictError,
  maximumReviewTargets,
  type CommandResult,
  type Database,
  type ReviewCounts,
  type ReviewRow,
  type RunRow,
  getWork,
} from "@visonaut/service";
import { readClosedSummary } from "../operations/closed-summary.ts";
import { errorCause } from "../operations/failure.ts";
import type { HistoryRow } from "../operations/history-format.ts";
import { type PrivateContext } from "./context.js";
import { integer, jsonBody, object, string, uuid } from "./input.js";
import { alertCountSql, operationsStatus } from "./operations.js";

interface ImageView {
  id: string;
  url: string;
  width: number;
  height: number;
  /** The bytes of the image are gone, so the image route answers 404. */
  expired?: true;
}
interface VariantView {
  id: string;
  key: string;
  label: string;
  labelParts: {
    value: string;
    kind: "framework" | "browser" | "colorScheme" | "contrast" | "forcedColors" | "key";
  }[];
  kind: "added" | "removed" | "changed" | "unchanged" | "pending" | "error";
  revision: number;
  verdict: "approved" | "rejected" | null;
  source: "human" | "automatic" | null;
  /** The stored profile name of the person of a human decision. */
  reviewer?: string;
  /** True for a human decision of the person who reads this model. */
  ownDecision?: true;
  /** The run of a copied approval, with its pull request when it is another one. */
  copiedFrom?: { runId: string; pullRequestNumber?: number };
  reference: ImageView | null;
  candidate: ImageView | null;
  diff: ImageView | null;
  thumbnail?: string;
  changedPixels?: number;
  maskExpected?: boolean;
  candidateOmitted?: boolean;
  ratio?: number;
  /** The CLI version that the Submit job of the run reported. */
  cli?: string;
  threshold?: string;
  policy?: string;
  referenceProfile?: string;
  candidateProfile?: string;
  error?: string;
}
interface ImageRecord {
  id: string;
  width: number;
  height: number;
  /** 0 for an image with no bytes. Only the records of the capture lists have it. */
  bytes_present?: number;
}
interface CaptureRecord {
  id: string;
  image_id: string;
  metadata_json: string;
}
interface DecisionRecord {
  id: string;
  verdict: "approved" | "rejected";
  kind: "human" | "automatic";
  actor_id: string | null;
  revoked: number;
  /** The run of the decision that this copy came from, from `decisionsWithSourceSql`. */
  source_run_id: string | null;
  source_lineage_key: string | null;
}

/**
 * The start of a digest, as the page shows it. Nearly every variant has its
 * own profile, so complete digests would be a large part of a large answer.
 */
function shownDigest(digest: string) {
  return digest.slice(0, 12);
}

/**
 * The capture metadata that a review answer reads. The stored metadata has
 * more, such as the source and the environment, which are most of its bytes.
 */
const reviewMetadataSql = `json_object(${[
  "name",
  "variant",
  "candidateStored",
  "comparison",
  "comparisonDigest",
]
  .map((field) => `'${field}',json_extract(c.metadata_json,'$.${field}')`)
  .join(",")})`;

/**
 * Selects the decisions that match `where`, each with the run and the lineage
 * of the decision that a copy came from. Both are null for a decision that is
 * no copy, and for a copy whose source row is gone.
 */
function decisionsWithSourceSql(where: string) {
  return `SELECT decision.id, decision.verdict, decision.kind, decision.actor_id, decision.revoked,
    source_run.id AS source_run_id, source_run.lineage_key AS source_lineage_key
    FROM visonaut_decisions decision
    LEFT JOIN visonaut_decisions source_decision ON source_decision.id = decision.source_decision_id
    LEFT JOIN visonaut_comparison_rows source_row ON source_row.id = source_decision.row_id
    LEFT JOIN visonaut_comparisons source_comparison ON source_comparison.id = source_row.comparison_id
    LEFT JOIN visonaut_runs source_run ON source_run.id = source_comparison.run_id
    WHERE ${where}`;
}

function batchRows<T>(result: { results?: unknown[] } | undefined): T[] {
  if (!result) throw new Error("The review query batch is incomplete.");
  return (result.results ?? []) as T[];
}

async function projectRun(context: PrivateContext, runId: string) {
  return requireProjectRun(context, await context.service.run(runId));
}

function requireProjectRun(context: PrivateContext, run: RunRow) {
  if (run.project_id !== context.configuration.projectId) {
    throw new SecurityError("not_found", 404, "The run was not found.");
  }
  return run;
}

function runClosedReason(value: string) {
  const reason = runClosedReasons.find((candidate) => candidate === value);
  if (!reason) throw new Error("The run has an invalid closed reason.");
  return reason;
}

const archivedReadOnlyReason =
  "This run is archived. Decisions show the state at archive time and are read-only.";
const historicalComparisonError =
  "Historical comparison failed. Required comparison evidence or its reference is unavailable. Capture a new complete run for a new result.";

export async function reviewPollState(
  context: PrivateContext,
  runId: string,
  selectedComparisonId?: string,
) {
  const run = await projectRun(context, runId);
  const selectedComparison = selectedComparisonId
    ? await context.service.comparison(selectedComparisonId)
    : null;
  if (
    selectedComparison &&
    (selectedComparison.run_id !== run.id || selectedComparison.purpose !== "historical")
  ) {
    throw new SecurityError("not_found", 404, "The historical comparison was not found.");
  }
  const comparisonId = selectedComparison?.id ?? run.comparison_id;
  const comparison = comparisonId
    ? (selectedComparison ?? (await context.service.comparison(comparisonId)))
    : null;
  const historical = Boolean(selectedComparison);
  const status = historical
    ? comparison?.state === "ready"
      ? "compared"
      : comparison?.state === "invalidated"
        ? "failed"
        : "comparing"
    : // The status is of the run row that gives the revision below.
      (await context.service.status(run.id, { run, comparison, project: context.project })).status;
  return {
    run: {
      status,
      ...(historical && comparison?.state === "invalidated"
        ? { error: historicalComparisonError }
        : {}),
    },
    comparisonState: (comparison?.state as ComparisonState) ?? "comparing",
    // The same value as `comparisonRevision` of the run model.
    comparisonRevision: selectedComparison?.ordinal ?? run.revision,
    reviewReady: Boolean(
      !historical &&
      run.active &&
      run.state !== "accepted" &&
      run.sealed_at &&
      comparison?.state === "ready" &&
      !["needs-recompare", "failed", "superseded"].includes(status),
    ),
    archived: historical || !run.active || run.state === "accepted",
  };
}

/**
 * The three review counts of a closed run: the counts that the operations pass
 * stored, or else the counts of its rows.
 */
async function closedRunCounts(database: Database, run: RunRow): Promise<ReviewCounts> {
  const stored = storedReviewCounts(run);
  if (stored) return stored;
  if (!run.comparison_id) {
    return { pending: 0, rejected: 0, approved: 0 };
  }
  const counts = await database
    .prepare(comparisonReviewCountsSql("?"))
    .bind(run.comparison_id)
    .first<ReviewCounts>();
  // An aggregate with no GROUP BY always gives one row.
  if (!counts) {
    throw new Error("The review counts of the run are missing.");
  }
  return counts;
}

function historyString(row: HistoryRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error("Archived review metadata is invalid.");
  return value;
}

function historyNumber(row: HistoryRow, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error("Archived review metadata is invalid.");
  }
  return value;
}

function historyOptionalString(row: HistoryRow, key: string) {
  return row[key] === null ? null : historyString(row, key);
}

function historyReviewRow(row: HistoryRow): ReviewRow {
  const outcome = historyString(row, "outcome");
  if (!["pending", "changed", "unchanged", "error"].includes(outcome)) {
    throw new Error("Archived comparison outcome is invalid.");
  }
  return {
    id: historyString(row, "id"),
    comparison_id: historyString(row, "comparison_id"),
    item_key: historyString(row, "item_key"),
    variant_key: historyString(row, "variant_key"),
    ordinal: historyNumber(row, "ordinal"),
    reference_capture_id: historyOptionalString(row, "reference_capture_id"),
    candidate_capture_id: historyOptionalString(row, "candidate_capture_id"),
    tuple_json: historyString(row, "tuple_json"),
    outcome,
    result_json: historyOptionalString(row, "result_json"),
    decision_revision: historyNumber(row, "decision_revision"),
    decision_id: historyOptionalString(row, "decision_id"),
    source_decision_id: historyOptionalString(row, "source_decision_id"),
  };
}

function historyDecision(row: HistoryRow): DecisionRecord {
  const verdict = historyString(row, "verdict");
  const kind = historyString(row, "kind");
  if (
    (verdict !== "approved" && verdict !== "rejected") ||
    (kind !== "human" && kind !== "automatic")
  ) {
    throw new Error("Archived review decision is invalid.");
  }
  return {
    id: historyString(row, "id"),
    verdict,
    kind,
    actor_id: historyOptionalString(row, "actor_id"),
    revoked: historyNumber(row, "revoked"),
    // The closed summary keeps each stored decision as it is, with no source
    // run, so the page of a closed run shows a copy as a plain approval.
    source_run_id: null,
    source_lineage_key: null,
  };
}

/**
 * The baseline that Submit stored in a review row, in the form of a capture
 * record. The stored value is also the metadata: it has the name and the
 * variant of a removed capture, and a changed capture takes them from its candidate.
 */
function storedBaseline(row: ReviewRow, referenceDigest: unknown) {
  if (!row.reference_json || typeof referenceDigest !== "string") return null;
  const { imageId, width, height } = object(JSON.parse(row.reference_json));
  if (typeof imageId !== "string" || typeof width !== "number" || typeof height !== "number") {
    throw new Error("The stored baseline of a review row is invalid.");
  }
  return {
    capture: { id: row.id, image_id: imageId, metadata_json: row.reference_json },
    image: { id: imageId, width, height },
  };
}

/** True when a variant of the items names an image with no bytes. */
function hasExpiredImage(items: { variants: VariantView[] }[]) {
  return items.some((item) =>
    item.variants.some(
      (variant) =>
        variant.reference?.expired || variant.candidate?.expired || variant.diff?.expired,
    ),
  );
}

/** A row with a baseline that D1 does not hold: Submit wrote it before it stored the baseline. */
function lacksStoredBaseline(row: ReviewRow) {
  if (row.reference_capture_id || row.reference_json) return false;
  return typeof object(JSON.parse(row.tuple_json)).referenceDigest === "string";
}

/**
 * The stored profile name of a person as the page shows it. The result is
 * undefined for a person with no account row and for an empty name: the page
 * then says "Another reviewer".
 */
function profileName(name: string | undefined) {
  return name?.trim() || undefined;
}

/**
 * The run that a copied decision came from. A copy from another pull request
 * names its number, so the page can say where the approval was made.
 */
function copySource(decision: DecisionRecord, lineageKey: string) {
  if (!decision.source_run_id) return;
  const pullRequest = /^pr:([1-9][0-9]*)$/u.exec(decision.source_lineage_key ?? "");
  const otherPullRequest = pullRequest?.[1] && decision.source_lineage_key !== lineageKey;
  return {
    runId: decision.source_run_id,
    ...(otherPullRequest ? { pullRequestNumber: Number(pullRequest[1]) } : {}),
  };
}

interface ReviewItemsParams {
  rows: ReviewRow[];
  captures: Map<string, CaptureRecord>;
  images: Map<string, ImageRecord>;
  decisions: Map<string, DecisionRecord>;
  /** The stored profile name of each reviewer, by GitHub user ID. */
  reviewerNames: Map<string, string>;
  /** The GitHub user ID of the person who reads the model. */
  viewerId: string;
  /** The lineage of the run, so a copy from the same pull request names no number. */
  lineageKey: string;
  eligibleApprovals: Set<string>;
  /** The capture lists, for a capture or a baseline that D1 does not hold. */
  inventory: Pick<ReviewPageEvidence, "candidateByIdentity" | "referenceByIdentity"> | null;
  /** The comparison ended before each row had a result. */
  comparisonStopped: boolean;
  policyDigest?: string;
  /** The threshold text of the project policy, for a capture with no settings of its own. */
  threshold: string;
}

/** The items of a review answer, with one variant for each row. */
function reviewItems({
  rows,
  captures,
  images: imageById,
  decisions,
  reviewerNames,
  viewerId,
  lineageKey,
  eligibleApprovals,
  inventory,
  comparisonStopped,
  policyDigest,
  threshold,
}: ReviewItemsParams) {
  const imageView = (id: string | undefined): ImageView | null => {
    const image = id ? imageById.get(id) : null;
    if (!image) return null;
    return {
      id: image.id,
      url: reviewImageUrl(image.id),
      width: image.width,
      height: image.height,
      ...(image.bytes_present === 0 ? { expired: true as const } : {}),
    };
  };
  const items = new Map<string, { key: string; name: string; variants: VariantView[] }>();
  let rowsWithCandidate = 0;
  for (const row of rows) {
    const stoppedBeforeEvidence = row.outcome === "pending" && comparisonStopped;
    const identity = identityKey({ itemKey: row.item_key, variantKey: row.variant_key });
    const tuple = object(JSON.parse(row.tuple_json));
    if (tuple.candidateDigest !== null) {
      rowsWithCandidate += 1;
    }
    const baseline = storedBaseline(row, tuple.referenceDigest);
    // A record of the capture lists keeps its byte state.
    if (baseline && !imageById.has(baseline.image.id)) {
      imageById.set(baseline.image.id, baseline.image);
    }
    const candidate =
      tuple.candidateDigest === null
        ? null
        : ((row.candidate_capture_id ? captures.get(row.candidate_capture_id) : null) ??
          inventory?.candidateByIdentity.get(identity));
    const reference =
      tuple.referenceDigest === null
        ? null
        : ((row.reference_capture_id ? captures.get(row.reference_capture_id) : null) ??
          baseline?.capture ??
          inventory?.referenceByIdentity.get(identity));
    const metadata = object(JSON.parse((candidate ?? reference)?.metadata_json ?? "{}"));
    const variant =
      metadata.variant && typeof metadata.variant === "object" ? object(metadata.variant) : {};
    const candidateOmitted =
      row.outcome === "unchanged" &&
      tuple.candidateDigest !== null &&
      (metadata.candidateStored === false || metadata.candidateStored === 0) &&
      tuple.candidateDigest !== tuple.referenceDigest;
    const result = object(JSON.parse(row.result_json ?? "{}"));
    const decision = decisions.get(row.source_decision_id ?? row.decision_id ?? "");
    const effective =
      decision &&
      !decision.revoked &&
      (decision.verdict !== "approved" || eligibleApprovals.has(row.id))
        ? decision
        : null;
    const reviewer = profileName(reviewerNames.get(effective?.actor_id ?? ""));
    const copiedFrom = effective ? copySource(effective, lineageKey) : undefined;
    const item = items.get(row.item_key) ?? {
      key: row.item_key,
      name: typeof metadata.name === "string" ? metadata.name : row.item_key,
      variants: [],
    };
    const labelParts: VariantView["labelParts"] = [];
    for (const [kind, value] of [
      ["framework", variant.framework],
      ["browser", variant.browser],
      ["colorScheme", variant.colorScheme],
      ["contrast", variant.contrast],
      ["forcedColors", variant.forcedColors],
      ["key", row.variant_key],
    ] as const) {
      if (typeof value === "string") {
        labelParts.push({ kind, value });
      }
    }
    const label = labelParts.map((part) => part.value).join(" · ");
    const view: VariantView = {
      id: row.id,
      key: row.variant_key,
      label,
      labelParts,
      kind: stoppedBeforeEvidence
        ? "error"
        : row.outcome === "error" || row.outcome === "pending" || row.outcome === "unchanged"
          ? row.outcome
          : tuple.referenceDigest === null
            ? "added"
            : tuple.candidateDigest === null
              ? "removed"
              : "changed",
      revision: row.decision_revision,
      verdict: effective?.verdict ?? null,
      source: effective?.kind ?? null,
      ...(reviewer ? { reviewer } : {}),
      // A copy is a decision of an earlier run, not one made on this page.
      ...(effective?.actor_id === viewerId && !copiedFrom ? { ownDecision: true as const } : {}),
      ...(copiedFrom ? { copiedFrom } : {}),
      reference: imageView(reference?.image_id),
      candidate: candidateOmitted ? null : imageView(candidate?.image_id),
      ...(candidateOmitted ? { candidateOmitted: true } : {}),
      diff: imageView(typeof result.maskImageId === "string" ? result.maskImageId : undefined),
      ...(typeof result.thumbnailImageId === "string" && imageById.has(result.thumbnailImageId)
        ? { thumbnail: `/images/${result.thumbnailImageId}` }
        : {}),
      ...(typeof result.changedPixels === "number" ? { changedPixels: result.changedPixels } : {}),
      ...(typeof result.maskImageId === "string"
        ? { maskExpected: true }
        : typeof result.maskExpected === "boolean"
          ? { maskExpected: result.maskExpected }
          : result.outcome === "unchanged"
            ? { maskExpected: false }
            : {}),
      ...(typeof result.ratio === "number" ? { ratio: result.ratio } : {}),
      ...(typeof result.cliVersion === "string" ? { cli: result.cliVersion } : {}),
      policy:
        typeof metadata.comparisonDigest === "string" ? metadata.comparisonDigest : policyDigest,
      threshold:
        metadata.comparison && typeof metadata.comparison === "object"
          ? `Color threshold ${object(metadata.comparison).threshold}; ${object(metadata.comparison).maxDiffPixels === undefined ? "" : `maximum ${object(metadata.comparison).maxDiffPixels} pixels; `}${object(metadata.comparison).maxDiffPixelRatio === undefined ? "" : `ratio ${object(metadata.comparison).maxDiffPixelRatio}`}`
          : threshold,
      ...(typeof tuple.referenceProfileDigest === "string"
        ? { referenceProfile: shownDigest(tuple.referenceProfileDigest) }
        : {}),
      ...(typeof tuple.candidateProfileDigest === "string"
        ? { candidateProfile: shownDigest(tuple.candidateProfileDigest) }
        : {}),
      ...(stoppedBeforeEvidence
        ? { error: "Comparison stopped before evidence was available." }
        : row.outcome === "error"
          ? { error: "Comparison evidence is unavailable." }
          : {}),
    };
    item.variants.push(view);
    items.set(item.key, item);
  }
  return { items: [...items.values()], rowsWithCandidate };
}

/** The threshold text of a project policy. */
function policyThreshold(policyJson: string) {
  const policy = object(JSON.parse(policyJson));
  const pixelLimit =
    typeof policy.maxChangedPixels === "number"
      ? `maximum ${policy.maxChangedPixels} changed pixels; `
      : "";
  return `Channel threshold ${policy.channelThreshold ?? "unknown"}; ${pixelLimit}ratio ${policy.maxChangedRatio ?? "unknown"}.`;
}

const capturePageNotFound = "The capture page was not found.";

/**
 * One page of the captures of a run, as unchanged variants: the second
 * request of a run page. A page is the `CAPTURE_PAGE_ROWS` captures at that
 * place in the order of the item key and then the variant key, which is the
 * order of the capture pages of the protocol. The answer leaves out a capture
 * with a stored review row, because the first response has it. It fails for a
 * capture that has a change and no stored row, unless the rows of the run are
 * released. A run in pages reads its page
 * index and one stored page, and not its complete capture list.
 */
export async function reviewCapturePage(
  context: PrivateContext,
  runId: string,
  place: CapturePagePlace,
): Promise<CompactCapturePage> {
  const run = await projectRun(context, runId);
  const listed =
    run.comparison_id && run.inventory_key && !run.inventory_key.startsWith("baselines/import/");
  const [read, comparison] = listed
    ? await Promise.all([
        readReviewCapturePage(context, run, place),
        context.service.comparison(run.comparison_id ?? ""),
      ])
    : [null, null];
  if (!read || !comparison) {
    throw new SecurityError("not_found", 404, capturePageNotFound);
  }
  const { evidence, captures, page, pages } = read;
  // The identities of the stored rows: a capture of the page with a change
  // must have one. The rows grow with the changes of the run, not its captures.
  // The release can start after the read of the run, so its state comes from
  // the batch of the identities.
  const [policies, identities, states] = await context.database.batch([
    context.database
      .prepare("SELECT policy_json FROM visonaut_policies WHERE digest = ?")
      .bind(comparison.policy_digest),
    context.database
      .prepare("SELECT item_key, variant_key FROM visonaut_comparison_rows WHERE comparison_id = ?")
      .bind(comparison.id),
    context.database
      .prepare("SELECT review_rows_state FROM visonaut_runs WHERE id = ?")
      .bind(run.id),
  ]);
  const released =
    batchRows<Pick<RunRow, "review_rows_state">>(states)[0]?.review_rows_state != null;
  const policy = batchRows<{ policy_json: string }>(policies)[0];
  const stored = new Set(
    batchRows<{ item_key: string; variant_key: string }>(identities).map((row) =>
      identityKey({ itemKey: row.item_key, variantKey: row.variant_key }),
    ),
  );
  const { items } = reviewItems({
    rows: unchangedReviewRows({
      evidence,
      captures,
      comparisonId: comparison.id,
      stored: released ? null : stored,
    }),
    // Each capture and each baseline of a page comes from the capture lists.
    captures: new Map(),
    images: new Map(evidence.images.map((image) => [image.id, image])),
    decisions: new Map(),
    reviewerNames: new Map(),
    viewerId: context.identity.githubUserId,
    // Unchanged rows have no decision, so they have no copy.
    lineageKey: "",
    eligibleApprovals: new Set(),
    inventory: evidence,
    comparisonStopped: false,
    policyDigest: comparison.policy_digest,
    threshold: policyThreshold(policy?.policy_json ?? "{}"),
  });
  return { format: "review-captures-2", page, pages, ...compactReviewItems(items) };
}

/**
 * The first response of a run page: the run header, the counts, and the rows
 * that D1 stores. It reads no capture list from R2 for a run whose rows hold
 * their baseline.
 */
export async function reviewModel(
  context: PrivateContext,
  runId: string,
  selectedComparisonId?: string,
) {
  const run = await projectRun(context, runId);
  const selectedComparison = selectedComparisonId
    ? await context.service.comparison(selectedComparisonId)
    : null;
  if (
    selectedComparison &&
    (selectedComparison.run_id !== run.id || selectedComparison.purpose !== "historical")
  ) {
    throw new SecurityError("not_found", 404, "The historical comparison was not found.");
  }
  const archive = run.detail_archived ? await readClosedSummary(context.database, run.id) : null;
  if (run.detail_archived && !archive)
    throw new SecurityError(
      "history_conversion_pending",
      503,
      "Closed history is being converted to a decision summary.",
    );
  const historical = Boolean(selectedComparison);
  const comparisonId = selectedComparison?.id ?? run.comparison_id;
  const readOnlyReason = archive?.viewUnavailableReason ?? archivedReadOnlyReason;
  const savedRun = archive?.sections.run[0];
  if (archive && (!savedRun || savedRun.id !== run.id || savedRun.project_id !== run.project_id)) {
    throw new Error("Archived run identity is inconsistent.");
  }
  const savedComparison = archive?.sections.comparisons.find((entry) => entry.id === comparisonId);
  if (archive && comparisonId && !savedComparison) {
    throw new Error("Archived comparison metadata is missing.");
  }
  const pullRequestNumber =
    run.kind === "pull_request" ? Number(/^pr:(\d+)$/.exec(run.lineage_key)?.[1]) || null : null;
  const [metadata, project, liveComparison] = await Promise.all([
    context.database.batch([
      context.database
        .prepare("SELECT byte_state FROM work_retained_runs WHERE id = ?")
        .bind(run.id),
      context.database
        .prepare(
          "SELECT id, ordinal, state, created_at AS createdAt FROM visonaut_comparisons WHERE run_id = ? AND purpose = 'historical' ORDER BY ordinal DESC LIMIT 100",
        )
        .bind(run.id),
      context.database
        .prepare(
          "SELECT json_extract(payload_json,'$.pull_request.title') AS title FROM github_webhook_delivery WHERE event='pull_request' AND CAST(json_extract(payload_json,'$.repository.id') AS TEXT)=? AND json_extract(payload_json,'$.pull_request.number')=? ORDER BY received_at DESC LIMIT 1",
        )
        .bind(context.configuration.github.repositoryId, pullRequestNumber),
      // The stored profile name of each person who signed in, by GitHub user
      // ID. A filter for the reviewers of the run costs more rows: it reads
      // the decisions again, and no index has the account ID.
      context.database.prepare(
        `SELECT a.accountId AS actorId, u.name FROM "account" a JOIN "user" u ON u.id = a.userId WHERE a.providerId = 'github'`,
      ),
      // The Status link of the header has the count of the open alerts.
      context.database.prepare(alertCountSql),
    ]),
    context.service.project(run.project_id),
    // A closed summary has the comparison, and a selected one is loaded.
    archive || !comparisonId
      ? null
      : (selectedComparison ?? context.service.comparison(comparisonId)),
  ]);
  const comparison = savedComparison
    ? {
        id: historyString(savedComparison, "id"),
        policy_digest: historyString(savedComparison, "policy_digest"),
        state: historyString(savedComparison, "state"),
      }
    : liveComparison;
  const retained = batchRows<{ byte_state: string }>(metadata[0])[0];
  const historicalComparisons = batchRows<{
    id: string;
    ordinal: number;
    state: ComparisonState;
    createdAt: number;
  }>(metadata[1]);
  const [status, storedRows, storedEvidence, eligibleApprovalRowIds, closedCounts] =
    await Promise.all([
      // The status reader gets the rows of this read, and reads only the others.
      context.service.status(run.id, { run, project, comparison: liveComparison }),
      archive
        ? archive.sections.comparisonRows
            .filter((row) => row.comparison_id === comparison?.id)
            .map(historyReviewRow)
            .sort(
              (first, second) =>
                first.ordinal - second.ordinal || first.id.localeCompare(second.id),
            )
        : comparison
          ? context.service.reviewRows(comparison.id)
          : [],
      // The policy stays in D1 after the closed summary. The summary has the
      // decisions, and the capture lists have the captures and the images.
      comparison
        ? context.database.batch([
            context.database
              .prepare("SELECT policy_json FROM visonaut_policies WHERE digest = ?")
              .bind(comparison.policy_digest),
            ...(archive
              ? []
              : [
                  context.database
                    .prepare(
                      `SELECT c.id, c.image_id, ${reviewMetadataSql} AS metadata_json FROM visonaut_captures c WHERE c.id IN (SELECT candidate_capture_id FROM visonaut_comparison_rows WHERE comparison_id = ? UNION SELECT reference_capture_id FROM visonaut_comparison_rows WHERE comparison_id = ?)`,
                    )
                    .bind(comparison.id, comparison.id),
                  context.database
                    .prepare(
                      "SELECT i.id, i.width, i.height FROM visonaut_images i WHERE i.run_id = (SELECT run_id FROM visonaut_comparisons WHERE id = ?) OR i.id IN (SELECT c.image_id FROM visonaut_captures c JOIN visonaut_comparison_rows r ON r.reference_capture_id = c.id OR r.candidate_capture_id = c.id WHERE r.comparison_id = ?)",
                    )
                    .bind(comparison.id, comparison.id),
                  context.database
                    .prepare(
                      decisionsWithSourceSql(
                        "decision.id IN (SELECT decision_id FROM visonaut_comparison_rows WHERE comparison_id = ? UNION SELECT source_decision_id FROM visonaut_comparison_rows WHERE comparison_id = ?)",
                      ),
                    )
                    .bind(comparison.id, comparison.id),
                ]),
          ])
        : null,
      archive
        ? archive.sections.acceptance.map((row) => historyString(row, "id"))
        : comparison
          ? context.service.eligibleApprovalRowIds(comparison.id)
          : [],
      run.active ? null : closedRunCounts(context.database, run),
    ]);
  // Only the import of a baseline writes a capture list below this prefix.
  const importedBaseline = Boolean(run.inventory_key?.startsWith("baselines/import/"));
  // A closed summary has no capture rows in D1, and a run from before the
  // stored baseline has no baseline there. Both read the two capture lists.
  const inventory =
    run.inventory_key && (archive || storedRows.some(lacksStoredBaseline))
      ? await readReviewInventory(context, run)
      : null;
  // The release can start after the first read of the run, so the state comes
  // from the batch that read the rows.
  const decisionsDeleted = savedRun?.review_rows_state != null;
  // The capture list still has each change. An imported baseline compared
  // nothing, so its list has no change.
  const rows =
    decisionsDeleted && inventory && comparison && !importedBaseline
      ? releasedReviewRows(inventory, comparison.id)
      : storedRows;
  const policyRow = storedEvidence
    ? batchRows<{ policy_json: string }>(storedEvidence[0])[0]
    : undefined;
  const liveEvidence = archive ? null : storedEvidence;
  const captures = { results: liveEvidence ? batchRows<CaptureRecord>(liveEvidence[1]) : [] };
  const images = { results: liveEvidence ? batchRows<ImageRecord>(liveEvidence[2]) : [] };
  if (inventory) {
    captures.results.push(...inventory.candidates, ...inventory.references);
    // Only the images that the rows of the answer name can change it.
    const named = new Set(
      rows.flatMap((row) => {
        const identity = identityKey({ itemKey: row.item_key, variantKey: row.variant_key });
        return [
          inventory.candidateByIdentity.get(identity)?.image_id,
          inventory.referenceByIdentity.get(identity)?.image_id,
        ].filter((id) => id !== undefined);
      }),
    );
    images.results.push(...(await withImageByteState(context, inventory.images, named)));
  }
  const decisions = archive
    ? { results: archive.sections.decisions.map(historyDecision) }
    : { results: liveEvidence ? batchRows<DecisionRecord>(liveEvidence[3]) : [] };
  const reviewerNames = new Map(
    batchRows<{ actorId: string; name: string }>(metadata[3]).map((reviewer) => [
      reviewer.actorId,
      reviewer.name,
    ]),
  );
  const threshold = policyThreshold(policyRow?.policy_json ?? "{}");
  const eligibleApprovals = new Set(eligibleApprovalRowIds);
  const imageById = new Map(images.results.map((image) => [image.id, image]));
  const captureById = new Map(captures.results.map((capture) => [capture.id, capture]));
  const decisionById = new Map(decisions.results.map((decision) => [decision.id, decision]));
  const comparisonStopped =
    comparison?.state === "invalidated" ||
    (!historical && (status.status === "failed" || status.status === "superseded"));
  const { items, rowsWithCandidate } = reviewItems({
    rows,
    captures: captureById,
    images: imageById,
    decisions: decisionById,
    reviewerNames,
    viewerId: context.identity.githubUserId,
    lineageKey: run.lineage_key,
    eligibleApprovals,
    inventory,
    comparisonStopped,
    policyDigest: comparison?.policy_digest,
    threshold,
  });
  // The capture list of a run has each capture. A stored row with a candidate
  // is one of them, and each other capture of the list is unchanged.
  const captureCount =
    comparison && run.inventory_key && !importedBaseline ? (run.capture_count ?? 0) : 0;
  const unchangedCount = Math.max(0, captureCount - rowsWithCandidate);
  const counts = closedCounts ?? reviewCountsOrZero(status);
  const model: ReviewModel = {
    viewerId: context.identity.githubUserId,
    // The session holds the login, so it costs no read.
    viewerLogin: context.identity.login,
    alertCount: batchRows<{ alertCount: number }>(metadata[4])[0]?.alertCount ?? 0,
    run: {
      id: run.id,
      repository: context.configuration.github.repository,
      kind: run.kind,
      ...(pullRequestNumber
        ? {
            title: `#${pullRequestNumber} · ${batchRows<{ title: unknown }>(metadata[2])[0]?.title || "Pull request visual review"}`,
          }
        : {}),
      testedSha: run.tested_sha,
      attempt: run.attempt,
      status: historical
        ? comparison?.state === "ready"
          ? "compared"
          : comparison?.state === "invalidated"
            ? "failed"
            : "comparing"
        : status.status,
      ...(historical && comparison?.state === "invalidated"
        ? { error: historicalComparisonError }
        : {}),
      ...(run.settings_changed_count != null && run.settings_loose_count != null
        ? {
            comparisonSettings: {
              changed: run.settings_changed_count,
              loose: run.settings_loose_count,
            },
          }
        : {}),
      // `service.run` reads the whole row, so the reason needs no new read.
      ...(run.closed_reason ? { closedReason: runClosedReason(run.closed_reason) } : {}),
    },
    ...(!run.active || run.state === "accepted" || historical || archive
      ? {
          archived: true,
          readOnlyReason: historical
            ? "This historical comparison is read-only. It does not affect the live review or required check."
            : importedBaseline
              ? "This baseline was imported. Previous comparison details were discarded during the database cutover. Capture a new complete run for review."
              : run.state === "accepted"
                ? "This run is already in the baseline. Capture a correction in a new complete main run."
                : readOnlyReason,
        }
      : {}),
    ...(archive
      ? {
          evidenceState: "summary" as const,
          ...(decisionsDeleted ? { decisionsDeleted: true as const } : {}),
          imagesExpired: retained?.byte_state !== "live" || hasExpiredImage(items),
        }
      : {}),
    historicalComparisons,
    comparisonId: comparison?.id ?? "",
    comparisonState: (comparison?.state as ComparisonState) ?? "comparing",
    comparisonRevision: selectedComparison?.ordinal ?? run.revision,
    reviewReady: Boolean(
      !historical &&
      !archive &&
      run.active &&
      run.state !== "accepted" &&
      run.sealed_at &&
      comparison?.state === "ready" &&
      !["needs-recompare", "failed", "superseded"].includes(status.status),
    ),
    baselineRevision: project.baseline_revision,
    promotionId: project.promotion_id,
    counts: { pending: counts.pending, rejected: counts.rejected, approved: counts.approved },
    unchanged: {
      count: unchangedCount,
      pages: unchangedCount ? Math.ceil(captureCount / CAPTURE_PAGE_ROWS) : 0,
    },
    items,
  };
  return compactReviewModel(model);
}

async function reviewSession(context: PrivateContext, id: unknown) {
  const sessionId = uuid(id);
  const session = await context.database
    .prepare(
      "SELECT id FROM ingest_review_sessions WHERE id = ? AND auth_session_id = ? AND actor_id = ?",
    )
    .bind(sessionId, context.identity.sessionId, context.identity.githubUserId)
    .first();
  if (!session) {
    throw new SecurityError(
      "review_session_expired",
      409,
      "Start a new review session after signing in.",
    );
  }
  return sessionId;
}

/**
 * A run page names the account that it was loaded for when it starts a review
 * session. The session then starts only for that account, so a decision that
 * the page holds does not go out after a sign-in with another account.
 */
async function requireSameReviewer(request: Request, context: PrivateContext) {
  // A request with no JSON body names no account.
  if (!request.body) return;
  if (request.headers.get("content-type")?.split(";", 1)[0]?.trim() !== "application/json") return;
  const body = await jsonBody(request, 1024);
  if (body.reviewerId === undefined) return;
  if (string(body.reviewerId) === context.identity.githubUserId) return;
  throw new SecurityError("reviewer_changed", 409, "This page belongs to another account.");
}

// The time that a receipt request waits for its decision. A decision usually
// ends in this time, and the page then needs no second request.
const receiptWaitMilliseconds = 2_000;
const receiptReadMilliseconds = 50;

/**
 * The stored task of a decision. While the decision runs, the read repeats for
 * a short time, so the answer has the receipt as soon as it is stored. A
 * decision that waits for a retry has a later time, and the read does not wait.
 * It also does not wait for the decision of another person.
 */
async function finishedReviewTask({ database, identity }: PrivateContext, commandId: string) {
  const end = Date.now() + receiptWaitMilliseconds;
  while (true) {
    const task = await getWork(database, reviewTaskId(commandId));
    if (task?.kind !== "review") return task;
    const { actorId }: QueuedReviewInput = JSON.parse(task.payload);
    if (actorId !== identity.githubUserId) return task;
    if (task.state === "complete" || task.state === "dead") return task;
    if (task.available_at > Date.now()) return task;
    if (Date.now() >= end) return task;
    await new Promise((resolve) => setTimeout(resolve, receiptReadMilliseconds));
  }
}

/** The answer of an Undo: it keeps the model. */
async function commandResult(context: PrivateContext, result: CommandResult, runId: string) {
  return Response.json({ ...result, model: await reviewModel(context, runId) });
}

/**
 * The answer of a saved decision: its stored receipt, the run revision of this
 * moment, and the stored profile name of the reviewer. Only the reviewer of a
 * decision can read its receipt, so the name is the one of this session. The
 * name is not a part of the stored receipt.
 */
function receiptResponse(
  context: PrivateContext,
  receipt: Record<string, unknown>,
  currentRunRevision: number,
) {
  return Response.json({
    ...receipt,
    reviewer: profileName(context.identity.name),
    currentRunRevision,
  });
}

async function wakeReviewStatus(context: PrivateContext, runId: string, commandId?: string) {
  // Start the saved command while the shared consumer may be occupied with ingest.
  context.lifetime.waitUntil(
    (async () => {
      if (commandId) {
        try {
          await processReviewQueue(
            {
              database: context.database,
              budget: { tasksPerStep: 1 },
              now: Date.now,
            },
            commandId,
          );
        } catch {
          // The durable task remains available to the operations consumer.
          console.error(JSON.stringify({ event: "review-command-wakeup-failed" }));
        }
      }
      try {
        await context.operations.send({ kind: "status" });
      } catch {
        console.error(JSON.stringify({ event: "review-status-wakeup-failed" }));
      }
      // After the queued fallback, so that a failed send still has a pass. The
      // check lease keeps the two from sending the same update twice.
      try {
        await context.statusDelivery?.(runId);
      } catch (error) {
        console.error(
          JSON.stringify({ event: "review-status-delivery-failed", cause: errorCause(error) }),
        );
      }
    })(),
  );
}

async function archivedCommandResult(
  context: PrivateContext,
  error: ArchivedCommandResultError,
  runId: string,
): Promise<Response> {
  if (error.runId !== runId) throw error;
  throw new SecurityError(
    "history_closed",
    409,
    "Command replay has ended. The closed review remains available to read.",
  );
}

async function conflictResponse(context: PrivateContext, error: ConflictError, runId: string) {
  const model = await reviewModel(context, runId);
  return Response.json(
    {
      error:
        error instanceof ConcurrentWriteError
          ? concurrentChange
          : { code: "conflict", message: error.message },
      model,
    },
    { status: 409 },
  );
}

/** The route of a review command. The access check and the handler share it. */
export const reviewCommandRoute = /^\/api\/comparisons\/([a-f0-9-]+)\/commands$/;

export async function handleReview(
  request: Request,
  context: PrivateContext,
): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path === "/api/operations" && request.method === "GET") {
    return Response.json({
      ...(await operationsStatus({
        database: context.database,
        projectId: context.configuration.projectId,
        repositoryId: context.configuration.github.repositoryId,
        captureLimit: context.configuration.limits.maximumCaptures,
      })),
      viewerLogin: context.identity.login,
    });
  }
  if (path === "/api/review-sessions" && request.method === "POST") {
    await requireSameReviewer(request, context);
    const id = crypto.randomUUID();
    await context.database
      .prepare(
        "INSERT INTO ingest_review_sessions (id, auth_session_id, actor_id, created_at) VALUES (?, ?, ?, ?)",
      )
      .bind(id, context.identity.sessionId, context.identity.githubUserId, Date.now())
      .run();
    return Response.json({ reviewSessionId: id }, { status: 201 });
  }
  if (path === "/api/runs" && request.method === "GET") {
    const answer: RunsAnswer = {
      ...(await dashboard(context)),
      user: {
        id: context.identity.userId,
        githubUserId: context.identity.githubUserId,
        login: context.identity.login,
      },
    };
    return Response.json(answer);
  }
  const pullMatch = /^\/api\/pulls\/([1-9][0-9]{0,9})$/.exec(path);
  if (pullMatch?.[1] && request.method === "GET") {
    const check = new URL(request.url).searchParams.get("check");
    if (check !== null && !/^visonaut:pre:[a-f0-9]{40}(?::[1-9][0-9]*)?$/.test(check)) {
      throw new PullNotFoundError(context.configuration.github.repository);
    }
    // The first read of a page asks for the alert count of its header.
    const withAlertCount = new URL(request.url).searchParams.get("header") === "1";
    return Response.json({
      ...(await pullAnswer({
        context,
        pullNumber: Number(pullMatch[1]),
        check,
        withAlertCount,
      })),
      viewerLogin: context.identity.login,
    });
  }
  const runMatch = /^\/api\/runs\/([a-f0-9-]+)$/.exec(path);
  if (runMatch?.[1] && request.method === "GET") {
    const selected = new URL(request.url).searchParams.get("comparison");
    return Response.json(
      await reviewModel(context, uuid(runMatch[1]), selected ? uuid(selected) : undefined),
    );
  }
  const capturesMatch = /^\/api\/runs\/([a-f0-9-]+)\/captures$/.exec(path);
  if (capturesMatch?.[1] && request.method === "GET") {
    const query = new URL(request.url).searchParams;
    const page = query.get("page");
    if (page !== null && !/^(0|[1-9][0-9]{0,5})$/.test(page)) {
      throw new SecurityError("not_found", 404, capturePageNotFound);
    }
    return Response.json(
      await reviewCapturePage(
        context,
        uuid(capturesMatch[1]),
        page === null
          ? { itemKey: string(query.get("item")), variantKey: string(query.get("variant")) }
          : { page: Number(page) },
      ),
    );
  }
  const runStateMatch = /^\/api\/runs\/([a-f0-9-]+)\/state$/.exec(path);
  if (runStateMatch?.[1] && request.method === "GET") {
    const selected = new URL(request.url).searchParams.get("comparison");
    return Response.json(
      await reviewPollState(context, uuid(runStateMatch[1]), selected ? uuid(selected) : undefined),
    );
  }
  const queuedCommandMatch = /^\/api\/commands\/([a-f0-9-]+)\/queued$/.exec(path);
  if (queuedCommandMatch?.[1] && request.method === "GET") {
    const task = await finishedReviewTask(context, uuid(queuedCommandMatch[1]));
    if (!task || task.kind !== "review") {
      throw new SecurityError("not_found", 404, "The queued decision was not found.");
    }
    const input: QueuedReviewInput = JSON.parse(task.payload);
    if (input.actorId !== context.identity.githubUserId) {
      throw new SecurityError("not_found", 404, "The queued decision was not found.");
    }
    const run = requireProjectRun(context, await context.service.comparisonRun(input.comparisonId));
    const result = task.result ? object(JSON.parse(task.result)) : null;
    if (task.state === "complete" && !result?.error) {
      // The stored receipt, with no model. This request read the run after the
      // task, so the revision is not older than the receipt. The page reads
      // the model only when the two do not agree.
      return receiptResponse(context, result ?? {}, run.revision);
    }
    if (task.state === "complete" || task.state === "dead") {
      // Other decisions can finish before the browser reads this receipt.
      const model = await reviewModel(context, run.id);
      // A review committed during model construction requires another poll.
      if ((await context.service.run(run.id)).revision === model.comparisonRevision) {
        if (task.state === "dead") {
          return Response.json({ error: failedDecision, model }, { status: 409 });
        }
        return Response.json(
          {
            error:
              result?.code === concurrentChange.code
                ? concurrentChange
                : {
                    code: "conflict",
                    message:
                      typeof result?.error === "string"
                        ? result.error
                        : "The queued decision could not be processed. Review it again.",
                  },
            model,
          },
          { status: 409 },
        );
      }
    }
    return Response.json({ queued: true, commandId: input.commandId }, { status: 202 });
  }
  const commandMatch = reviewCommandRoute.exec(path);
  if (commandMatch?.[1] && request.method === "POST") {
    const comparisonId = uuid(commandMatch[1]);
    const run = requireProjectRun(context, await context.service.comparisonRun(comparisonId));
    const body = await jsonBody(request, 1024 * 1024);
    const sessionId = await reviewSession(context, body.reviewSessionId);
    if (body.verdict !== "approved" && body.verdict !== "rejected") {
      throw new SecurityError("invalid_verdict", 400, "Choose approved or rejected.");
    }
    // A run approval names the run revision and the count of its changes, and
    // no targets. The service selects them.
    const runApproval = body.run === undefined ? undefined : object(body.run);
    if (runApproval && (body.verdict !== "approved" || body.targets !== undefined)) {
      throw new SecurityError(
        "invalid_targets",
        400,
        "A run approval approves the changes of the run and names no targets.",
      );
    }
    const targets = runApproval ? [] : body.targets;
    if (!Array.isArray(targets)) {
      throw new SecurityError("invalid_targets", 400, "The review targets are invalid.");
    }
    if (targets.length > maximumReviewTargets) {
      throw new SecurityError(
        "too_many_targets",
        400,
        `A review command can have ${maximumReviewTargets} targets at most.`,
      );
    }
    const selection = object(body.selection);
    try {
      const input: QueuedReviewInput = {
        commandId: uuid(body.commandId),
        actorId: context.identity.githubUserId,
        sessionId,
        comparisonId,
        verdict: body.verdict,
        targets: targets.map((value) => {
          const target = object(value);
          return { id: string(target.id), expectedRevision: integer(target.expectedRevision) };
        }),
        ...(runApproval
          ? {
              run: {
                revision: integer(runApproval.revision),
                count: integer(runApproval.count, 1),
              },
            }
          : {}),
        selection: { itemKey: string(selection.itemKey), variantKey: string(selection.variantKey) },
        expectedBaselineRevision: integer(body.expectedBaselineRevision),
        ...(body.expectedPromotionId === undefined
          ? {}
          : { expectedPromotionId: string(body.expectedPromotionId) }),
        ...(body.wholeItemKey === undefined ? {} : { wholeItemKey: string(body.wholeItemKey) }),
      };
      if (body.queued === true) {
        if (body.previousCommandId !== undefined)
          input.previousCommandId = uuid(body.previousCommandId);
        // A decision that failed each attempt gets no wake: no pass can run it.
        if ((await enqueueReview(context.database, input)) === "dead") {
          return Response.json(
            { error: failedDecision, model: await reviewModel(context, run.id) },
            { status: 409 },
          );
        }
        await wakeReviewStatus(context, run.id, input.commandId);
        return Response.json({ queued: true, commandId: input.commandId }, { status: 202 });
      }
      const result = await context.service.review({ ...input, now: Date.now() });
      if (!result.noop) await wakeReviewStatus(context, run.id);
      // The receipt, with no model. The run is read after the review state: a
      // write that the state already counts then shows in the run revision.
      const status = await context.service.status(run.id);
      return receiptResponse(
        context,
        decisionReceipt(result, status),
        (await context.service.run(run.id)).revision,
      );
    } catch (error) {
      if (error instanceof ArchivedCommandResultError) {
        return archivedCommandResult(context, error, run.id);
      }
      if (error instanceof ConflictError) {
        return conflictResponse(context, error, run.id);
      }
      throw error;
    }
  }
  const undoMatch = /^\/api\/commands\/([a-f0-9-]+)\/undo$/.exec(path);
  if (undoMatch?.[1] && request.method === "POST") {
    const commandId = uuid(undoMatch[1]);
    const command = await context.database
      .prepare("SELECT comparison_id FROM visonaut_commands WHERE id = ? AND actor_id = ?")
      .bind(commandId, context.identity.githubUserId)
      .first<{ comparison_id: string }>();
    if (!command) {
      throw new SecurityError("not_found", 404, "Your command was not found.");
    }
    const comparison = await context.service.comparison(command.comparison_id);
    const run = await projectRun(context, comparison.run_id);
    const body = await jsonBody(request, 16_384);
    const sessionId = await reviewSession(context, body.reviewSessionId);
    try {
      const result = await context.service.undo({
        commandId,
        undoCommandId: uuid(body.undoCommandId),
        actorId: context.identity.githubUserId,
        sessionId,
        expectedBaselineRevision: integer(body.expectedBaselineRevision),
        now: Date.now(),
      });
      await wakeReviewStatus(context, run.id);
      return commandResult(context, result, run.id);
    } catch (error) {
      if (error instanceof ArchivedCommandResultError) {
        return archivedCommandResult(context, error, run.id);
      }
      if (error instanceof ConflictError) {
        return conflictResponse(context, error, run.id);
      }
      throw error;
    }
  }
  return null;
}

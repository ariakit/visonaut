import { runClosedReasons } from "@visonaut/protocol";
import { fetchOrFail, readFailure, readSuccess } from "../client-error.ts";
import { reviewImageUrl } from "./compact-model.ts";
import type { ReviewMetadata } from "./compact-model.ts";
import { ReviewCommandError } from "./model.ts";
import type {
  ReviewCapturePage,
  ReviewCommandResult,
  ReviewCommands,
  ReviewCounts,
  ReviewImage,
  ReviewItem,
  ReviewModel,
  ReviewPollState,
  ReviewSaveResult,
  ReviewSelection,
  ReviewVariant,
  ReviewVariantPart,
} from "./model.ts";
import { orderVariants } from "./variant-order.ts";

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The service returned an invalid response. Refresh before reviewing.");
  }
  return value as Record<string, unknown>;
}

function string(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("The service returned an invalid text field.");
  }
  return value;
}

function optionalString(value: unknown) {
  return value == null ? undefined : string(value);
}

function number(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error("The service returned an invalid numeric field.");
  }
  return value;
}

function optionalNumber(value: unknown) {
  return value == null ? undefined : number(value);
}

function boolean(value: unknown): boolean {
  if (typeof value !== "boolean") {
    throw new Error("The service returned an invalid state field.");
  }
  return value;
}

function values(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error("The service returned an invalid list.");
  }
  return value;
}

function oneOf<const Values extends readonly string[]>(
  value: unknown,
  choices: Values,
): Values[number] {
  for (const choice of choices) {
    if (value === choice) return choice;
  }
  throw new Error("The service returned an unsupported review state.");
}

function copySource(value: unknown): NonNullable<ReviewVariant["copiedFrom"]> {
  const data = record(value);
  const pullRequestNumber = optionalNumber(data.pullRequestNumber);
  return {
    runId: string(data.runId),
    ...(pullRequestNumber === undefined ? {} : { pullRequestNumber }),
  };
}

function image(value: unknown): ReviewImage | null {
  if (value === null) return null;
  const data = record(value);
  const id = string(data.id);
  return {
    id,
    url: optionalString(data.url) ?? reviewImageUrl(id),
    width: number(data.width),
    height: number(data.height),
    ...(data.expired === true ? { expired: true as const } : {}),
  };
}

function variantPart(value: unknown): ReviewVariantPart {
  const data = record(value);
  return {
    value: string(data.value),
    kind: oneOf(data.kind, [
      "framework",
      "browser",
      "colorScheme",
      "contrast",
      "forcedColors",
      "key",
    ]),
  };
}

function metadata(value: unknown): ReviewMetadata {
  const data = record(value);
  return {
    label: string(data.label),
    labelParts: data.labelParts == null ? undefined : values(data.labelParts).map(variantPart),
    cli: optionalString(data.cli),
    policy: optionalString(data.policy),
    threshold: optionalString(data.threshold),
  };
}

interface SharedReviewEvidence {
  images: Array<ReviewImage | null>;
  metadata: ReviewMetadata[];
  /** The read-only reason of a closed run. The answer has it one time, in its header. */
  readOnlyReason?: string;
  /** The decisions of the run are deleted. The answer has it one time, in its header. */
  decisionsDeleted: boolean;
}

function variant(value: unknown, shared: SharedReviewEvidence): ReviewVariant {
  const data = record(value);
  const index = number(data.metadata);
  const facts = Number.isInteger(index) && index >= 0 ? shared.metadata[index] : undefined;
  if (!facts) {
    throw new Error("The service returned invalid review metadata. Refresh before reviewing.");
  }
  const evidence = (value: unknown) => {
    if (value === null) return null;
    const index = number(value);
    const result = Number.isInteger(index) && index >= 0 ? shared.images[index] : undefined;
    if (!result) {
      throw new Error("The service returned invalid image evidence. Refresh before reviewing.");
    }
    return result;
  };
  const kind = oneOf(data.kind, ["added", "changed", "removed", "unchanged", "pending", "error"]);
  const isChange = kind === "added" || kind === "changed" || kind === "removed";
  return {
    id: string(data.id),
    key: string(data.key),
    ...facts,
    kind,
    revision: number(data.revision),
    verdict: data.verdict === null ? null : oneOf(data.verdict, ["approved", "rejected"]),
    source: data.source === null ? null : oneOf(data.source, ["human", "automatic"]),
    reviewer: optionalString(data.reviewer),
    ownDecision: data.ownDecision == null ? undefined : boolean(data.ownDecision),
    copiedFrom: data.copiedFrom == null ? undefined : copySource(data.copiedFrom),
    reference: evidence(data.reference),
    candidate: evidence(data.candidate),
    diff: evidence(data.diff),
    thumbnail: optionalString(data.thumbnail),
    changedPixels: optionalNumber(data.changedPixels),
    maskExpected: data.maskExpected == null ? undefined : boolean(data.maskExpected),
    candidateOmitted: data.candidateOmitted == null ? undefined : boolean(data.candidateOmitted),
    ratio: optionalNumber(data.ratio),
    referenceProfile: optionalString(data.referenceProfile),
    candidateProfile: optionalString(data.candidateProfile),
    error: optionalString(data.error),
    ...(shared.decisionsDeleted && isChange ? { decisionDeleted: true } : {}),
    rejectDisabledReason: shared.readOnlyReason,
    approveDisabledReason: shared.readOnlyReason,
  };
}

function item(value: unknown, shared: SharedReviewEvidence): ReviewItem {
  const data = record(value);
  return {
    key: string(data.key),
    name: string(data.name),
    variants: orderVariants(values(data.variants).map((value) => variant(value, shared))),
  };
}

/** The items of an answer, with the evidence that its variants share. */
function items(data: Record<string, unknown>): ReviewItem[] {
  const shared: SharedReviewEvidence = {
    images: values(data.images).map(image),
    metadata: values(data.metadata).map(metadata),
    readOnlyReason: data.archived === true ? optionalString(data.readOnlyReason) : undefined,
    decisionsDeleted: data.decisionsDeleted === true,
  };
  return values(data.items).map((value) => item(value, shared));
}

export function parseCapturePage(value: unknown): ReviewCapturePage {
  const data = record(value);
  if (data.format !== "review-captures-2") {
    throw new Error("This review format has changed. Refresh before reviewing.");
  }
  return { page: number(data.page), pages: number(data.pages), items: items(data) };
}

export function parseReviewModel(value: unknown): ReviewModel {
  const data = record(value);
  if (data.format !== "compact-review-3") {
    throw new Error("This review format has changed. Refresh before reviewing.");
  }
  const run = record(data.run);
  const settings = run.comparisonSettings == null ? null : record(run.comparisonSettings);
  const unchanged = record(data.unchanged);
  return {
    preview: data.preview == null ? undefined : boolean(data.preview),
    viewerId: optionalString(data.viewerId),
    viewerLogin: optionalString(data.viewerLogin),
    alertCount: optionalNumber(data.alertCount),
    evidenceState: data.evidenceState == null ? undefined : oneOf(data.evidenceState, ["summary"]),
    imagesExpired: data.imagesExpired == null ? undefined : boolean(data.imagesExpired),
    ...(data.decisionsDeleted == null ? {} : { decisionsDeleted: boolean(data.decisionsDeleted) }),
    run: {
      id: string(run.id),
      ...(run.repository == null ? {} : { repository: string(run.repository) }),
      kind: oneOf(run.kind, ["main", "pull_request", "merge_group"]),
      testedSha: string(run.testedSha),
      attempt: number(run.attempt),
      title: optionalString(run.title),
      createdAt: optionalString(run.createdAt),
      status: string(run.status),
      error: optionalString(run.error),
      ...(settings
        ? {
            comparisonSettings: {
              changed: number(settings.changed),
              loose: number(settings.loose),
            },
          }
        : {}),
      ...(run.closedReason == null
        ? {}
        : { closedReason: oneOf(run.closedReason, runClosedReasons) }),
    },
    comparisonId: string(data.comparisonId),
    comparisonRevision: number(data.comparisonRevision),
    reviewReady: boolean(data.reviewReady),
    comparisonState:
      data.comparisonState == null
        ? undefined
        : oneOf(data.comparisonState, ["comparing", "ready", "invalidated"]),
    historicalComparisons:
      data.historicalComparisons == null
        ? undefined
        : values(data.historicalComparisons).map((value) => {
            const comparison = record(value);
            return {
              id: string(comparison.id),
              ordinal: number(comparison.ordinal),
              state: oneOf(comparison.state, ["comparing", "ready", "invalidated"]),
              createdAt: number(comparison.createdAt),
            };
          }),
    archived: data.archived == null ? undefined : boolean(data.archived),
    readOnlyReason: optionalString(data.readOnlyReason),
    baselineRevision: number(data.baselineRevision),
    promotionId: data.promotionId === null ? null : string(data.promotionId),
    counts: reviewCounts(data.counts),
    unchanged: { count: number(unchanged.count), pages: number(unchanged.pages) },
    items: items(data),
  };
}

export function parseReviewPollState(value: unknown): ReviewPollState {
  const data = record(value);
  const run = record(data.run);
  return {
    run: { status: string(run.status), error: optionalString(run.error) },
    comparisonState: oneOf(data.comparisonState, ["comparing", "ready", "invalidated"]),
    comparisonRevision: number(data.comparisonRevision),
    reviewReady: boolean(data.reviewReady),
    archived: boolean(data.archived),
  };
}

function selection(value: unknown): ReviewSelection {
  const data = record(value);
  return { itemKey: string(data.itemKey), variantKey: string(data.variantKey) };
}

function commandResult(value: unknown): ReviewCommandResult {
  const data = record(value);
  return {
    model: parseReviewModel(data.model),
    commandId: string(data.commandId),
    selection: selection(data.selection),
    noop: data.noop == null ? undefined : boolean(data.noop),
  };
}

function reviewCounts(value: unknown): ReviewCounts {
  const counts = record(value);
  return {
    pending: number(counts.pending),
    rejected: number(counts.rejected),
    approved: number(counts.approved),
  };
}

export function parseSaveResult(value: unknown): ReviewSaveResult {
  const data = record(value);
  return {
    commandId: string(data.commandId),
    selection: selection(data.selection),
    revisions: values(data.revisions).map((value) => {
      const target = record(value);
      return { id: string(target.id), expectedRevision: number(target.expectedRevision) };
    }),
    baselineRevision: number(data.baselineRevision),
    promotionId: data.promotionId === null ? null : string(data.promotionId),
    previousRunRevision: optionalNumber(data.previousRunRevision),
    runRevision: optionalNumber(data.runRevision),
    currentRunRevision: optionalNumber(data.currentRunRevision),
    reviewer: optionalString(data.reviewer),
    runStatus: optionalString(data.runStatus),
    counts: data.counts == null ? undefined : reviewCounts(data.counts),
    noop: data.noop == null ? undefined : boolean(data.noop),
  };
}

// A malformed state is dropped. The status still tells the cause.
function failureEvidence(body: unknown) {
  try {
    const data = record(body);
    return { model: data.model ? parseReviewModel(data.model) : undefined };
  } catch {
    return {};
  }
}

// A decision with one of these codes was not sent with a valid review
// session. The page holds it, and a retry can send it. Each other 409 is a
// conflict with the state of the run.
const heldCodes = ["review_session_expired", "reviewer_changed"];

async function request(path: string, body?: object, signal?: AbortSignal): Promise<unknown> {
  const response = await fetchOrFail(path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  if (response.ok) {
    return readSuccess(response);
  }
  const { message, body: answer, ...facts } = await readFailure(response);
  throw new ReviewCommandError(message, {
    ...facts,
    conflict: facts.status === 409 && !heldCodes.includes(facts.code ?? ""),
    ...failureEvidence(answer),
  });
}

// The wait before each read of a receipt. The service holds the first read until
// the decision is saved, for 2 seconds at most, so that read starts at once. The
// last wait repeats while a decision stays in the queue.
const receiptWaits = [0, 200, 400, 800, 1600, 3200, 5000];

interface ReceiptWait {
  commandId: string;
  signal?: AbortSignal;
  resolve(receipt: Record<string, unknown>): void;
  reject(reason: unknown): void;
}

/**
 * One poll loop for the receipts of the queued decisions of a page. It reads
 * the receipt of the oldest decision only: the service runs the decisions of
 * a page in their order. It reads nothing while the tab is hidden.
 */
function createReceiptPoll() {
  const waiting: ReceiptWait[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reading = false;
  let reads = 0;
  // The unit tests of the client have no document.
  const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
  const schedule = () => {
    if (timer !== undefined) return;
    if (reading) return;
    if (!waiting.length) return;
    if (hidden()) return;
    timer = setTimeout(() => void read(), receiptWaits[Math.min(reads, receiptWaits.length - 1)]);
  };
  // The tab is in front again: the next read comes after the shortest wait.
  const onVisibilityChange = () => {
    if (hidden()) return;
    clearTimeout(timer);
    timer = undefined;
    reads = 0;
    schedule();
  };
  const remove = (entry: ReceiptWait) => {
    const index = waiting.indexOf(entry);
    if (index < 0) return;
    waiting.splice(index, 1);
    // The next decision becomes the oldest, and it starts with the short waits.
    if (index === 0) {
      reads = 0;
      clearTimeout(timer);
      timer = undefined;
      schedule();
    }
    if (waiting.length) return;
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  };
  const read = async () => {
    timer = undefined;
    const entry = waiting[0];
    if (!entry) return;
    if (hidden()) return;
    reading = true;
    reads += 1;
    try {
      const receipt = record(
        await request(
          `/api/commands/${encodeURIComponent(entry.commandId)}/queued`,
          undefined,
          entry.signal,
        ),
      );
      if (receipt.queued !== true) {
        remove(entry);
        entry.resolve(receipt);
      }
    } catch (error) {
      remove(entry);
      entry.reject(error);
    } finally {
      reading = false;
      schedule();
    }
  };
  return (commandId: string, signal?: AbortSignal) =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const entry: ReceiptWait = { commandId, signal, resolve, reject };
      signal?.addEventListener(
        "abort",
        () => {
          remove(entry);
          reject(signal.reason);
        },
        { once: true },
      );
      if (!waiting.length && typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibilityChange);
      }
      waiting.push(entry);
      schedule();
    });
}

/**
 * The commands of a run page. `prepare` starts the review session, and the
 * first save starts it when the page did not. `reviewerId` is the account that
 * the page was loaded for (`viewerId` of its first run model).
 */
export function createReviewCommands(
  runId: string,
  comparisonId?: string,
  reviewerId?: string,
): ReviewCommands {
  const runPath = `/api/runs/${encodeURIComponent(runId)}`;
  const selectedComparisonId = comparisonId;
  const selectedPath = (suffix = "") =>
    selectedComparisonId
      ? `${runPath}${suffix}?comparison=${encodeURIComponent(selectedComparisonId)}`
      : `${runPath}${suffix}`;
  let sessionPromise: Promise<string> | undefined;
  let admission: Promise<unknown> = Promise.resolve();
  const receipt = createReceiptPoll();
  // Each start names the account of the page. The service starts a review
  // session only for that account, so a decision of this page never goes out
  // with another account.
  const startSession = async () =>
    string(
      record(await request("/api/review-sessions", reviewerId ? { reviewerId } : {}))
        .reviewSessionId,
    );
  const reviewSession = () => {
    sessionPromise ??= startSession().catch((error: unknown) => {
      sessionPromise = undefined;
      throw error;
    });
    return sessionPromise;
  };
  // A refusal keeps the ended session, and the next save asks again.
  const renewSession = async () => {
    const reviewSessionId = await startSession();
    sessionPromise = Promise.resolve(reviewSessionId);
    return reviewSessionId;
  };
  return {
    prepare() {
      // The save asks again after a failure, and it shows the cause.
      reviewSession().catch(() => {});
    },
    async save(command, options) {
      // Only admission is serialized. Processing belongs to the server queue.
      const submitted = admission
        .catch(() => {})
        .then(async () => {
          // A run approval sends the run revision and the count, and no list.
          const { targets: _targets, ...runApproval } = command;
          const body = command.run ? runApproval : command;
          const send = async (reviewSessionId: string) =>
            record(
              await request(
                `/api/comparisons/${encodeURIComponent(command.comparisonId)}/commands`,
                { ...body, reviewSessionId, queued: true },
                options?.signal,
              ),
            );
          const reviewSessionId = await reviewSession();
          try {
            return await send(reviewSessionId);
          } catch (error) {
            const sessionEnded =
              error instanceof ReviewCommandError && error.code === "review_session_expired";
            if (!sessionEnded) {
              throw error;
            }
            // The review session ended, for example with a new sign-in. The
            // same command goes out one time with a new session. The service
            // keeps a command that it admitted with the ended session as it
            // is stored, and it answers as for a first admission.
            const renewedSessionId = await renewSession();
            options?.onSessionRenewed?.();
            return send(renewedSessionId);
          }
        });
      admission = submitted;
      const result = await submitted;
      if (result.queued !== true) return parseSaveResult(result);
      options?.onQueued?.();
      return parseSaveResult(await receipt(command.commandId, options?.signal));
    },
    async undo(command) {
      const reviewSessionId = await reviewSession();
      return commandResult(
        await request(`/api/commands/${encodeURIComponent(command.commandId)}/undo`, {
          undoCommandId: command.undoCommandId,
          expectedBaselineRevision: command.expectedBaselineRevision,
          reviewSessionId,
        }),
      );
    },
    async refresh() {
      return parseReviewModel(await request(selectedPath()));
    },
    async capturePage(place) {
      // The captures belong to the run: each comparison of it has the same list.
      const query =
        "page" in place
          ? `page=${place.page}`
          : `item=${encodeURIComponent(place.itemKey)}&variant=${encodeURIComponent(place.variantKey)}`;
      return parseCapturePage(await request(`${runPath}/captures?${query}`));
    },
    async pollStatus() {
      return parseReviewPollState(await request(selectedPath("/state")));
    },
  };
}

/** Router loaders own reads; command sessions remain local to the review page. */
export async function loadReviewModel(
  runId: string,
  comparisonId?: string,
  signal?: AbortSignal,
): Promise<ReviewModel> {
  const path = `/api/runs/${encodeURIComponent(runId)}`;
  const query = comparisonId ? `?comparison=${encodeURIComponent(comparisonId)}` : "";
  return parseReviewModel(await request(`${path}${query}`, undefined, signal));
}

export async function loadReview(
  runId: string,
  comparisonId?: string,
  signal?: AbortSignal,
): Promise<{ model: ReviewModel; commands: ReviewCommands }> {
  const model = await loadReviewModel(runId, comparisonId, signal);
  return { model, commands: createReviewCommands(runId, comparisonId, model.viewerId) };
}

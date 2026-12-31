import type { RunClosedReason } from "@visonaut/protocol";
import { ClientError } from "../client-error.ts";
import type { ClientErrorFacts } from "../client-error.ts";

export type ReviewVerdict = "approved" | "rejected";

export interface ReviewSelection {
  itemKey: string;
  variantKey: string;
}

export interface ReviewImage {
  id: string;
  url: string;
  width: number;
  height: number;
  /** The bytes of the image are gone: the page does not offer a retry. */
  expired?: true;
}

export interface ReviewVariantPart {
  value: string;
  kind: "framework" | "browser" | "colorScheme" | "contrast" | "forcedColors" | "key";
}

export interface ReviewVariant {
  id: string;
  key: string;
  label: string;
  labelParts?: ReviewVariantPart[];
  kind: "added" | "changed" | "removed" | "unchanged" | "pending" | "error";
  revision: number;
  verdict: ReviewVerdict | null;
  source: "human" | "automatic" | null;
  /**
   * The stored profile name of the person of a human decision. It is missing
   * for a person with no stored name.
   */
  reviewer?: string;
  /** True for a human decision of the person who has this page open. */
  ownDecision?: boolean;
  /**
   * The run of the approval that the service copied to this variant. The
   * pull request is missing for a copy from main, a merge queue, or an earlier
   * run of the same pull request.
   */
  copiedFrom?: { runId: string; pullRequestNumber?: number };
  reference: ReviewImage | null;
  candidate: ReviewImage | null;
  diff: ReviewImage | null;
  thumbnail?: string;
  changedPixels?: number;
  maskExpected?: boolean;
  candidateOmitted?: boolean;
  ratio?: number;
  cli?: string;
  policy?: string;
  threshold?: string;
  /** The start of the profile digest, as the page shows it. */
  referenceProfile?: string;
  candidateProfile?: string;
  error?: string;
  /** True for a change of a run whose decisions are deleted. The reader takes it from the header. */
  decisionDeleted?: boolean;
  /** The read-only reason of a closed run, which the reader takes from the header of the answer. */
  rejectDisabledReason?: string;
  approveDisabledReason?: string;
}

export interface ReviewItem {
  key: string;
  name: string;
  variants: ReviewVariant[];
}

export type ComparisonState = "comparing" | "ready" | "invalidated";

export interface HistoricalComparison {
  id: string;
  ordinal: number;
  state: ComparisonState;
  createdAt: number;
}

/** The three review counts of a run, with the definition of the run list. */
export interface ReviewCounts {
  pending: number;
  rejected: number;
  approved: number;
}

/**
 * The first response of a run page. Its items are the screenshots that the
 * service stores a review row for: changed, added, and removed.
 */
export interface ReviewModel {
  preview?: boolean;
  /**
   * The GitHub user ID of the account that read the model. The page names it
   * when it starts a review session, so that its decisions do not go out with
   * another account. A preview has none.
   */
  viewerId?: string;
  /** The GitHub login of the account that read the model. A preview has none. */
  viewerLogin?: string;
  /** Open service alerts, the count of the Status link of the header. */
  alertCount?: number;
  evidenceState?: "summary";
  /**
   * True when the service deleted the decisions of the run. The counts and the
   * changes stay, and no change has its decision.
   */
  decisionsDeleted?: boolean;
  imagesExpired?: boolean;
  run: {
    id: string;
    repository?: string;
    kind: "main" | "pull_request" | "merge_group";
    testedSha: string;
    attempt: number;
    title?: string;
    createdAt?: string;
    status: string;
    error?: string;
    /**
     * The captures whose comparison settings differ from the baseline, and the
     * captures whose settings are looser than the built-in policy (threshold
     * 0.2 and 0 pixels). A run from before the counts does not have the field.
     */
    comparisonSettings?: { changed: number; loose: number };
    /** Why the run closed. A run that closed before the stored reason has none. */
    closedReason?: RunClosedReason;
  };
  comparisonId: string;
  comparisonRevision: number;
  reviewReady: boolean;
  comparisonState?: ComparisonState;
  historicalComparisons?: HistoricalComparison[];
  archived?: boolean;
  readOnlyReason?: string;
  baselineRevision: number;
  promotionId: string | null;
  counts: ReviewCounts;
  /** The screenshots that `items` does not have, and the pages that hold them. */
  unchanged: { count: number; pages: number };
  items: ReviewItem[];
}

/** One page of the unchanged screenshots of a run. */
export interface ReviewCapturePage {
  page: number;
  pages: number;
  items: ReviewItem[];
}

/** A page by its number, or the page that holds one screenshot. */
export type ReviewCapturePlace = { page: number } | ReviewSelection;

/** The small state of a run. The page reads it in place of the run model. */
export interface ReviewPollState {
  run: { status: string; error?: string };
  comparisonState: ComparisonState;
  /** The same value as `comparisonRevision` of the run model. */
  comparisonRevision: number;
  reviewReady: boolean;
  archived: boolean;
}

export interface ReviewTarget {
  id: string;
  expectedRevision: number;
}

export interface ReviewCommand {
  commandId: string;
  previousCommandId?: string;
  comparisonId: string;
  verdict: ReviewVerdict;
  targets: ReviewTarget[];
  wholeItemKey?: string;
  /**
   * A run approval: it approves each change of the run with no decision. Its
   * targets are empty, and the request names no targets.
   */
  run?: { revision: number; count: number };
  expectedPromotionId?: string;
  expectedBaselineRevision: number;
  expectedRunRevision: number;
  selection: ReviewSelection;
}

export interface UndoCommand {
  commandId: string;
  undoCommandId: string;
  expectedBaselineRevision: number;
  /** The Undo of a run approval. The request does not send it. */
  runApproval?: boolean;
}

export interface ReviewCommandResult {
  model: ReviewModel;
  commandId: string;
  selection: ReviewSelection;
  noop?: boolean;
}

/**
 * The receipt of a saved decision. It has no model: the page applies it to the
 * model that it holds.
 */
export interface ReviewSaveResult {
  commandId: string;
  selection: ReviewSelection;
  revisions: ReviewTarget[];
  baselineRevision: number;
  promotionId: string | null;
  /** The run revision that the decision started from. */
  previousRunRevision?: number;
  /** The run revision that the decision made. */
  runRevision?: number;
  /** The run revision when the service answered. */
  currentRunRevision?: number;
  /** The stored profile name of the reviewer, who is the person of this page. */
  reviewer?: string;
  runStatus?: string;
  counts?: ReviewCounts;
  noop?: boolean;
}

export interface ReviewCommands {
  /**
   * Starts the review session before the first decision, so that the first save
   * does not wait for it. It keeps its own failure.
   */
  prepare?(): void;
  save(
    command: ReviewCommand,
    options?: {
      onQueued?(): void;
      /**
       * The review session ended, and the page has a new one. The commands of
       * the ended session cannot be undone.
       */
      onSessionRenewed?(): void;
      signal?: AbortSignal;
    },
  ): Promise<ReviewSaveResult>;
  undo(command: UndoCommand): Promise<ReviewCommandResult>;
  pollStatus(): Promise<ReviewPollState>;
  refresh(): Promise<ReviewModel>;
  capturePage(place: ReviewCapturePlace): Promise<ReviewCapturePage>;
}

export class ReviewCommandError extends ClientError {
  readonly model?: ReviewModel;
  readonly conflict: boolean;

  constructor(
    message: string,
    options: ClientErrorFacts & {
      model?: ReviewModel;
      conflict?: boolean;
    } = {},
  ) {
    super(message, options);
    this.name = "ReviewCommandError";
    this.model = options.model;
    this.conflict = options.conflict ?? false;
  }
}

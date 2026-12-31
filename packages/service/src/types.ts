export interface CaptureIdentity {
  itemKey: string;
  variantKey: string;
}

export interface ApprovalIdentity extends CaptureIdentity {
  projectId: string;
  referenceDigest: string | null;
  candidateDigest: string | null;
  referenceProfileDigest: string | null;
  candidateProfileDigest: string | null;
  comparisonPolicyDigest: string;
}

export interface PlanCapture extends CaptureIdentity {
  testId: string;
}

export interface TrustedShard {
  key: string;
  /** Verified identity for compatible shard inheritance. */
  profileDigest: string;
  environmentProfilePolicy?: "measured";
  environmentProfileDigests?: string[];
  /** Original signed upload attempt for a GitHub-carried successful job. */
  sourceAttempt?: number;
  discovery?: { executorDigest: string; configurationDigest: string };
  tests: string[];
  captures: PlanCapture[];
}

export interface TrustedPlan {
  digest: string;
  shards: TrustedShard[];
}

export interface ReserveRunParams {
  /** Trusted deployment admission bound; repeat reservations remain available. */
  maximumActiveRuns?: number;
  /** Existing App-owned check, verified for this exact workflow attempt by the API. */
  precreatedCheck?: {
    repositoryId: string;
    testedSha: string;
    workflowRunId: string;
    workflowAttempt: number;
    externalId: string;
    checkId: string;
  };
  id: string;
  projectId: string;
  externalRunId: string;
  attempt: number;
  kind: "main" | "pull_request" | "merge_group";
  testedSha: string;
  lineageKey: string;
  plan: TrustedPlan;
  /** Supplied only by the GitHub verifier, never from a capture manifest. */
  verifiedRelatedRunIds: string[];
  verifiedAncestorShas: string[];
  verificationDigest: string;
  rerunShardKeys: string[];
  inheritFromRunId?: string;
  verifiedInheritedShards?: Array<{
    key: string;
    manifestDigest: string;
    captureProfileDigest: string;
  }>;
  now: number;
}

export interface ValidatedImage {
  id: string;
  runId: string;
  digest: string;
  objectKey: string;
  contentType: "image/png" | "image/webp";
  bytes: number;
  width: number;
  height: number;
  role?: "original" | "thumbnail" | "mask";
}

export interface CaptureInventoryPointer {
  objectKey: string;
  digest: string;
  bytes: number;
  captureCount: number;
}

export interface ReferenceCaptureInput extends CaptureIdentity {
  id: string;
  profileDigest: string;
  renderingProfileDigest: string;
  image: ValidatedImage;
  /** The capture metadata. The review row of a removal stores its name and variant. */
  metadata?: Record<string, unknown>;
}

export interface CaptureInput extends CaptureIdentity {
  id: string;
  /** Strictly increasing within the submitted shard; sealing assigns run order. */
  ordinal: number;
  imageId: string;
  profileDigest: string;
  environmentProfileDigest: string;
  testId: string;
  testRetry: number;
  metadata: Record<string, unknown>;
}

export interface TestOutcome {
  testId: string;
  retry: number;
  status: "passed" | "failed" | "skipped" | "timedOut";
}

export interface VerifiedDiscovery {
  executorDigest: string;
  configurationDigest: string;
  inventoryDigest: string;
  verificationDigest: string;
  jobId: string;
  externalRunId: string;
  attempt: number;
  testedSha: string;
  tests: string[];
  /**
   * The identity and the test of each capture. A shard with an inventory
   * sends its captures in pages and must give an empty list: the service then
   * checks each capture of the pages against `tests`, and it requires the
   * identities in increasing order.
   */
  captures: PlanCapture[];
}

export interface CommitShardParams {
  runId: string;
  key: string;
  manifestDigest: string;
  /**
   * Each capture of the shard: one list, or the pages of a capture list one
   * at a time. The service holds one page and the changed captures that it
   * did not write yet.
   */
  captures: readonly CaptureInput[] | AsyncIterable<readonly CaptureInput[]>;
  /** Complete immutable R2 evidence, verified before this service call. */
  inventory?: CaptureInventoryPointer;
  imageRunIds?: string[];
  /** Only a verified local Submit can reuse this pinned accepted representative. */
  localReferenceSnapshotId?: string | null;
  finalTestOutcomes: TestOutcome[];
  /** Server evidence from the trusted executor after GitHub confirms success. */
  verifiedDiscovery?: VerifiedDiscovery;
  now: number;
}

export interface ReviewTarget {
  id: string;
  expectedRevision: number;
}

export interface ReviewParams {
  commandId: string;
  actorId: string;
  sessionId: string;
  comparisonId: string;
  verdict: "approved" | "rejected";
  targets: ReviewTarget[];
  /** Whole-item commands must contain every changed variant in the sealed item. */
  wholeItemKey?: string;
  /**
   * A run approval: it approves each change with no decision. It has no
   * targets. The service saves nothing when the run has another revision or
   * another count of these changes.
   */
  run?: { revision: number; count: number };
  expectedPromotionId?: string;
  expectedBaselineRevision?: number;
  selection: { itemKey: string; variantKey: string };
  now: number;
}

export interface CommandResult {
  commandId: string;
  revisions: ReviewTarget[];
  selection: CaptureIdentity;
  baselineRevision: number;
  promotionId: string | null;
  noop?: boolean;
  /** The count of changes of a run approval. It has no list of revisions. */
  runCount?: number;
  /** Review saves include both revisions so the API can detect other run updates. */
  previousRunRevision?: number;
  runRevision?: number;
}

export interface ComparisonResult {
  outcome: "unchanged" | "changed";
  changedPixels: number;
  ratio: number;
  engineVersion: string;
  codecVersion: string;
  /** The worker sets this before profile changes can change the review outcome. */
  maskExpected?: boolean;
  maskImageId?: string;
  thumbnailImageId?: string;
}

export interface ProjectRow {
  id: string;
  repository_id: string;
  policy_digest: string;
  snapshot_id: string | null;
  promotion_id: string | null;
  baseline_revision: number;
  revision: number;
  fresh_setup: number;
}

/**
 * The facts of a comparison receipt that the caller checked against all the
 * captures of the run and of the reference, one page at a time. With these
 * facts, the receipt lists only the results that are not unchanged and the
 * removals, and the reference captures are only the references of these.
 */
export interface CheckedComparison {
  /** The count of the captures of the run. */
  captureCount: number;
  /** The run of each image that the reference keeps. */
  referenceImageRunIds: string[];
}

/**
 * The captures of a run with comparison settings that deserve a look. Capture
 * code selects the settings, so the service only counts them.
 */
export interface ComparisonSettingsCounts {
  /** The captures whose settings differ from the settings of their baseline. */
  changed: number;
  /** The captures whose settings are looser than the built-in policy. */
  loose: number;
}

export interface RunRow {
  /** The two counts of `ComparisonSettingsCounts`. A run from before the counts has NULL. */
  settings_changed_count?: number | null;
  settings_loose_count?: number | null;
  inventory_key?: string | null;
  inventory_digest?: string | null;
  inventory_bytes?: number | null;
  capture_count?: number | null;
  detail_archived?: number;
  closed_at: number | null;
  closed_reason?: string | null;
  /** The three `ReviewCounts` of a closed run. The operations pass stores them after the close. */
  review_pending?: number | null;
  review_rejected?: number | null;
  review_approved?: number | null;
  /**
   * NULL while D1 keeps the comparison rows and the decisions of the run. The
   * page of a run with a value reads neither.
   */
  review_rows_state?: "deleting" | "deleted" | null;
  id: string;
  project_id: string;
  external_run_id: string;
  attempt: number;
  kind: "main" | "pull_request" | "merge_group";
  tested_sha: string;
  lineage_key: string;
  plan_digest: string;
  state: string;
  active: number;
  comparison_id: string | null;
  revision: number;
  sealed_at: number | null;
}

export interface ComparisonRow {
  purpose: "review" | "historical";
  id: string;
  run_id: string;
  reference_snapshot_id: string | null;
  baseline_revision: number;
  policy_digest: string;
  ordinal: number;
  state: string;
  created_at: number;
}

export interface ReviewRow {
  id: string;
  comparison_id: string;
  item_key: string;
  variant_key: string;
  ordinal: number;
  reference_capture_id: string | null;
  candidate_capture_id: string | null;
  tuple_json: string;
  outcome: string;
  result_json: string | null;
  /** The baseline that Submit stored in the row. A row from before that has none. */
  reference_json?: string | null;
  decision_revision: number;
  decision_id: string | null;
  source_decision_id: string | null;
}

export interface DecisionRow {
  id: string;
  row_id: string;
  revision: number;
  verdict: "approved" | "rejected";
  kind: "human" | "automatic";
  actor_id: string | null;
  command_id: string | null;
  revoked: number;
  tuple_json: string;
}

export interface SnapshotRow {
  inventory_key?: string | null;
  inventory_digest?: string | null;
  inventory_bytes?: number | null;
  capture_count?: number | null;
  inventory_verified?: number;
  id: string;
  project_id: string;
  run_id: string;
  comparison_id: string;
  tested_sha: string;
  state: string;
  reference_eligible: number;
  prefix: string;
}

export interface PromotionRow {
  id: string;
  project_id: string;
  snapshot_id: string;
  previous_snapshot_id: string | null;
  comparison_id: string;
  baseline_revision: number;
  command_id: string | null;
  revoked: number;
}

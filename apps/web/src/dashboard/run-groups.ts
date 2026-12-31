import type { DashboardRun } from "../api/dashboard.ts";

/** A run whose captures or comparison are in progress. */
export function isInProgress(run: Pick<DashboardRun, "state">) {
  return run.state === "comparing" || run.state === "incomplete";
}

/** A run that needs a new capture or a new CI run, not a decision. */
export function needsRecovery(run: Pick<DashboardRun, "state">) {
  return run.state === "needs-recompare" || run.state === "failed";
}

type DecidedRun = Pick<DashboardRun, "state" | "pending" | "rejected">;

/**
 * A run whose changes are all decided, with at least one rejected. It waits
 * for a commit of the author, and not for a reviewer. `pending` also counts
 * the rejected changes.
 */
export function awaitsAuthor(run: DecidedRun) {
  if (run.state !== "rejected") return false;
  if (!run.rejected) return false;
  return (run.pending ?? 0) <= run.rejected;
}

/**
 * A run of the Queue that waits for a decision. The Queue lists these runs
 * first, and the header has their number.
 */
export function awaitsReview(run: DecidedRun) {
  return !isInProgress(run) && !needsRecovery(run) && !awaitsAuthor(run);
}

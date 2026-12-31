import { Link } from "@tanstack/react-router";
import { Check, ImagePlus } from "lucide-react";
import type { DashboardRun } from "../api/dashboard.ts";
import { getExternalLinkProps } from "../components/kit/controls.tsx";
import { formatCount } from "../components/kit/format.ts";
import { EmptyState } from "../components/kit/notice.tsx";
import { getRunRow, RunTable, RunTableSkeleton } from "../components/kit/run-row.tsx";
import type { RunTableGroup } from "../components/kit/run-row.tsx";
import { PageTitle } from "../components/kit/shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { Heading, HeadingLevel } from "../components/ui/heading.tsx";
import { SkeletonBox, SkeletonLine } from "../components/ui/skeleton.tsx";
import type { DashboardShape } from "./dashboard-page.tsx";
import { NextRun } from "./next-run.tsx";
import { awaitsAuthor, awaitsReview, isInProgress, needsRecovery } from "./run-groups.ts";

// The part of the README that says how a repository starts to capture.
const setupGuide = "https://github.com/ariakit/visonaut#capture-and-submit";

export interface QueueProps {
  /** Each run that needs a decision or attention, the newest first. */
  runs: DashboardRun[];
  /** The revision of the baseline. It is 0 before the first baseline. */
  baselineRevision: number;
  /** The repository as `owner/name`. The preview has none. */
  repository?: string;
}

function getGroups(runs: readonly DashboardRun[], waiting: readonly DashboardRun[]) {
  const groups: RunTableGroup[] = [
    { key: "attention", label: "Needs attention", runs: runs.filter(needsRecovery) },
    { key: "author", label: "Waiting for the author", runs: runs.filter(awaitsAuthor) },
    { key: "running", label: "Running", runs: runs.filter(isInProgress) },
  ];
  return [{ key: "review", label: "To review", runs: waiting }, ...groups].filter(
    (group) => group.runs.length > 0,
  );
}

/** The Queue: what waits for a decision, then what runs and what failed. */
export function Queue({ runs, baselineRevision, repository }: QueueProps) {
  if (!runs.length && !baselineRevision) {
    return (
      <EmptyState
        icon={ImagePlus}
        tone="brand"
        title="Waiting for the first capture"
        action={
          <Button $layer="brand" render={<a {...getExternalLinkProps(setupGuide)} />}>
            Read the setup guide
          </Button>
        }
      >
        The first full run on main becomes the baseline. After it, each pull request with a visual
        change shows here.
      </EmptyState>
    );
  }
  if (!runs.length) {
    return (
      <EmptyState
        icon={Check}
        tone="success"
        title="Everything is reviewed"
        action={
          <Button $lightnessPush render={<Link to="/history" />}>
            Open History
          </Button>
        }
      >
        A new run shows here when screenshots change.
      </EmptyState>
    );
  }
  const waiting = runs.filter(awaitsReview);
  const [next, ...others] = waiting;
  const changes = waiting.reduce((sum, run) => sum + getRunRow(run).open, 0);
  const rest = getGroups(runs, others);
  return (
    <>
      <PageTitle description={changes > 0 && `${formatCount(changes, "change")} in total`}>
        {waiting.length
          ? formatCount(waiting.length, "run to review", "runs to review")
          : "Nothing to review now"}
      </PageTitle>
      <HeadingLevel>
        <div className="grid min-w-0 gap-6">
          {next && <NextRun run={next} repository={repository} />}
          {rest.length > 0 && <RunTable aria-label="Other runs" groups={rest} />}
        </div>
      </HeadingLevel>
    </>
  );
}

/** The name and the shape of the Queue while it has no run list. */
export const queueShape: DashboardShape = {
  heading: "Queue",
  shape: (
    <>
      <div className="grid gap-2">
        <Heading $level={2}>
          <span className="sr-only">Queue</span>
          <SkeletonLine className="w-56" />
        </Heading>
        <SkeletonLine className="w-32" />
      </div>
      <SkeletonBox className="h-36 rounded-2xl" />
      <RunTableSkeleton rows={4} />
    </>
  ),
};

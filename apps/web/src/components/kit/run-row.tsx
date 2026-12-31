// The words of a run, its review progress, and the one table of runs. It has
// only the fields that `GET /api/runs` sends.

import { Link } from "@tanstack/react-router";
import { runClosedReasonWords, runClosedWords } from "@visonaut/protocol";
import { cx } from "clava";
import { Fragment } from "react";
import type { ReactNode } from "react";
import type { DashboardRun } from "../../api/dashboard.ts";
import { Badge } from "../ui/badge.tsx";
import { Button, ButtonLabel } from "../ui/button.tsx";
import { Layer } from "../ui/layer.tsx";
import { Skeleton, SkeletonBox, SkeletonCircle, SkeletonLine } from "../ui/skeleton.tsx";
import {
  Table,
  TableCell,
  TableCellContent,
  TableCellFrame,
  TableCellSlot,
  TableCellText,
  TableRow,
  TableRowGroup,
} from "../ui/table.tsx";
import { Text } from "../ui/text.tsx";
import { formatCount, formatDateTime, formatRelativeTime, shortSha } from "./format.ts";
import { getRunResultName, StatusGlyph, statusStyles } from "./status.tsx";
import type { StatusName } from "./status.tsx";

/** One part of the state text. A part with `danger` has the danger color. */
export interface RunStatusPart {
  text: string;
  danger?: boolean;
}

/** What a run row shows, derived from the fields that the run has. */
export interface RunRowModel {
  run: DashboardRun;
  /** The status of the leading disc. A closed run shows its last result. */
  status: StatusName;
  /** `#7752` for a pull request run, and `main` or `merge queue` for each other run. */
  reference: string;
  /** The pull request title. A run of an older row has none. */
  title: string | null;
  /** The 7-character commit. */
  sha: string;
  /** Present from attempt 2. */
  attempt: number | null;
  /** True for a run that waits for a person. */
  review: boolean;
  /** Variants that still need a verdict: `pending` without the rejected ones. */
  open: number;
  rejected: number;
  approved: number;
  /** True for a run that a newer run replaced. Its row reads softer. */
  replaced: boolean;
  /** The state text at the end of the row. */
  parts: RunStatusPart[];
}

/** The one name of each kind of run. */
export const runKindWords: Record<DashboardRun["kind"], string> = {
  main: "Main",
  pull_request: "Pull request",
  merge_group: "Merge queue",
};

/** `#7754` for a pull request run, and the kind in lower case for each other run. */
export function getRunReference(run: Pick<DashboardRun, "kind" | "pullRequestNumber">) {
  if (run.pullRequestNumber != null) {
    return `#${run.pullRequestNumber}`;
  }
  return runKindWords[run.kind].toLowerCase();
}

interface PartsSource {
  run: DashboardRun;
  status: StatusName;
  review: boolean;
  open: number;
  rejected: number;
}

function getParts({ run, status, review, open, rejected }: PartsSource): RunStatusPart[] {
  const word = statusStyles[status].label;
  // A run with a stored reason says why it closed, also a run that expired
  // and so has the state `failed`. Its disc has its last result.
  if (run.closedReason) {
    return [{ text: runClosedReasonWords[run.closedReason] }];
  }
  if (run.state === "superseded") {
    // With no stored reason, the words name no cause. A last result is a fact.
    return [{ text: status === "replaced" ? runClosedWords : word }];
  }
  if (!review) {
    return [{ text: word }];
  }
  const parts: RunStatusPart[] = [];
  // A run whose open variants are all rejected has no `0 changes` part.
  if (open > 0 || rejected === 0) {
    parts.push({ text: formatCount(open, "change") });
  }
  if (rejected > 0) {
    parts.push({ text: `${formatCount(rejected)} rejected`, danger: true });
  }
  return parts;
}

/** Builds the row of one run from the fields that the run has. */
export function getRunRow(run: DashboardRun): RunRowModel {
  const status = getRunResultName(run);
  const closed = run.state === "superseded";
  const review = !closed && (status === "needs-review" || status === "rejected");
  // Only a closed run has no count, and its row has no review.
  const rejected = review ? (run.rejected ?? 0) : 0;
  // `pending` counts the rejected variants too.
  const open = review ? Math.max(0, (run.pending ?? 0) - rejected) : 0;
  return {
    run,
    status,
    reference: getRunReference(run),
    title: run.title ?? null,
    sha: shortSha(run.testedSha),
    attempt: run.attempt > 1 ? run.attempt : null,
    review,
    open,
    rejected,
    approved: review ? (run.approved ?? 0) : 0,
    replaced: closed && (run.closedReason ?? "replaced") === "replaced",
    parts: getParts({ run, status, review, open, rejected }),
  };
}

/** The parts of a review bar: approved, rejected, and open variants. */
export interface ReviewShares {
  approved: number;
  rejected: number;
  open: number;
  total: number;
  /** For example `14 approved, 1 rejected, 17 open`. */
  label: string;
}

/** The shares of a run that waits for a person. Each other run has none. */
export function getReviewShares(
  row: Pick<RunRowModel, "review" | "approved" | "rejected" | "open">,
): ReviewShares | null {
  if (!row.review) return null;
  const total = row.approved + row.rejected + row.open;
  if (total <= 0) return null;
  const label = [
    `${formatCount(row.approved)} approved`,
    `${formatCount(row.rejected)} rejected`,
    `${formatCount(row.open)} open`,
  ].join(", ");
  return { approved: row.approved, rejected: row.rejected, open: row.open, total, label };
}

export interface ReviewBarProps {
  shares: ReviewShares;
  className?: string;
}

/** The approved share, the rejected share, and the open rest as one bar. */
export function ReviewBar({ shares, className, ...props }: ReviewBarProps) {
  return (
    <Layer
      role="img"
      aria-label={shares.label}
      $lightnessOffset={2}
      className={cx("flex h-1.5 w-full gap-px overflow-clip rounded-full", className)}
      {...props}
    >
      {shares.approved > 0 && (
        <Layer $layer="success" className="min-w-1" style={{ flex: `${shares.approved} 0 0` }} />
      )}
      {shares.rejected > 0 && (
        <Layer $layer="danger" className="min-w-1" style={{ flex: `${shares.rejected} 0 0` }} />
      )}
      {shares.open > 0 && <span style={{ flex: `${shares.open} 0 0` }} />}
    </Layer>
  );
}

export interface RunAgeProps {
  /** Milliseconds since the epoch. */
  value: number;
}

/** `23 min ago`, with the date and the time as its title. */
export function RunAge({ value }: RunAgeProps) {
  return (
    <time
      dateTime={new Date(value).toISOString()}
      title={formatDateTime(value)}
      className="whitespace-nowrap"
    >
      {formatRelativeTime(value)}
    </time>
  );
}

/** `17 changes · 1 rejected`, with the rejected count in the danger color. */
export function RunStatusText({ row }: { row: RunRowModel }) {
  return (
    <>
      {row.parts.map((part, index) => (
        <Fragment key={part.text}>
          {index > 0 && <span aria-hidden> · </span>}
          {index > 0 && <span className="sr-only">, </span>}
          {part.danger ? <Text $text="danger">{part.text}</Text> : part.text}
        </Fragment>
      ))}
    </>
  );
}

/** The title of a run, or its kind and its commit when it has none. */
export function getRunName(row: RunRowModel) {
  if (row.title) return row.title;
  if (row.run.pullRequestNumber != null) return `Pull request ${row.reference}`;
  return `${runKindWords[row.run.kind]} ${row.sha}`;
}

/** The facts beside the title: the number, and the attempt from the second one. */
export function getRunFacts(row: RunRowModel) {
  const facts: string[] = [];
  if (row.title && row.run.pullRequestNumber != null) facts.push(row.reference);
  if (row.attempt != null) facts.push(`attempt ${row.attempt}`);
  return facts;
}

/**
 * The name of the link of a row: the state, the title, and the facts. The runs
 * of one pull request have one title, so the title alone does not say which run
 * the link opens.
 */
function getRunLinkName(row: RunRowModel) {
  const word = statusStyles[row.status].label;
  // A closed run without a last result has the mark of a replaced run. Its text
  // says why it closed.
  const state = row.status === "replaced" ? (row.parts[0]?.text ?? word) : word;
  return `${state}: ${[getRunName(row), ...getRunFacts(row)].join(", ")}`;
}

export interface RunTableGroup {
  key: string;
  /** The heading of the group. A group without one has no heading row. */
  label?: string;
  runs: readonly DashboardRun[];
}

export interface RunTableProps {
  "aria-label": string;
  groups: readonly RunTableGroup[];
  /** Content after the title of a run, such as the runs of a pull request. */
  renderDetail?(run: DashboardRun): ReactNode;
  /** Rows after the row of a run, such as its earlier runs. */
  renderAfter?(run: DashboardRun): ReactNode;
  className?: string;
}

export interface RunTableRowProps {
  run: DashboardRun;
  detail?: ReactNode;
  /** An earlier run, under the newest run of its pull request. */
  earlier?: boolean;
}

/**
 * One run: its state, its title, its progress, its result, and its age. The
 * link of the title covers the row. A run that waits for a person has the
 * action of the row.
 */
export function RunTableRow({ run, detail, earlier }: RunTableRowProps) {
  const row = getRunRow(run);
  const shares = getReviewShares(row);
  const quiet = earlier || row.replaced;
  const facts = getRunFacts(row);
  return (
    <TableRow className="group/run relative">
      <TableCell $truncate className={cx(earlier && "ps-9")}>
        <TableCellFrame>
          <TableCellSlot $size="lg">
            <StatusGlyph status={row.status} decorative circled className="size-[1.125em]" />
          </TableCellSlot>
          <TableCellContent className="min-w-0 flex-initial!">
            <TableCellText
              $truncate
              $weight={quiet ? "normal" : "medium"}
              $ink={quiet ? 70 : undefined}
              render={
                <Link
                  to="/runs/$runId"
                  params={{ runId: run.id }}
                  aria-label={getRunLinkName(row)}
                  // A narrow table cuts a long title.
                  title={row.title ?? undefined}
                  className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
                />
              }
            >
              {getRunName(row)}
            </TableCellText>
            {/* A narrow table has no room beside the title, so its facts go
                below it. */}
            <Text
              $ink={60}
              className="flex flex-wrap items-center gap-x-2 tabular-nums @md/runs:hidden"
            >
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
              <span>
                <RunStatusText row={row} />
              </span>
              {detail && <span className="relative">{detail}</span>}
            </Text>
          </TableCellContent>
          {facts.length > 0 && (
            <TableCellText $ink={60} className="flex-none tabular-nums @max-md/runs:hidden">
              {facts.join(" · ")}
            </TableCellText>
          )}
          {detail && <span className="relative flex-none @max-md/runs:hidden">{detail}</span>}
        </TableCellFrame>
      </TableCell>
      <TableCell $fit className="@max-3xl/runs:hidden">
        {shares && (
          <div className="w-36">
            <ReviewBar shares={shares} />
          </div>
        )}
      </TableCell>
      <TableCell $fit $nowrap $ink={quiet ? 60 : 80} className="tabular-nums @max-md/runs:hidden">
        <RunStatusText row={row} />
      </TableCell>
      <TableCell numeric $fit $nowrap $ink={60}>
        <RunAge value={run.createdAt} />
      </TableCell>
      <TableCell $fit className="@max-lg/runs:hidden">
        {row.open > 0 && !earlier && (
          <TableCellSlot $kind="box">
            {/* The link of the title is the link of the row, so this one is only
                its picture for a mouse. */}
            <Button
              $lightnessPush
              $p={1}
              render={<Link to="/runs/$runId" params={{ runId: run.id }} tabIndex={-1} />}
              aria-hidden
            >
              <ButtonLabel>Review</ButtonLabel>
            </Button>
          </TableCellSlot>
        )}
      </TableCell>
    </TableRow>
  );
}

/** The one table of runs, for the Queue and for History. */
export function RunTable({
  groups,
  renderDetail,
  renderAfter,
  className,
  "aria-label": label,
}: RunTableProps) {
  return (
    <div className={cx("@container/runs min-w-0", className)}>
      <Table
        aria-label={label}
        $borderBlock
        $borderInline={false}
        $p={3}
        // A narrow table hides columns, so it needs no box that scrolls.
        scroller={<div />}
        container={{ $border: true, $rounded: "2xl", $layer: true, className: "overflow-clip" }}
      >
        <TableRowGroup group="head" className="sr-only">
          <TableRow>
            <TableCell $grow>Run</TableCell>
            <TableCell $fit className="@max-3xl/runs:hidden">
              Review progress
            </TableCell>
            <TableCell $fit className="@max-md/runs:hidden">
              Result
            </TableCell>
            <TableCell $fit>Age</TableCell>
            <TableCell $fit className="@max-lg/runs:hidden">
              Action
            </TableCell>
          </TableRow>
        </TableRowGroup>
        {groups.map((group) => (
          <TableRowGroup key={group.key}>
            {group.label && (
              <TableRow $hover={false}>
                <TableCell header="row" scope="rowgroup" colSpan={5} $lightnessOffset={0.5}>
                  <span className="flex items-center gap-2">
                    {group.label}
                    <Text $ink={60} $weight="normal" className="tabular-nums">
                      {formatCount(group.runs.length)}
                    </Text>
                  </span>
                </TableCell>
              </TableRow>
            )}
            {group.runs.map((run) => (
              <Fragment key={run.id}>
                <RunTableRow run={run} detail={renderDetail?.(run)} />
                {renderAfter?.(run)}
              </Fragment>
            ))}
          </TableRowGroup>
        ))}
      </Table>
    </div>
  );
}

const titleWidths = ["w-1/2", "w-2/5", "w-3/5"];

/** The shape of the table before its runs load. */
export function RunTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Skeleton aria-hidden>
      <Layer className="grid overflow-clip rounded-2xl border border-(--ak-edge) [&>*+*]:border-t [&>*+*]:border-(--ak-edge)">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 p-3">
            <SkeletonCircle className="size-[1.25em] flex-none" />
            <SkeletonLine className={titleWidths[index % titleWidths.length]} />
            <SkeletonBox className="ms-auto h-1.5 w-40 rounded-full" />
            <SkeletonLine className="w-16" />
          </div>
        ))}
      </Layer>
    </Skeleton>
  );
}

/** The number of runs, for a badge of the navigation. */
export function CountBadge({
  count,
  label,
  danger,
}: {
  count: number;
  label: string;
  danger?: boolean;
}) {
  return (
    <Badge $kind="solid" $round $layer={danger ? "danger" : "brand"} aria-label={label}>
      {formatCount(count)}
    </Badge>
  );
}

import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useId } from "react";
import type { ReactNode } from "react";
import type { DashboardRun } from "../api/dashboard.ts";
import { getExternalLinkProps } from "../components/kit/controls.tsx";
import { formatCount } from "../components/kit/format.ts";
import {
  getReviewShares,
  getRunName,
  getRunRow,
  ReviewBar,
  RunAge,
} from "../components/kit/run-row.tsx";
import type { RunRowModel } from "../components/kit/run-row.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../components/ui/button.tsx";
import { Frame } from "../components/ui/frame.tsx";
import { Heading } from "../components/ui/heading.tsx";
import { Text } from "../components/ui/text.tsx";

/** What the main button of a run says: how much is left. */
function getReviewLabel(row: RunRowModel) {
  if (row.open > 0) return `Review ${formatCount(row.open, "change")}`;
  return "Open the run";
}

interface FactsProps {
  row: RunRowModel;
  repository?: string;
}

interface FactProps {
  /** The page on GitHub. Without it, the fact is text. */
  href?: string;
  /** The name of the link. */
  label: string;
  children: ReactNode;
}

function Fact({ href, label, children }: FactProps) {
  if (!href) return <span>{children}</span>;
  return (
    <a
      {...getExternalLinkProps(href)}
      aria-label={label}
      className="rounded-sm underline decoration-(--ak-edge) underline-offset-4 hover:decoration-current"
    >
      {children}
    </a>
  );
}

/** A run with no title has its number or its commit as the heading. */
function Facts({ row, repository }: FactsProps) {
  const { run } = row;
  const github = repository && `https://github.com/${repository}`;
  const number = run.pullRequestNumber;
  return (
    <Text $ink={70} render={<p />} className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {row.title && number != null && (
        <Fact
          href={github && `${github}/pull/${number}`}
          label={`Pull request #${number} on GitHub`}
        >{`#${number}`}</Fact>
      )}
      {(row.title || number != null) && (
        <Text $font="mono" $size={0.93}>
          <Fact
            href={github && `${github}/commit/${run.testedSha}`}
            label={`Commit ${row.sha} on GitHub`}
          >
            {row.sha}
          </Fact>
        </Text>
      )}
      {row.attempt != null && <span>{`Attempt ${row.attempt}`}</span>}
      <RunAge value={run.createdAt} />
    </Text>
  );
}

export interface NextRunProps {
  run: DashboardRun;
  /** The repository as `owner/name`, for the links to GitHub. */
  repository?: string;
}

/** The next run to review: the one big thing of the Queue. */
export function NextRun({ run, repository }: NextRunProps) {
  const headingId = useId();
  const row = getRunRow(run);
  const shares = getReviewShares(row);
  return (
    <Frame
      $layer
      $border
      $rounded="2xl"
      $p={6}
      render={<article aria-labelledby={headingId} />}
      className="grid min-w-0 gap-6 shadow-sm md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
    >
      <div className="grid min-w-0 gap-2">
        <Heading id={headingId} $level={3} className="line-clamp-2 font-semibold text-balance">
          {getRunName(row)}
        </Heading>
        <Facts row={row} repository={repository} />
        {shares && <ReviewBar shares={shares} className="mt-3 max-w-md" />}
      </div>
      <Button
        $layer="brand"
        $p={3}
        render={<Link to="/runs/$runId" params={{ runId: run.id }} />}
        className="max-md:w-full"
      >
        <ButtonLabel>{getReviewLabel(row)}</ButtonLabel>
        <ButtonSlot>
          <ArrowRight strokeWidth={2} />
        </ButtonSlot>
      </Button>
    </Frame>
  );
}

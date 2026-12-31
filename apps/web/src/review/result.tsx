import { Link } from "@tanstack/react-router";
import { ArrowRight, ArrowUpRight, Check, Images, Undo2, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { getExternalLinkProps } from "../components/kit/controls.tsx";
import { formatCount } from "../components/kit/format.ts";
import { iconStroke, surfaceMix } from "../components/kit/tokens.ts";
import { Button, ButtonLabel, ButtonSlot } from "../components/ui/button.tsx";
import { Frame } from "../components/ui/frame.tsx";
import { Heading } from "../components/ui/heading.tsx";
import { Text } from "../components/ui/text.tsx";
import type { ReviewModel } from "./model.ts";
import { getRunProgress } from "./run-words.ts";
import type { RunResult } from "./run-words.ts";

export interface ResultNextRun {
  /** `#7754`, or the kind of the run. */
  label: string;
  runId: string;
}

export interface ResultProps {
  model: ReviewModel;
  result: RunResult;
  next: ResultNextRun | null;
  /** The number of all screenshots of the run, when the page knows it. */
  screenshots?: number;
  onShowAll(): void;
  /** Opens the first rejected change. */
  onShowRejected: (() => void) | null;
  pullRequestUrl: string | null;
  onUndo: (() => void) | null;
}

/** The counts, and what the run waits for. The title has the verdict. */
function getSentence(model: ReviewModel) {
  const { shares, screenshots } = getRunProgress(model);
  if (!shares) return `No screenshot differs from baseline ${formatCount(model.baselineRevision)}.`;
  const where = `in ${formatCount(screenshots, "screenshot")}`;
  if (!shares.rejected) return `${formatCount(shares.total, "change")} ${where}.`;
  const counts = `${formatCount(shares.approved)} approved and ${formatCount(shares.rejected)} rejected ${where}.`;
  const waits = model.run.kind === "pull_request" && !model.archived;
  if (!waits) return counts;
  return `${counts} The pull request waits for a new commit that corrects them.`;
}

/**
 * The end of a review (D-WORK-05): what the result is, and the next step, in
 * the place of the stage and the bar.
 */
export function Result({
  model,
  result,
  next,
  screenshots,
  onShowAll,
  onShowRejected,
  pullRequestUrl,
  onUndo,
}: ResultProps) {
  const { rejected } = result;
  const color = rejected ? "danger" : "success";
  const Icon = rejected ? X : Check;
  const titleId = useId();
  const sentenceId = useId();
  const mainAction = useRef<HTMLAnchorElement>(null);

  // The main action takes the focus when the result shows, so Enter opens the
  // next run. A control that has the focus keeps it: only the page root or the
  // document body gives it away.
  useEffect(() => {
    const action = mainAction.current;
    if (!action) return;
    const active = action.ownerDocument.activeElement;
    if (active && !active.contains(action)) return;
    action.focus({ preventScroll: true });
  }, []);

  return (
    <Frame
      $p={6}
      render={<section aria-labelledby={titleId} />}
      className="m-auto grid max-w-lg justify-items-center gap-6 text-center"
    >
      <Frame aria-hidden $layer={color} $mix={surfaceMix} $rounded="full" $forceRounded $p={4}>
        <Text $text={color} className="flex">
          <Icon strokeWidth={iconStroke} className="size-8" />
        </Text>
      </Frame>
      <div className="grid gap-2">
        <Heading id={titleId} $level={2} className="font-semibold">
          {result.title}
        </Heading>
        <Text id={sentenceId} $ink={70} render={<p />} className="text-pretty">
          {getSentence(model)}
        </Text>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {next ? (
          <Button
            $layer="brand"
            $p={3}
            aria-describedby={`${titleId} ${sentenceId}`}
            render={<Link ref={mainAction} to="/runs/$runId" params={{ runId: next.runId }} />}
          >
            <ButtonLabel>{`Review ${next.label} next`}</ButtonLabel>
            <ButtonSlot>
              <ArrowRight />
            </ButtonSlot>
          </Button>
        ) : (
          <Button
            $layer="brand"
            $p={3}
            aria-describedby={`${titleId} ${sentenceId}`}
            render={<Link ref={mainAction} to="/" />}
          >
            <ButtonLabel>Back to the Queue</ButtonLabel>
          </Button>
        )}
        {onShowRejected && (
          <Button $lightnessPush $p={3} onClick={onShowRejected}>
            <ButtonLabel>Show the rejected changes</ButtonLabel>
          </Button>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-1">
        {onUndo && (
          <Button onClick={onUndo}>
            <ButtonSlot>
              <Undo2 />
            </ButtonSlot>
            <ButtonLabel>Undo the last decision</ButtonLabel>
          </Button>
        )}
        <Button onClick={onShowAll}>
          <ButtonSlot>
            <Images />
          </ButtonSlot>
          <ButtonLabel>
            {screenshots == null
              ? "All screenshots"
              : `All ${formatCount(screenshots, "screenshot")}`}
          </ButtonLabel>
        </Button>
        {pullRequestUrl && (
          <Button render={<a {...getExternalLinkProps(pullRequestUrl)} />}>
            <ButtonLabel>Pull request</ButtonLabel>
            <ButtonSlot>
              <ArrowUpRight />
            </ButtonSlot>
          </Button>
        )}
      </div>
    </Frame>
  );
}

// The stage of the review page: the images of the selected variant on one
// stage, with the state of the images in the status row of the stage. The
// frame gives it the run, the variant, and the state of the comparison, and
// it reads the keys of the views from `useStageHost`.

import { useEffect, useEffectEvent } from "react";
import { Hourglass, TriangleAlert } from "lucide-react";
import { canShowMode } from "../components/kit/bar/view-controls.tsx";
import { EmptyState, Notice } from "../components/kit/notice.tsx";
import { getChipState, StateChip, useLateLoad } from "../components/kit/stage/chip.tsx";
import { ReviewStage } from "../components/kit/stage/stage.tsx";
import { hasMaskLayer } from "../components/kit/stage/model.ts";
import { useStageView } from "../components/kit/stage/view.ts";
import type { StageEngine } from "../components/kit/stage/view.ts";
import { useStoredView } from "../components/kit/view-store.ts";
import type { StoredView, ViewMode } from "../components/kit/view-types.ts";
import { Button } from "../components/ui/button.tsx";
import { Text } from "../components/ui/text.tsx";
import type { ReviewModel, ReviewVariant } from "./model.ts";
import { getClosedWords } from "./run-words.ts";
import { noImageBytes, useEvidence } from "./use-evidence.ts";

export interface UseStageHostParams {
  model: ReviewModel;
  /** The variant on the stage. */
  variant: ReviewVariant | undefined;
  /** A new number loads the images again. */
  retry: number;
  /** Gives a new `retry`, as the button of a failed load does. */
  onRetry(): void;
}

export interface StageHostState {
  /** The mode and the mask switch, which the browser remembers. */
  stored: StoredView;
  /** The view on the stage: the mode on screen, the zoom, and the place. */
  view: StageEngine;
  evidence: ReturnType<typeof useEvidence>;
  /** True when each image of the stage passed its checks. A decision waits for it. */
  ready: boolean;
  /** The keys of the stage: a lowercase key gives its action. */
  keys: Partial<Record<string, () => void>>;
}

/**
 * The state of the stage: the stored view, the view on screen, and the
 * images. The frame calls it once, gives the result to `StageHost`, and sends
 * the keys of `keys`. F shows the current image, G the baseline in the same
 * place, S the two panes, W the swipe, O the overlay, and D turns the mask
 * off and on. No held key shows the baseline. When the browser is online
 * again, an image that failed to load loads again.
 * @example
 * const stage = useStageHost({ model, variant, retry, onRetry });
 * <StageHost stage={stage} model={model} variant={variant} … />
 */
export function useStageHost({
  model,
  variant,
  retry,
  onRetry,
}: UseStageHostParams): StageHostState {
  const stored = useStoredView();
  const summary = model.evidenceState === "summary";
  const view = useStageView({ variant, mode: stored.mode, expired: summary });
  const evidence = useEvidence({
    comparisonId: model.comparisonId,
    variant: summary ? undefined : variant,
    retry,
  });
  // A connection that comes back cannot fix bytes that do not decode, so
  // only a failed load starts a new request.
  const failedLoad = evidence.failure === "load";
  const onOnline = useEffectEvent(onRetry);
  useEffect(() => {
    if (!failedLoad) return;
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [failedLoad]);
  // A key for a mode that the images cannot show does nothing, as its
  // disabled button does, so the stored mode stays for the next variant.
  const setMode = (mode: ViewMode) => {
    if (!canShowMode(mode, view.subject)) return;
    stored.setMode(mode);
  };
  return {
    stored,
    view,
    evidence,
    ready: evidence.status === "ready",
    keys: {
      f: () => setMode("new"),
      g: () => setMode("original"),
      s: () => setMode("side"),
      w: () => setMode("swipe"),
      o: () => setMode("overlay"),
      // A variant with no mask and no size band keeps the switch, as its
      // disabled button does.
      d: () => {
        if (!hasMaskLayer(view.subject)) return;
        stored.setMask(!stored.mask);
      },
    },
  };
}

export interface StageHostProps {
  stage: StageHostState;
  model: ReviewModel;
  variant: ReviewVariant;
  /** The comparison stopped: it failed, it is out of date, or the run closed. */
  terminal: boolean;
  /** A command is being saved. */
  busy: boolean;
  onRetryImages(): void;
}

function terminalTitle(model: ReviewModel) {
  const closed = getClosedWords(model.run);
  if (closed) return closed;
  if (model.run.status === "needs-recompare") return "The comparison is out of date";
  return "The comparison failed";
}

function terminalMessage(model: ReviewModel) {
  if (getClosedWords(model.run)) return "This run takes no more decisions.";
  switch (model.run.status) {
    case "needs-recompare":
      return "Run the workflow again to compare the newest screenshots.";
    case "failed":
      return "Run the workflow again. Nothing here can be reviewed.";
    default:
      return "This comparison was replaced. Nothing here can be reviewed.";
  }
}

interface StageProblemProps {
  stage: StageHostState;
  model: ReviewModel;
  variant: ReviewVariant;
  terminal: boolean;
  busy: boolean;
  onRetryImages(): void;
}

/**
 * The error of the stage, for its status row: a stopped comparison, missing
 * or expired evidence, or an image that failed its checks. A failed load and
 * bytes that do not decode have the button Load the images again.
 */
function StageProblem({ stage, model, variant, terminal, busy, onRetryImages }: StageProblemProps) {
  const { evidence } = stage;
  const expired = !terminal && evidence.failure === "expired";
  const retryImages = !terminal && (evidence.failure === "load" || evidence.failure === "decode");
  let title = "Comparison evidence incomplete";
  if (terminal) {
    title = terminalTitle(model);
  } else if (expired) {
    title = "Image history expired";
  } else if (retryImages) {
    title = "Image evidence unavailable";
  }
  return (
    <Notice
      tone={terminal || expired ? "neutral" : "danger"}
      icon={expired ? Hourglass : TriangleAlert}
      title={title}
      action={
        retryImages && (
          <Button disabled={busy} onClick={onRetryImages}>
            Load the images again
          </Button>
        )
      }
      className="w-140 max-w-full shadow-md"
    >
      {terminal ? (
        <>
          {terminalMessage(model)}
          {variant.error && ` ${variant.error}`}
        </>
      ) : (
        evidence.error
      )}
    </Notice>
  );
}

/**
 * The stage: the read-only reason, and the images with their state in the
 * status row of the stage. The decision bar has the view and zoom controls.
 * A closed review with no image bytes shows a summary.
 */
export function StageHost({
  stage,
  model,
  variant,
  terminal,
  busy,
  onRetryImages,
}: StageHostProps) {
  const { evidence, view, stored } = stage;
  const loading = evidence.status === "loading" && !terminal;
  const late = useLateLoad(loading && variant.kind !== "pending", evidence.identity);
  let status = <StateChip state={getChipState(view.subject, late)} />;
  // The page says above the stage that a closed run takes no decision.
  const closed = terminal && !!model.archived;
  if ((terminal && !closed) || evidence.status === "error") {
    status = (
      <StageProblem
        stage={stage}
        model={model}
        variant={variant}
        terminal={terminal}
        busy={busy}
        onRetryImages={onRetryImages}
      />
    );
  } else if (variant.kind === "pending") {
    status = <StateChip state={{ kind: "comparing" }} />;
  }
  const readOnly = variant.approveDisabledReason ?? variant.rejectDisabledReason;
  return (
    <section aria-label="Selected variant" tabIndex={-1} className="flex min-h-0 flex-1 flex-col">
      {!model.archived && readOnly && (
        <Text $ink={70} render={<p />} className="px-4 py-2">
          {readOnly}
        </Text>
      )}
      {model.evidenceState === "summary" ? (
        <EmptyState
          icon={Hourglass}
          title={model.imagesExpired ? "The images are deleted" : "This review is closed"}
          className="my-auto"
        >
          {noImageBytes}
        </EmptyState>
      ) : (
        <div
          className="review-evidence grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]"
          data-evidence={terminal ? "terminal" : evidence.status}
        >
          <ReviewStage
            view={view}
            name={variant.label}
            mask={stored.mask}
            images={evidence.images}
            requestKey={evidence.identity}
            onReport={evidence.report}
            status={status}
            aria-busy={evidence.status === "loading" || undefined}
            $layer="canvas"
            $darken={1}
            className="min-h-64"
          />
        </div>
      )}
    </section>
  );
}

import { useEvent } from "@ariakit/react-utils";
import { cx } from "clava";
import { ArrowDown, ArrowUp, Images, PanelLeft } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DecisionControls } from "../components/kit/bar/decisions.tsx";
import { RunApprovalDialog } from "../components/kit/bar/run-approval.tsx";
import type { RunApprovalCounts } from "../components/kit/bar/run-approval.tsx";
import { StatusLine } from "../components/kit/bar/status-line.tsx";
import { ViewControls } from "../components/kit/bar/view-controls.tsx";
import { IconButton } from "../components/kit/controls.tsx";
import { formatCount } from "../components/kit/format.ts";
import {
  reviewKeyGroups,
  ShortcutsDialog,
  ShortcutsProvider,
  useShortcuts,
} from "../components/kit/keys.tsx";
import { getContextPath } from "../components/kit/list/model.ts";
import { setListOpen, useListOpen } from "../components/kit/list/list-display.ts";
import { Filmstrip, ScreenshotList } from "../components/kit/list/screenshot-list.tsx";
import { useScreenshotList } from "../components/kit/list/use-screenshot-list.ts";
import type { ScreenshotListState } from "../components/kit/list/use-screenshot-list.ts";
import { EmptyState, Notice } from "../components/kit/notice.tsx";
import { VariantPicker } from "../components/kit/variants/variant-picker.tsx";
import { panelHeader } from "../components/kit/tokens.ts";
import { Button } from "../components/ui/button.tsx";
import { Frame } from "../components/ui/frame.tsx";
import { Heading, HeadingLevel } from "../components/ui/heading.tsx";
import { Layer } from "../components/ui/layer.tsx";
import { Shell, ShellFull, ShellMain, ShellMainBody } from "../components/ui/shell.tsx";
import { Text } from "../components/ui/text.tsx";
import { getDecisions, getStatusMessage, reviewActionsId, useBarHost } from "./bar-host.ts";
import { CaptureDetails, getChangeWords } from "./capture-details.tsx";
import type { ReviewCommands, ReviewModel, ReviewSelection, ReviewVariant } from "./model.ts";
import { nextPending } from "./navigation.ts";
import { Result } from "./result.tsx";
import { getPullRequestUrl, getRunIdentity, RunHeader } from "./run-header.tsx";
import { getClosedWords, getRunResult } from "./run-words.ts";
import { getFamilyLabels, getSessionItem, pickItem, pickVariant } from "./session-items.ts";
import { StageHost, useStageHost } from "./stage-host.tsx";
import { usePreload } from "./use-evidence.ts";
import { useNextRun } from "./use-next-run.ts";
import { useReviewKeys } from "./use-review-keys.ts";
import { useReviewSession } from "./use-review-session.ts";
import { useUnchangedScreenshots } from "./use-unchanged-screenshots.ts";
import { useVariantMemory } from "./use-variant-memory.ts";

export interface ReviewWorkspaceProps {
  model: ReviewModel;
  commands: ReviewCommands;
  route?: ReviewRoute;
  /** Tells the route when a decision is not sent or not saved. */
  onUnsentDecisionsChange?(unsent: boolean): void;
}

export interface ReviewRoute {
  runId: string;
  comparisonId?: string;
  /**
   * The place of the link. A link with a screenshot and no variant opens the
   * variant of a row click.
   */
  selection?: { itemKey: string; variantKey?: string };
  onSelect(selection: ReviewSelection): void;
}

/** True when the page has the list beside the stage (`lg`). */
function isWidePage() {
  return window.matchMedia("(min-width: 64rem)").matches;
}

interface SkipLinkProps {
  className?: string;
}

/**
 * The first Tab stop of the page: a link to the decision bar, over the page
 * while it has the focus. The link moves the focus itself: a jump to the
 * fragment would add an entry to the history of the run.
 */
function SkipLink({ className }: SkipLinkProps) {
  return (
    <div
      className={cx(
        "sr-only focus-within:not-sr-only focus-within:fixed focus-within:start-3 focus-within:top-3 focus-within:z-50",
        className,
      )}
    >
      <Button
        $layer="brand"
        render={<a href={`#${reviewActionsId}`} />}
        onClick={(event) => {
          event.preventDefault();
          event.currentTarget.ownerDocument.getElementById(reviewActionsId)?.focus();
        }}
      >
        Skip to review actions
      </Button>
    </div>
  );
}

function findRejected(items: ReviewModel["items"]): ReviewSelection | null {
  for (const item of items) {
    for (const variant of item.variants) {
      if (variant.kind === "unchanged") continue;
      if (variant.verdict !== "rejected") continue;
      return { itemKey: item.key, variantKey: variant.key };
    }
  }
  return null;
}

function initialSelection(model: ReviewModel): ReviewSelection {
  const item = pickItem(model.items);
  const variant = item && pickVariant(item);
  if (!item || !variant) return { itemKey: "", variantKey: "" };
  return { itemKey: item.key, variantKey: variant.key };
}

export function ReviewWorkspace(props: ReviewWorkspaceProps) {
  // The provider keeps the keyboard switch in the browser, and the key hints
  // of the page hide while the switch is off.
  return (
    <ShortcutsProvider>
      <ReviewSession key={props.model.run.id} {...props} />
    </ShortcutsProvider>
  );
}

/**
 * The review page: the run with its progress, the screenshots, the images of
 * the selected variant, and the decisions.
 */
function ReviewSession({
  model: suppliedModel,
  commands,
  route,
  onUnsentDecisionsChange,
}: ReviewWorkspaceProps) {
  const [localSelection, setLocalSelection] = useState(() => initialSelection(suppliedModel));
  const { enabled: shortcuts } = useShortcuts();
  const [retry, setRetry] = useState(0);
  const listOpen = useListOpen();
  // A narrow page has no room for the list beside the stage, so the list opens
  // in the place of the stage.
  const [narrowListOpen, setNarrowListOpen] = useState(false);
  const [approval, setApproval] = useState<RunApprovalCounts | null>(null);
  const memory = useVariantMemory(route?.selection);
  // The keys of the screenshots that the list shows, for the advance after a
  // decision. The list comes after the session, so a ref gives it the order.
  const visibleOrder = useRef<readonly string[]>([]);
  const workspace = useRef<HTMLDivElement>(null);
  const focusWorkspace = () => workspace.current?.focus({ preventScroll: true });
  const select = (next: ReviewSelection) => {
    if (route) route.onSelect(next);
    else setLocalSelection(next);
  };
  const session = useReviewSession({
    model: suppliedModel,
    commands,
    onSelect: select,
    onFocus: focusWorkspace,
    onRefresh: () => setRetry((value) => value + 1),
    getOrder: () => visibleOrder.current,
  });
  const { model: changedModel, busy, terminalComparison, unsentDecisions } = session;
  useEffect(() => {
    onUnsentDecisionsChange?.(unsentDecisions);
  }, [onUnsentDecisionsChange, unsentDecisions]);
  const routedSelection = route?.selection;
  const onRouteSelect = route?.onSelect;
  const unchanged = useUnchangedScreenshots({
    model: changedModel,
    commands,
    selection: routedSelection,
  });
  // The page shows the items of the first response with each unchanged
  // screenshot that is loaded. The session keeps the first response.
  const model = useMemo(
    () => ({ ...changedModel, items: unchanged.items }),
    [changedModel, unchanged.items],
  );
  const routedItem = model.items.find((entry) => entry.key === routedSelection?.itemKey);
  const routedVariant = routedItem?.variants.find(
    (entry) => entry.key === routedSelection?.variantKey,
  );
  const routedFallback = routedItem && pickVariant(routedItem);
  const selection = route
    ? routedItem && routedFallback
      ? { itemKey: routedItem.key, variantKey: routedVariant?.key ?? routedFallback.key }
      : initialSelection(model)
    : localSelection;
  const item = model.items.find((entry) => entry.key === selection.itemKey) ?? model.items[0];
  const variant =
    item?.variants.find((entry) => entry.key === selection.variantKey) ?? item?.variants[0];
  const retryImages = () => setRetry((value) => value + 1);
  const stage = useStageHost({ model, variant, retry, onRetry: retryImages });
  const ready = !model.archived && !terminalComparison && model.reviewReady && stage.ready;
  const bar = useBarHost({
    session,
    model,
    item,
    variant,
    selection,
    ready,
    // A closed review with no image bytes has no view to change.
    view:
      item && variant && model.evidenceState !== "summary"
        ? { stored: stage.stored, engine: stage.view }
        : null,
  });
  // The result takes the place of the stage when nothing is left to review.
  // It waits for the receipt of the last decision, and a failed save keeps
  // the bar with its recovery buttons.
  const runResult = getRunResult(model);
  const resultReady =
    !!runResult &&
    (model.reviewReady || !!model.archived) &&
    !terminalComparison &&
    session.saveState.status === "idle";
  // A step to a screenshot leaves the result, and an address that names a
  // screenshot opens on it. The result shows again after the run has a
  // change to review again, for example after Undo.
  const [resultLeft, setResultLeft] = useState(() => !!route?.selection);
  if (resultLeft && !runResult) {
    setResultLeft(false);
  }
  const showResult = resultReady && !resultLeft;
  const leaveResult = () => {
    if (showResult) setResultLeft(true);
  };
  const nextRun = useNextRun(model.run.id, showResult);
  const message = getStatusMessage(bar);
  const recovers = !!message?.actions.length;
  // A failed save takes the bar over: no decision can save until one of its
  // recovery buttons runs. A conflict keeps the controls.
  const takeover = recovers && message.tone === "danger";
  // The open list of a narrow page covers the bar, so a message that needs an
  // answer closes it. The reviewer can open the list again.
  const [recovered, setRecovered] = useState(recovers);
  if (recovered !== recovers) {
    setRecovered(recovers);
    if (recovers) {
      setNarrowListOpen(false);
    }
  }
  // A control of the bar that had the focus goes with the takeover, and one of
  // the narrow list with the list, and the page takes the focus.
  useLayoutEffect(() => {
    if (!recovers) return;
    const root = workspace.current;
    if (!root) return;
    const { activeElement, body } = root.ownerDocument;
    if (activeElement && activeElement !== body) return;
    root.focus({ preventScroll: true });
  }, [recovers, takeover]);
  // The confirmation of a run approval goes with the decisions.
  const hasDecisions = !showResult && !takeover && !model.archived;
  if (approval && !hasDecisions) {
    setApproval(null);
  }

  if (
    !route &&
    item &&
    variant &&
    (item.key !== selection.itemKey || variant.key !== selection.variantKey)
  ) {
    setLocalSelection({ itemKey: item.key, variantKey: variant.key });
    session.announce(
      `The remembered variant is unavailable. Selected ${variant.label}.`,
      "neutral",
      {
        selection: { itemKey: item.key, variantKey: variant.key },
      },
    );
  }
  const announceFallback = useEffectEvent((itemKey: string, shown: ReviewVariant) => {
    session.announce(`The selected variant is unavailable. Selected ${shown.label}.`, "neutral", {
      selection: { itemKey, variantKey: shown.key },
    });
  });
  useEffect(() => {
    if (!routedSelection || !onRouteSelect || !item || !variant) return;
    if (item.key === routedSelection.itemKey && variant.key === routedSelection.variantKey) return;
    // The address can name an unchanged screenshot of a page that is not loaded yet.
    if (unchanged.locating) return;
    onRouteSelect({ itemKey: item.key, variantKey: variant.key });
    // The address named a variant that the run does not have, for example
    // after a newer model of the run. An address with no variant names none.
    if (!routedSelection.variantKey) return;
    announceFallback(item.key, variant);
  }, [item, variant, routedSelection, onRouteSelect, unchanged.locating]);

  // Up, Down, and the two screenshot buttons: the remembered variant, else
  // the variant of a row click.
  const selectItem = (itemKey: string) => {
    const next = model.items.find((entry) => entry.key === itemKey);
    const recalled = next && memory.recall(next);
    if (!next || !recalled) return;
    const selected = recalled.variant;
    select({ itemKey: next.key, variantKey: selected.key });
    if (recalled.lost) {
      session.announce(
        `The remembered variant is unavailable. Selected ${selected.label}.`,
        "neutral",
        {
          selection: { itemKey: next.key, variantKey: selected.key },
        },
      );
    }
  };
  // A click on a row has no memory (pull request #104): the first variant
  // that needs review.
  // The rows are memoized, so the function keeps its identity.
  const selectRow = useEvent((itemKey: string) => {
    const next = model.items.find((entry) => entry.key === itemKey);
    const selected = next && pickVariant(next);
    if (!next || !selected) return;
    leaveResult();
    select({ itemKey: next.key, variantKey: selected.key });
  });
  // Left, Right, 1 to 6, and the variant control. The memory holds it.
  const selectVariant = (index: number) => {
    if (!item) return;
    const next = item.variants[index];
    if (!next) return;
    leaveResult();
    const selected = { itemKey: item.key, variantKey: next.key };
    memory.remember(selected);
    select(selected);
  };
  const variantIndex = item && variant ? item.variants.indexOf(variant) : -1;
  const sessionItems = useMemo(() => model.items.map(getSessionItem), [model.items]);
  const families = useMemo(() => {
    const labels = getFamilyLabels(sessionItems.map((entry) => entry.family));
    return [...labels].map(([family, label]) => ({ family, label }));
  }, [sessionItems]);
  const sessionList = useScreenshotList({
    items: sessionItems,
    families,
    // The result has no screenshot on the stage, so the list marks no row.
    selection: showResult ? null : selection,
    selectItem: selectRow,
    unchangedReady: unchanged.complete || unchanged.failed,
  });
  // Up and Down follow the order of the list, also with a filter.
  const stepItem = (step: 1 | -1) => {
    const { order, position } = sessionList;
    const itemKey = order[position < 0 ? 0 : position + step];
    if (itemKey == null) return;
    leaveResult();
    // A step into a closed family opens it, so the selected row is on screen.
    const family = sessionList.families?.find((group) =>
      group.items.some((entry) => entry.key === itemKey),
    )?.family;
    if (family != null) {
      sessionList.setFamilyOpen(family, true);
    }
    selectItem(itemKey);
  };
  const loadUnchanged = unchanged.loadAll;
  // The run model counts the unchanged captures, and a screenshot has several.
  // So the list has no number of the unchanged screenshots before they load.
  const listCounts = unchanged.complete
    ? sessionList.counts
    : { ...sessionList.counts, unchanged: 0 };
  const list: ScreenshotListState = {
    ...sessionList,
    counts: listCounts,
    // A search reads each screenshot, so it needs each page.
    setQuery: (query) => {
      sessionList.setQuery(query);
      if (query.trim()) {
        loadUnchanged();
      }
    },
    step: stepItem,
  };
  useLayoutEffect(() => {
    visibleOrder.current = sessionList.order;
  }, [sessionList.order]);
  // The variant that a decision opens next, as the advance of the session
  // finds it. Its images load when the images on the stage are ready.
  const { itemKey: selectedItem, variantKey: selectedVariant } = selection;
  const nextVariant = useMemo(() => {
    const current = { itemKey: selectedItem, variantKey: selectedVariant };
    const next = nextPending(model.items, current, sessionList.order);
    if (!next) return undefined;
    // The only variant to review is the one on the stage.
    if (next.itemKey === selectedItem && next.variantKey === selectedVariant) return undefined;
    return model.items
      .find((entry) => entry.key === next.itemKey)
      ?.variants.find((entry) => entry.key === next.variantKey);
  }, [model.items, selectedItem, selectedVariant, sessionList.order]);
  usePreload(nextVariant, ready);
  // A link to an unchanged screenshot shows its family, and a link to a
  // screenshot whose comparison runs opens their group, so its row is in view.
  const [linkedKey, setLinkedKey] = useState(route?.selection?.itemKey);
  const linkedItem = linkedKey ? sessionItems.find((entry) => entry.key === linkedKey) : undefined;
  // The reviewer left the link before its screenshot loaded, for example
  // after a failed page: the list keeps the status of the reviewer.
  if (linkedKey && !linkedItem && routedSelection?.itemKey !== linkedKey) {
    setLinkedKey(undefined);
  }
  if (linkedItem) {
    setLinkedKey(undefined);
    if (linkedItem.status === "unchanged") {
      sessionList.setStatus("unchanged");
      sessionList.setFamilyOpen(linkedItem.family, true);
    } else if (sessionList.comparing.includes(linkedItem)) {
      sessionList.setComparingOpen(true);
    }
  }
  // The status of the unchanged screenshots needs each page. Only a new
  // choice of the status, or Try again, loads again after a failure.
  const showsUnchanged = sessionList.filter.status === "unchanged";
  const loadForStatus = useEffectEvent(() => loadUnchanged());
  useEffect(() => {
    if (!showsUnchanged) return;
    loadForStatus();
  }, [showsUnchanged]);
  const itemPosition = sessionList.position;
  const stepVariant = (step: 1 | -1) => selectVariant(variantIndex + step);
  // The first rejected change of the run, which the result can open.
  const rejectedVariant = showResult ? findRejected(model.items) : null;
  const showRejected = () => {
    if (!rejectedVariant) return;
    leaveResult();
    memory.remember(rejectedVariant);
    select(rejectedVariant);
    // The button goes with the result, so the page takes the focus, as
    // after Undo.
    focusWorkspace();
  };
  const closeNarrowList = () => {
    setNarrowListOpen(false);
    focusWorkspace();
  };
  useReviewKeys({
    root: workspace,
    enabled: shortcuts,
    hasVariant: !!item && !!variant,
    undo: () => {
      // Undo opens the screenshot of the change, so the narrow list goes.
      if (narrowListOpen && session.canUndo) {
        closeNarrowList();
      }
      bar.undo();
    },
    toggleList: () => {
      // The key must not change the choice that the browser keeps for a wide
      // page from a narrow one.
      if (!isWidePage()) return;
      setListOpen(!listOpen);
    },
    stepItem,
    stepVariant,
    selectVariant,
    // The result has no stage and no bar, and the open list of a narrow page
    // covers them. Their keys do nothing there: a decision is about the image
    // on screen.
    getAction: (key) => {
      if (showResult) return undefined;
      if (narrowListOpen && !isWidePage()) return undefined;
      return bar.keys[key] ?? stage.keys[key];
    },
  });

  const sessionItem = item ? getSessionItem(item) : null;
  const sessionVariant =
    sessionItem && variantIndex >= 0 ? sessionItem.variants[variantIndex] : null;
  const identity = getRunIdentity(model.run);
  // The list of the unchanged screenshots: with the changes, each screenshot
  // of the run.
  const showAllScreenshots = () => {
    sessionList.setStatus("unchanged");
    if (isWidePage()) {
      setListOpen(true);
    } else {
      setNarrowListOpen(true);
    }
  };
  // A choice in the list of a narrow page closes it, and its row goes with it.
  // The rows are memoized, so the function keeps its identity.
  const selectNarrowRow = useEvent((itemKey: string) => {
    selectRow(itemKey);
    closeNarrowList();
  });
  const decisions = getDecisions(bar, () => setApproval(bar.getRunApprovalCounts()));
  const itemContext =
    sessionItem &&
    getContextPath(sessionItem, sessionList.labels.get(sessionItem.family) ?? sessionItem.family);
  const count = sessionList.order.length;
  const stepper = (
    <div className="flex flex-none items-center">
      <IconButton
        label="Previous screenshot"
        shortcut={["↑"]}
        icon={<ArrowUp />}
        disabled={itemPosition <= 0}
        accessibleWhenDisabled
        onClick={() => stepItem(-1)}
      />
      <Text $ink={60} className="min-w-[5ch] text-center tabular-nums">
        {itemPosition < 0 ? "–" : `${formatCount(itemPosition + 1)}/${formatCount(count)}`}
      </Text>
      <IconButton
        label="Next screenshot"
        shortcut={["↓"]}
        icon={<ArrowDown />}
        disabled={itemPosition === count - 1}
        accessibleWhenDisabled
        onClick={() => stepItem(1)}
      />
    </div>
  );
  // The list also shows beside the result and in the place of the stage, so its
  // failure does too.
  const unchangedFailure = unchanged.failed && (
    <Notice
      tone="danger"
      title="The unchanged screenshots did not load"
      action={<Button onClick={loadUnchanged}>Try again</Button>}
    />
  );
  const runError = model.run.error && (
    <Notice tone="warning" role="alert" title="A part of this run failed">
      {model.run.error}
    </Notice>
  );
  const notices = (
    <>
      {runError}
      {model.archived && (
        <Notice title={getClosedWords(model.run) ?? "This run is read-only"}>
          {model.readOnlyReason ?? "It takes no more decisions. Its history stays here."}
        </Notice>
      )}
      {!model.archived && !model.reviewReady && !terminalComparison && (
        <Notice title="Still comparing">You can decide when each comparison is ready.</Notice>
      )}
      {unchangedFailure}
    </>
  );

  return (
    <HeadingLevel level={1}>
      {/* The page root takes the focus after a decision, so the keys of the
          page work at once. It is not a Tab stop. */}
      <Shell
        className="review-workspace outline-none"
        ref={workspace}
        tabIndex={-1}
        role="group"
        aria-label="Review workspace"
      >
        {!showResult && <SkipLink className={cx(narrowListOpen && "max-lg:hidden")} />}
        <RunHeader
          model={changedModel}
          onShowResult={
            resultReady && !showResult
              ? () => {
                  setResultLeft(false);
                  setNarrowListOpen(false);
                }
              : null
          }
        />
        <ShellMain $size="auto" $p="none" $py="none" $maxWidth="100%">
          <ShellMainBody>
            <ShellFull>
              <div
                className={cx(
                  "flex h-[calc(100dvh-var(--shell-header-height)-1px)] min-h-120 min-w-0",
                  // A short and narrow window has no room for all the rows of
                  // the page, so the page grows and scrolls. The open list has
                  // its own scroll: it renders only the rows in its box.
                  !narrowListOpen && "max-lg:min-h-max",
                )}
              >
                <Heading className="sr-only">{`Review of ${identity.full}`}</Heading>
                <HeadingLevel>
                  <Layer
                    $darken={0.3}
                    render={<nav aria-label="Screenshots" />}
                    className={cx(
                      "flex w-88 flex-none flex-col border-e border-(--ak-edge) max-lg:hidden",
                      !listOpen && "hidden",
                    )}
                  >
                    <ScreenshotList list={list} className="flex-1" />
                  </Layer>
                  {narrowListOpen && (
                    <Layer
                      $darken={0.3}
                      render={<nav aria-label="Screenshots" />}
                      className="flex min-w-0 flex-1 flex-col lg:hidden"
                    >
                      <Frame $p={2} className="flex-none empty:hidden">
                        {unchangedFailure}
                      </Frame>
                      <ScreenshotList
                        list={{ ...list, select: selectNarrowRow }}
                        start={
                          <IconButton
                            label="Hide the list"
                            icon={<PanelLeft />}
                            aria-expanded
                            // The button that opened the list goes, so this
                            // one takes the focus.
                            autoFocus
                            onClick={closeNarrowList}
                          />
                        }
                        className="flex-1"
                      />
                    </Layer>
                  )}
                  {showResult && runResult ? (
                    <div
                      className={cx(
                        "flex min-w-0 flex-1 flex-col lg:overflow-y-auto",
                        narrowListOpen && "max-lg:hidden",
                      )}
                    >
                      <Frame $p={3} className="grid flex-none gap-2 empty:hidden">
                        {runError}
                        {unchangedFailure}
                      </Frame>
                      <Result
                        model={model}
                        result={runResult}
                        next={nextRun}
                        screenshots={
                          unchanged.complete ? listCounts.changes + listCounts.unchanged : undefined
                        }
                        onShowAll={showAllScreenshots}
                        onShowRejected={rejectedVariant ? showRejected : null}
                        pullRequestUrl={getPullRequestUrl(model.run)}
                        onUndo={session.canUndo ? bar.undo : null}
                      />
                    </div>
                  ) : (
                    <div
                      className={cx(
                        "flex min-w-0 flex-1 flex-col",
                        narrowListOpen && "max-lg:hidden",
                      )}
                    >
                      <div className="@container/header flex-none">
                        <Frame
                          $p={2}
                          className={cx(
                            panelHeader,
                            "flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-(--ak-edge)",
                          )}
                        >
                          <div className="max-lg:hidden">
                            <IconButton
                              label={listOpen ? "Hide the list" : "Show the list"}
                              shortcut={["["]}
                              icon={<PanelLeft />}
                              aria-expanded={listOpen}
                              aria-keyshortcuts={shortcuts ? "[" : undefined}
                              onClick={() => setListOpen(!listOpen)}
                            />
                          </div>
                          <div className="lg:hidden">
                            <IconButton
                              label="Show the list"
                              icon={<PanelLeft />}
                              aria-expanded={false}
                              onClick={() => setNarrowListOpen(true)}
                            />
                          </div>
                          {sessionItem && (
                            <div className="min-w-32 flex-1 ps-1">
                              <Heading $level={5} className="truncate">
                                {sessionItem.label}
                              </Heading>
                              <Text $ink={60} render={<p />} className="truncate">
                                {itemContext}
                                {variant && ` · ${getChangeWords(variant)}`}
                              </Text>
                            </div>
                          )}
                          {sessionItem && sessionVariant && (
                            <VariantPicker
                              item={sessionItem}
                              variant={sessionVariant}
                              onSelect={selectVariant}
                              // A narrow header has a row for the picker, so the steps
                              // stay beside the title.
                              className="min-w-0 @max-[52rem]/header:order-1 @max-[52rem]/header:basis-full"
                            />
                          )}
                          <div className="flex items-center">
                            {stepper}
                            {variant && <CaptureDetails model={model} variant={variant} />}
                          </div>
                        </Frame>
                      </div>
                      <Frame $p={3} className="grid flex-none gap-2 empty:hidden">
                        {notices}
                      </Frame>
                      <div className="relative flex min-h-0 flex-1 flex-col max-lg:min-h-64">
                        {item && variant ? (
                          <StageHost
                            stage={stage}
                            model={model}
                            variant={variant}
                            terminal={terminalComparison}
                            busy={busy}
                            onRetryImages={retryImages}
                          />
                        ) : (
                          <EmptyState
                            icon={Images}
                            title={model.reviewReady ? "No screenshots" : "No screenshots yet"}
                            className="my-auto"
                          >
                            {model.reviewReady
                              ? "This run has no screenshot to review."
                              : "They show here when the run is complete."}
                          </EmptyState>
                        )}
                      </div>
                      {/* A narrow page has no room for the list. */}
                      <div className="flex-none border-t border-(--ak-edge) lg:hidden">
                        <Filmstrip list={list} />
                      </div>
                      <Frame
                        $p={2}
                        id={reviewActionsId}
                        tabIndex={-1}
                        role="region"
                        aria-label="Review actions"
                        className="@container/bar flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-t border-(--ak-edge)"
                      >
                        {/* The status line is the first element in each layout, so
                            its live region stays mounted, and its recovery
                            buttons come before the controls in the Tab order. */}
                        <div
                          className={cx(
                            "px-2",
                            recovers
                              ? "basis-full"
                              : // Two lines use the padding of the bar, so the
                                // bar keeps its height. A narrow bar has a row
                                // for the line, also before its first text.
                                "min-w-40 flex-1 @max-[40rem]/bar:min-h-lh @max-[40rem]/bar:basis-full @min-[40rem]/bar:order-1 @min-[40rem]/bar:-my-1",
                          )}
                        >
                          <StatusLine message={message} onActionDone={focusWorkspace} />
                        </div>
                        {!takeover && bar.view && <ViewControls view={bar.view} />}
                        {/* A read-only run takes no decision, so it shows no
                            control for one. */}
                        {hasDecisions && (
                          <div className="order-2 ms-auto">
                            <DecisionControls decisions={decisions} />
                          </div>
                        )}
                      </Frame>
                    </div>
                  )}
                </HeadingLevel>
              </div>
            </ShellFull>
          </ShellMainBody>
        </ShellMain>
        <RunApprovalDialog
          counts={approval}
          onClose={() => setApproval(null)}
          onApprove={() => session.approveRun(selection)}
        />
        <ShortcutsDialog groups={reviewKeyGroups} />
      </Shell>
    </HeadingLevel>
  );
}

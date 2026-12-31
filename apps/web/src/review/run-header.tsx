// The header of the review page: the way back, the name of the run with its
// facts, and how much is left.

import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowUpRight, ChevronDown, Keyboard } from "lucide-react";
import type { ReactNode } from "react";
import { useAppSession } from "../app-session.tsx";
import {
  getExternalLinkProps,
  Hint,
  IconButton,
  MenuItem,
  MenuSeparator,
} from "../components/kit/controls.tsx";
import { formatCount, shortSha } from "../components/kit/format.ts";
import { useShortcuts } from "../components/kit/keys.tsx";
import { CountBadge, ReviewBar } from "../components/kit/run-row.tsx";
import { SessionMenu } from "../components/kit/shell.tsx";
import { overlayText } from "../components/kit/tokens.ts";
import { Button, ButtonLabel, ButtonSlot } from "../components/ui/button.tsx";
import {
  Popover,
  PopoverDisclosure,
  PopoverHeading,
  PopoverProvider,
} from "../components/ui/popover.tsx";
import { ShellEnd, ShellHeader, ShellStart } from "../components/ui/shell.tsx";
import { Text } from "../components/ui/text.tsx";
import type { ReviewModel } from "./model.ts";
import { getClosedWords, getRunProgress, getRunStateWords } from "./run-words.ts";

export interface RunIdentity {
  /** The pull request number, when the run has one. */
  number: number | null;
  /** The pull request title. Null when the run has none. */
  title: string | null;
  /** `#7751`, `main`, or `Merge queue`. */
  short: string;
  /** The words of the hidden heading. */
  full: string;
}

/**
 * The name of a run. The service sends the pull request number and title in
 * the run title: `#7751 · Fix the dialog focus`.
 */
export function getRunIdentity(run: ReviewModel["run"]): RunIdentity {
  const match = /^#(\d+)(?: · (.+))?$/.exec(run.title ?? "");
  const number = match?.[1] ? Number(match[1]) : null;
  // A title without a number is the whole title.
  const title = match ? (match[2] ?? null) : (run.title ?? null);
  const kindWords = { main: "Main run", pull_request: "Pull request", merge_group: "Merge queue" };
  const short = number != null ? `#${number}` : run.kind === "main" ? "main" : kindWords[run.kind];
  const full = title
    ? `${short} ${title}`
    : number != null
      ? `${short} Pull request`
      : kindWords[run.kind];
  return { number, title, short, full };
}

/** The address of the pull request of a run, or null for a run without one. */
export function getPullRequestUrl(run: ReviewModel["run"]) {
  const { number } = getRunIdentity(run);
  if (!run.repository || number == null) return null;
  return `https://github.com/${run.repository}/pull/${number}`;
}

export interface FactProps {
  label: string;
  children: ReactNode;
}

/** One fact of a list that people search by name. */
export function Fact({ label, children }: FactProps) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
      <Text $ink={60} render={<dt />}>
        {label}
      </Text>
      <dd className="min-w-0 wrap-anywhere tabular-nums">{children}</dd>
    </div>
  );
}

function RunName({ model }: { model: ReviewModel }) {
  const { run } = model;
  const identity = getRunIdentity(run);
  const repository = run.repository ? `https://github.com/${run.repository}` : null;
  const pullRequestUrl = getPullRequestUrl(run);
  const loose = run.comparisonSettings?.loose ?? 0;
  const state = getRunStateWords(run);
  return (
    <PopoverProvider placement="bottom-start">
      <PopoverDisclosure aria-label={`Run ${identity.full}`} className="min-w-0">
        <ButtonLabel $truncate>
          {identity.title ?? identity.full}
          {identity.title && identity.number != null && (
            <Text $ink={60} $weight="normal">{` ${identity.short}`}</Text>
          )}
        </ButtonLabel>
        <ButtonSlot $ink={60} $size="sm">
          <ChevronDown />
        </ButtonSlot>
      </PopoverDisclosure>
      <Popover
        portal
        unmountOnHide
        $rounded="xl"
        $p={4}
        className={`${overlayText} grid w-88 max-w-[calc(100vw-2rem)] gap-4`}
      >
        <PopoverHeading className="font-semibold text-pretty">
          {identity.title ?? identity.full}
        </PopoverHeading>
        <dl className="grid gap-2">
          {state && <Fact label="State">{state}</Fact>}
          <Fact label="Commit">
            <Text $font="mono">{shortSha(run.testedSha)}</Text>
          </Fact>
          <Fact label="Attempt">{run.attempt}</Fact>
          <Fact label="Baseline">{formatCount(model.baselineRevision)}</Fact>
          {loose > 0 && <Fact label="Loose settings">{formatCount(loose, "capture")}</Fact>}
        </dl>
        {repository && (
          <div className="flex flex-wrap gap-2">
            {pullRequestUrl && (
              <Button $lightnessPush render={<a {...getExternalLinkProps(pullRequestUrl)} />}>
                <ButtonLabel>Pull request</ButtonLabel>
                <ButtonSlot>
                  <ArrowUpRight />
                </ButtonSlot>
              </Button>
            )}
            <Button
              $lightnessPush
              render={<a {...getExternalLinkProps(`${repository}/commit/${run.testedSha}`)} />}
            >
              <ButtonLabel>Commit</ButtonLabel>
              <ButtonSlot>
                <ArrowUpRight />
              </ButtonSlot>
            </Button>
          </div>
        )}
      </Popover>
    </PopoverProvider>
  );
}

function RunProgress({ model, onShowResult }: RunHeaderProps) {
  const progress = getRunProgress(model);
  const closed = getClosedWords(model.run);
  const words = closed ? `${closed} · ${progress.label}` : progress.label;
  const { shares } = progress;
  const content = (
    <>
      {shares && (
        <span className="flex w-28 flex-none @max-3xl/shell:hidden">
          <ReviewBar shares={shares} />
        </span>
      )}
      <span className="font-medium whitespace-nowrap tabular-nums">{words}</span>
    </>
  );
  if (!onShowResult) {
    return (
      <div role="status" className="flex items-center gap-3 px-2">
        {content}
      </div>
    );
  }
  return (
    <Hint label="Show the result">
      {/* A tooltip is no description, so the name says what the button does. */}
      <Button
        aria-label={`Show the result: ${words}${shares ? ` (${shares.label})` : ""}`}
        onClick={onShowResult}
        className="gap-3"
      >
        {content}
      </Button>
    </Hint>
  );
}

/** The way to the open alerts of the service. */
function AlertsLink() {
  const { facts } = useAppSession();
  if (!facts.alertCount) return null;
  return (
    <Button render={<Link to="/status" />}>
      <ButtonLabel>Status</ButtonLabel>
      <ButtonSlot $kind="box">
        <CountBadge
          count={facts.alertCount}
          danger
          label={formatCount(facts.alertCount, "open alert")}
        />
      </ButtonSlot>
    </Button>
  );
}

export interface RunHeaderProps {
  model: ReviewModel;
  /** Shows the result again. Null while a change is left to review. */
  onShowResult: (() => void) | null;
}

export function RunHeader({ model, onShowResult }: RunHeaderProps) {
  const { setOpen } = useShortcuts();
  const loose = model.run.comparisonSettings?.loose ?? 0;
  return (
    <ShellHeader $p={2}>
      <ShellStart $shrink>
        <div className="flex min-w-0 items-center gap-1">
          <Hint label="Back to the Queue">
            <Button aria-label="Queue" render={<Link to="/" />}>
              <ButtonSlot>
                <ArrowLeft />
              </ButtonSlot>
            </Button>
          </Hint>
          <RunName model={model} />
        </div>
      </ShellStart>
      <ShellEnd>
        <div className="flex items-center gap-1">
          {loose > 0 && (
            <Text $text="warning" className="px-2 whitespace-nowrap @max-3xl/shell:hidden">
              {formatCount(loose, "capture with loose settings", "captures with loose settings")}
            </Text>
          )}
          <RunProgress model={model} onShowResult={onShowResult} />
          <AlertsLink />
          <IconButton
            label="Keyboard shortcuts"
            icon={<Keyboard />}
            onClick={() => setOpen(true)}
            className="@max-3xl/shell:hidden"
          />
          <SessionMenu>
            <MenuItem icon={<Keyboard />} onClick={() => setOpen(true)}>
              Keyboard shortcuts
            </MenuItem>
            <MenuSeparator />
          </SessionMenu>
        </div>
      </ShellEnd>
    </ShellHeader>
  );
}

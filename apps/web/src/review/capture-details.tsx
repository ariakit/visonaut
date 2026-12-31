import * as ak from "@ariakit/react";
import { Info } from "lucide-react";
import { ButtonSlot } from "../components/ui/button.tsx";
import { Link } from "../components/ui/link.tsx";
import {
  Popover,
  PopoverDisclosure,
  PopoverHeading,
  PopoverProvider,
} from "../components/ui/popover.tsx";
import { Text } from "../components/ui/text.tsx";
import { Hint } from "../components/kit/controls.tsx";
import { formatCount, formatRatio } from "../components/kit/format.ts";
import { formatSize } from "../components/kit/stage/geometry.ts";
import { overlayText } from "../components/kit/tokens.ts";
import type { ReviewModel, ReviewVariant } from "./model.ts";
import { Fact } from "./run-header.tsx";

const comparisonWords = { ready: "complete", invalidated: "failed", comparing: "comparing" };

export interface CaptureFactsProps {
  model: ReviewModel;
  variant: ReviewVariant;
}

/** Who decided this variant, or that nobody did. */
export function getDecisionWords(variant: ReviewVariant) {
  if (variant.kind === "unchanged") return "No change";
  if (variant.decisionDeleted) return "The decision is deleted";
  if (!variant.verdict) return "No decision yet";
  const word = variant.verdict === "approved" ? "Approved" : "Rejected";
  if (variant.source === "automatic") return `${word} automatically`;
  if (variant.ownDecision) return `${word} by you`;
  return variant.reviewer ? `${word} by ${variant.reviewer}` : word;
}

/** How much changed, in one line. */
export function getChangeWords(variant: ReviewVariant) {
  const { reference, candidate, ratio, changedPixels } = variant;
  if (!reference && candidate) return "New screenshot, no baseline";
  if (reference && !candidate) return "Removed, no current image";
  if (!reference || !candidate) return "No images";
  if (reference.width !== candidate.width || reference.height !== candidate.height) {
    return `${formatSize(reference)} → ${formatSize(candidate)}`;
  }
  if (changedPixels == null) return formatSize(candidate);
  const pixels = formatCount(changedPixels, "pixel");
  return ratio == null ? pixels : `${formatRatio(ratio)} changed, ${pixels}`;
}

// A digest is only for a comparison with another one, so its start is enough.
function Digest({ value }: { value: string }) {
  return (
    <Text $font="mono" $size="xs" title={value}>
      {/^[0-9a-f]{20,}$/.test(value) ? value.slice(0, 12) : value}
    </Text>
  );
}

/** The facts of the capture that people look up, by name. */
export function CaptureFacts({ model, variant }: CaptureFactsProps) {
  const { reference, candidate, copiedFrom } = variant;
  return (
    <dl className="grid gap-2">
      <Fact label="Change">{getChangeWords(variant)}</Fact>
      <Fact label="Size">
        {candidate || reference ? formatSize((candidate ?? reference)!) : "–"}
      </Fact>
      <Fact label="Decision">
        {getDecisionWords(variant)}
        {copiedFrom && (
          <>
            {", copied from "}
            <Link href={`/runs/${encodeURIComponent(copiedFrom.runId)}`}>
              {copiedFrom.pullRequestNumber ? `#${copiedFrom.pullRequestNumber}` : "an earlier run"}
            </Link>
          </>
        )}
      </Fact>
      {variant.policy && (
        <Fact label="Policy">
          <Digest value={variant.policy} />
        </Fact>
      )}
      {variant.threshold && <Fact label="Threshold">{variant.threshold}</Fact>}
      {variant.candidateProfile && (
        <Fact label="Profile">
          <Digest value={variant.candidateProfile} />
        </Fact>
      )}
      {variant.referenceProfile && variant.referenceProfile !== variant.candidateProfile && (
        <Fact label="Baseline profile">
          <Digest value={variant.referenceProfile} />
        </Fact>
      )}
      {variant.cli && <Fact label="Visonaut CLI">{variant.cli}</Fact>}
      <Fact label="Variant key">
        <Text $font="mono" $size="xs">
          {variant.key}
        </Text>
      </Fact>
      {!!model.historicalComparisons?.length && (
        <Fact label="Comparisons">
          <span className="flex flex-wrap gap-x-3">
            <Link
              href={`/runs/${encodeURIComponent(model.run.id)}`}
              aria-label="Original comparison"
            >
              Original
            </Link>
            {model.historicalComparisons.map((comparison) => (
              <Link
                key={comparison.id}
                href={`/runs/${encodeURIComponent(model.run.id)}?comparison=${encodeURIComponent(comparison.id)}`}
                aria-current={comparison.id === model.comparisonId ? "page" : undefined}
                aria-label={`Historical comparison ${comparison.ordinal}, ${comparisonWords[comparison.state]}`}
              >
                {comparison.ordinal}
              </Link>
            ))}
          </span>
        </Fact>
      )}
    </dl>
  );
}

/** The button that shows the facts of the capture. */
export function CaptureDetails(props: CaptureFactsProps) {
  const popover = ak.usePopoverStore({ placement: "bottom-end" });
  return (
    <PopoverProvider store={popover}>
      {/* The tooltip has a popover context of its own, so the button takes the
          store by name. */}
      <Hint label="Capture details">
        <PopoverDisclosure store={popover} aria-label="Capture details">
          <ButtonSlot>
            <Info />
          </ButtonSlot>
        </PopoverDisclosure>
      </Hint>
      <Popover
        portal
        unmountOnHide
        $rounded="xl"
        $p={4}
        className={`${overlayText} grid w-96 max-w-[calc(100vw-2rem)] gap-4`}
      >
        <PopoverHeading className="font-semibold">Capture details</PopoverHeading>
        <CaptureFacts {...props} />
      </Popover>
    </PopoverProvider>
  );
}

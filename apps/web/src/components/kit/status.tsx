import { cx } from "clava";
import {
  ArrowRight,
  Check,
  CheckCheck,
  Circle,
  CircleArrowRight,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleEllipsis,
  CircleMinus,
  CirclePlus,
  CircleX,
  Ellipsis,
  Equal,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Text } from "../ui/text.tsx";
import { reviewStateWords, type RunReviewState } from "@visonaut/protocol";
import { markStroke } from "./tokens.ts";

/**
 * The one status vocabulary: the eight run states, the eight variant states
 * (four of them are also run states), and the two kinds that a strip shows
 * for a decided variant (`added` and `removed`).
 */
export type StatusName =
  | "needs-review"
  | "rejected"
  | "failed"
  | "rerun-needed"
  | "comparing"
  | "capturing"
  | "passed"
  | "replaced"
  | "approved"
  | "auto-approved"
  | "changed"
  | "unchanged"
  | "added"
  | "removed";

/** The state of a variant in a review session. */
export type ReviewStatus =
  | "problem"
  | "needs-review"
  | "comparing"
  | "rejected"
  | "approved"
  // A change of an old run whose decision the service deleted.
  | "changed"
  | "unchanged";

/** What a variant is, against the baseline. */
export type VariantKind = "added" | "changed" | "removed" | "unchanged" | "pending" | "error";

export type StatusRole = "brand" | "success" | "warning" | "danger" | "neutral";

export interface StatusStyle {
  /** One or two words. This is the only name of the status in the product. */
  label: string;
  role: StatusRole;
  /** The icon with its circle, for a glyph that stands alone. */
  icon: LucideIcon;
  /** The bare shape for a strip of marks: the icon without its circle. */
  glyph: LucideIcon;
  /** The icon turns. Only one status moves, so a long list stays calm. */
  turns?: boolean;
}

export const statusStyles: Record<StatusName, StatusStyle> = {
  "needs-review": {
    label: reviewStateWords["needs-review"],
    role: "brand",
    icon: CircleDot,
    glyph: Circle,
  },
  rejected: { label: reviewStateWords.rejected, role: "danger", icon: CircleX, glyph: X },
  failed: {
    label: reviewStateWords.failed,
    role: "danger",
    icon: TriangleAlert,
    glyph: TriangleAlert,
  },
  "rerun-needed": {
    label: reviewStateWords["needs-recompare"],
    role: "warning",
    icon: RefreshCw,
    glyph: RefreshCw,
  },
  comparing: {
    label: reviewStateWords.comparing,
    role: "neutral",
    icon: LoaderCircle,
    glyph: LoaderCircle,
    turns: true,
  },
  capturing: {
    label: reviewStateWords.incomplete,
    role: "neutral",
    icon: CircleDashed,
    glyph: CircleDashed,
  },
  passed: { label: reviewStateWords.passed, role: "success", icon: CircleCheck, glyph: Check },
  replaced: {
    label: reviewStateWords.superseded,
    role: "neutral",
    icon: CircleArrowRight,
    glyph: ArrowRight,
  },
  approved: { label: "Approved", role: "success", icon: CircleCheck, glyph: Check },
  "auto-approved": { label: "Auto-approved", role: "neutral", icon: CheckCheck, glyph: CheckCheck },
  changed: {
    label: "Decision deleted",
    role: "neutral",
    icon: CircleEllipsis,
    glyph: Ellipsis,
  },
  // `Minus` is a removed screenshot in a strip, so an unchanged one is `Equal`
  // in both forms.
  unchanged: { label: "Unchanged", role: "neutral", icon: Equal, glyph: Equal },
  added: { label: "Added", role: "success", icon: CirclePlus, glyph: Plus },
  removed: { label: "Removed", role: "danger", icon: CircleMinus, glyph: Minus },
};

const runStatusNames: Record<RunReviewState, StatusName> = {
  incomplete: "capturing",
  comparing: "comparing",
  "needs-review": "needs-review",
  rejected: "rejected",
  passed: "passed",
  failed: "failed",
  superseded: "replaced",
  "needs-recompare": "rerun-needed",
};

/** The status name of a run state. */
export function getRunStatusName(state: RunReviewState): StatusName {
  return runStatusNames[state];
}

/** The two fields of a run that give its status. */
export interface RunResultSource {
  state: RunReviewState;
  closedState?: RunReviewState;
}

/**
 * The status of a run with the last result of a closed run. The API has one
 * state for every closed run. With `closedState` (D-UX-04), a run that
 * finished before it closed shows that result: `passed`, `rejected`, or
 * `failed`. Every other closed run is `replaced`.
 */
export function getRunResultName(run: RunResultSource): StatusName {
  if (run.state !== "superseded") return getRunStatusName(run.state);
  const { closedState } = run;
  if (closedState === "passed") return "passed";
  if (closedState === "rejected") return "rejected";
  if (closedState === "failed") return "failed";
  return "replaced";
}

export interface StatusSource {
  status: ReviewStatus;
  /**
   * True when the service approved the variant, not a person on this run: an
   * automatic acceptance, or a copy of an approval from an earlier run.
   */
  automatic?: boolean;
}

/** The status name of a session variant, or of a session item. */
export function getReviewStatusName({ status, automatic }: StatusSource): StatusName {
  if (status === "problem") return "failed";
  if (status === "approved") return automatic ? "auto-approved" : "approved";
  return status;
}

export interface StripSource extends StatusSource {
  kind: VariantKind;
}

/**
 * The status name of a variant for a strip of glyphs. An approved variant
 * shows what the approval accepted: a new screenshot is `added`, and one that
 * is gone is `removed`.
 */
export function getStripStatusName(variant: StripSource): StatusName {
  const name = getReviewStatusName(variant);
  if (variant.status !== "approved") return name;
  if (variant.kind === "added") return "added";
  if (variant.kind === "removed") return "removed";
  return name;
}

/** The text color value of a role: a neutral role has no color. */
function getRoleText(role: StatusRole) {
  return role === "neutral" ? undefined : role;
}

const turning = "animate-spin [animation-duration:2.4s] motion-reduce:animate-none";

export interface StatusGlyphProps {
  status: StatusName;
  /** Replaces the status name as the accessible name. */
  label?: string;
  /** Hides the glyph from assistive technology when text beside it names it. */
  decorative?: boolean;
  /** The icon with its circle, for a glyph that stands alone. */
  circled?: boolean;
  className?: string;
}

/** The status as one bare shape in the color of the state. It is 1em wide. */
export function StatusGlyph({ status, label, decorative, circled, className }: StatusGlyphProps) {
  const { label: name, role, glyph, icon, turns } = statusStyles[status];
  const Icon = circled ? icon : glyph;
  return (
    <Text
      $text={getRoleText(role)}
      $ink={role === "neutral" ? 50 : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : (label ?? name)}
      aria-hidden={decorative || undefined}
      className={cx(
        "size-[1em] flex-none",
        // The open circle is the widest shape of the set.
        !circled && status === "needs-review" && "scale-85",
        turns && turning,
        className,
      )}
      render={<Icon strokeWidth={circled ? 2 : markStroke} />}
    />
  );
}

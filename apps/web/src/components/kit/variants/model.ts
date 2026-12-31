// The words and the key of one variant, for the variant control.

import type { SessionVariant } from "../session.ts";
import { getStripStatusName, statusStyles } from "../status.tsx";

// The app binds the keys `1` to `6`, so only the first six variants print one.
const printedKeys = 6;

/** The number key that selects a variant, or undefined from the seventh on. */
export function getVariantKey(variant: Pick<SessionVariant, "index">): string | undefined {
  return variant.index < printedKeys ? String(variant.index + 1) : undefined;
}

/** The word of the state of a variant, as a strip shows it: `Needs review`. */
export function getStateWord(variant: SessionVariant): string {
  return statusStyles[getStripStatusName(variant)].label;
}

/** `Firefox, Dark. Needs review`: the name of a control of one variant. */
export function getVariantName(variant: SessionVariant): string {
  return `${variant.name.replaceAll(" · ", ", ")}. ${getStateWord(variant)}`;
}

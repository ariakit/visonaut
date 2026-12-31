// The shapes that the list and the variant control read: a screenshot and a
// variant of a review session, with the fields that the page derives from the
// run model (`review/model.ts`). The page builds them. The kit only reads
// them, so the same parts work for each page that has a session.

import type { ReviewItem, ReviewVariant } from "../../review/model.ts";
import type { ReviewStatus } from "./status.tsx";

export type Framework = "react" | "solid";
export type Browser = "chromium" | "firefox" | "webkit";
export type ColorScheme = "light" | "dark";
export type Contrast = "more" | "no-preference";
export type ForcedColors = "active" | "none";

/**
 * The axes of one variant as typed values. The five fixed axes come from the
 * label parts of the run model. The viewport and the style are inside the
 * variant key only.
 */
export interface VariantAxes {
  framework: Framework;
  browser: Browser;
  colorScheme: ColorScheme;
  contrast: Contrast;
  forcedColors: ForcedColors;
  /** `desktop`, `wide`, `narrow`, `mobile`, or `default`. */
  viewport?: string;
  /** `light`, `dark`, or `default`. */
  style?: string;
}

export type VariantAxisName = keyof VariantAxes;

/** A rectangle in the pixel space of the candidate image. */
export interface ChangedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SessionVariant extends ReviewVariant {
  itemKey: string;
  /** The position in the screenshot, from 0. */
  index: number;
  /**
   * The short label includes the browser and the axes that differ inside
   * the screenshot, for example `Chromium · Dark`. `label` is the long text.
   */
  name: string;
  axes: VariantAxes;
  status: ReviewStatus;
  /** True when the service approved the variant, not a person. */
  automatic: boolean;
  /**
   * The changed regions, when the service sends them. Without them, the
   * browser reads the regions from the mask (`regions.ts`).
   */
  regions?: ChangedRegion[];
}

export interface SessionItem extends Omit<ReviewItem, "variants"> {
  /** A readable name, for example `Segmented control`. */
  label: string;
  /** The first segment of the key. */
  family: string;
  /** The segments between the family and the last one. Absent for two segments. */
  group?: string;
  variants: SessionVariant[];
  status: ReviewStatus;
}

/** The order of the axes in a label. */
export const variantAxisOrder: readonly VariantAxisName[] = [
  "framework",
  "browser",
  "viewport",
  "colorScheme",
  "style",
  "contrast",
  "forcedColors",
];

/** `segmented-control` gives `Segmented control`. */
export function formatKeySegment(segment: string): string {
  const words = segment.replaceAll("-", " ").replaceAll("_", " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// An empty word is the normal case: no contrast preference, no forced colors,
// and the default viewport and style.
const axisWords: Partial<Record<VariantAxisName, Record<string, string>>> = {
  framework: { react: "React", solid: "Solid" },
  browser: { chromium: "Chromium", firefox: "Firefox", webkit: "WebKit" },
  colorScheme: { light: "Light", dark: "Dark" },
  contrast: { more: "More contrast", "no-preference": "" },
  forcedColors: { active: "Forced colors", none: "" },
  viewport: { default: "" },
  style: { default: "", light: "Light style", dark: "Dark style" },
};

function formatAxisValue(axis: VariantAxisName, value: string | undefined): string {
  if (value == null) return "";
  // A value of a key can be a property name of every object, such as
  // `constructor`, so only own words count.
  const words = axisWords[axis];
  if (words && Object.hasOwn(words, value)) return words[value] ?? "";
  return formatKeySegment(value);
}

/**
 * The words of a variant for the given axes, without empty words. Without
 * axes, it lists every axis: `React · Chromium · Desktop · Light`.
 */
export function getVariantWords(
  variant: Pick<SessionVariant, "axes">,
  axes: readonly VariantAxisName[] = variantAxisOrder,
): string[] {
  const words: string[] = [];
  for (const axis of variantAxisOrder) {
    if (!axes.includes(axis)) continue;
    // The style repeats the color scheme for almost every screenshot.
    if (
      axis === "style" &&
      axes.includes("colorScheme") &&
      variant.axes.style === variant.axes.colorScheme
    ) {
      continue;
    }
    const word = formatAxisValue(axis, variant.axes[axis]);
    if (word) {
      words.push(word);
    }
  }
  return words;
}

/**
 * True when the baseline and the current image have different dimensions. The
 * service then sends no mask, `ratio` is 1, and `changedPixels` is the number
 * of all pixels, so the line "100% changed" is wrong.
 */
export function isSizeChange({
  reference,
  candidate,
}: Pick<ReviewVariant, "reference" | "candidate">): boolean {
  if (!reference || !candidate) return false;
  return reference.width !== candidate.width || reference.height !== candidate.height;
}

type VariantWithAxes = Pick<SessionVariant, "axes">;

/** A row of the table: what its variants share, such as `Mobile`. */
export interface VariantTableRow<T> {
  /** Empty when the table has one row. */
  label: string;
  /** One cell for each column, with light and then dark. A cell can be empty. */
  cells: T[][];
}

export interface VariantTable<T> {
  /** The browsers. */
  columns: string[];
  rows: VariantTableRow<T>[];
  /**
   * The axis with the light and the dark variant of a cell. It is absent when
   * the variants differ in neither.
   */
  tone?: "colorScheme" | "style";
}

const browserOrder: readonly Browser[] = ["chromium", "firefox", "webkit"];

/**
 * The axis that tells light from dark. A preview can set its own style, and
 * then every variant has one scheme. Another style, such as `compact`, is
 * neither light nor dark.
 */
function getTone(variants: readonly VariantWithAxes[], axes: readonly VariantAxisName[]) {
  if (axes.includes("colorScheme")) return "colorScheme";
  if (!axes.includes("style")) return undefined;
  const isTone = variants.every(({ axes: { style } }) => style === "light" || style === "dark");
  return isTone ? "style" : undefined;
}

/** The axes with more than one value in the screenshot. */
function getDifferentAxes(variants: readonly VariantWithAxes[]) {
  // The style repeats the color scheme for almost every screenshot.
  const repeatsScheme = variants.every(({ axes }) => axes.style === axes.colorScheme);
  return variantAxisOrder.filter((axis) => {
    if (axis === "style" && repeatsScheme) return false;
    return new Set(variants.map(({ axes }) => axes[axis])).size > 1;
  });
}

/**
 * The variants as a table: a column for each browser, a row for the other
 * axes, and light before dark in each cell. The rows keep the order of their
 * first variant. The columns have a fixed order: the first row can lack a
 * browser, and the variants in the order of the table must give the same table
 * again. Null when the axes do not tell the variants apart, for example for
 * names of another form.
 */
export function getVariantTable<T extends VariantWithAxes>(
  variants: readonly T[],
): VariantTable<T> | null {
  const axes = getDifferentAxes(variants);
  const tone = getTone(variants, axes);
  const rowAxes = axes.filter((axis) => axis !== "browser" && axis !== tone);
  const getRow = (variant: T) =>
    rowAxes.length ? getVariantWords(variant, rowAxes).join(", ") || "Default" : "";
  const browsers = browserOrder.filter((browser) =>
    variants.some((variant) => variant.axes.browser === browser),
  );
  const columns = browsers.map((browser) => formatAxisValue("browser", browser));
  const rows = new Map<string, VariantTableRow<T>>();
  for (const variant of variants) {
    const label = getRow(variant);
    const row = rows.get(label) ?? { label, cells: columns.map((): T[] => []) };
    rows.set(label, row);
    const cell = row.cells[browsers.indexOf(variant.axes.browser)];
    if (!cell) return null;
    const value = tone && variant.axes[tone];
    if (cell.some((entry) => !tone || entry.axes[tone] === value)) return null;
    // Light comes first in each cell, so the columns say the same thing.
    if (value === "light") {
      cell.unshift(variant);
    } else {
      cell.push(variant);
    }
  }
  return { columns, rows: [...rows.values()], tone };
}

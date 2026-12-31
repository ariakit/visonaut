// The axes of a variant, and the one order of the variants of a screenshot.

import { getVariantTable } from "../components/kit/session.ts";
import type { VariantAxes } from "../components/kit/session.ts";
import type { ReviewVariant } from "./model.ts";

/**
 * The typed axes of a variant. The five fixed axes come from the label parts.
 * The viewport and the style are only inside the key: the Ariakit consumer
 * builds it as framework, project, viewport, style, color scheme, contrast,
 * and forced colors with hyphens between them. For another key format, the
 * two are absent.
 */
export function getVariantAxes(variant: Pick<ReviewVariant, "key" | "labelParts">): VariantAxes {
  const values: Partial<Record<string, string>> = {};
  for (const part of variant.labelParts ?? []) {
    values[part.kind] = part.value;
  }
  const axes: VariantAxes = {
    framework: values.framework === "solid" ? "solid" : "react",
    browser:
      values.browser === "firefox" || values.browser === "webkit" ? values.browser : "chromium",
    colorScheme: values.colorScheme === "dark" ? "dark" : "light",
    contrast: values.contrast === "more" ? "more" : "no-preference",
    forcedColors: values.forcedColors === "active" ? "active" : "none",
  };
  const start = `${values.framework}-`;
  const end = `-${values.colorScheme}-${values.contrast}-${values.forcedColors}`;
  const { key } = variant;
  if (key.startsWith(start) && key.endsWith(end) && key.length > start.length + end.length) {
    const middle = key.slice(start.length, key.length - end.length).split("-");
    const [, viewport, style] = middle;
    if (middle.length === 3 && viewport && style) {
      axes.viewport = viewport;
      axes.style = style;
    }
  }
  return axes;
}

/**
 * The variants in the order of the page: the rows of the table, and in each row
 * the light and the dark variant of a browser, then the next browser. The
 * service sorts them by name, with dark before light. The keys, the marks, and
 * the next variant after a decision all follow this array, so they agree with
 * the order on screen.
 */
export function orderVariants(variants: ReviewVariant[]): ReviewVariant[] {
  const entries = variants.map((variant) => ({ variant, axes: getVariantAxes(variant) }));
  const table = getVariantTable(entries);
  if (!table) return variants;
  return table.rows.flatMap((row) => row.cells.flat().map(({ variant }) => variant));
}

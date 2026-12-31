interface SelectedSurfaceVariants {
  $selectedOffset?: string | number | boolean;
  $selectedPush?: string | number | boolean;
  $selectedLighten?: string | number | boolean;
}

/** Whether a selected lightness variant paints a surface. */
export function paintsSurface(value?: string | number | boolean) {
  if (value == null) return false;
  if (value === false) return false;
  // Expressions such as `var(--offset)` are not numbers and still paint.
  return Number(value) !== 0;
}

/**
 * Whether the selected offset, push, or lighten paints a surface. Recipes that
 * paint a selected surface another way add `selectedHoverClass` when this is
 * false.
 */
export function hasSelectedSurface(variants: SelectedSurfaceVariants) {
  if (paintsSurface(variants.$selectedOffset)) return true;
  if (paintsSurface(variants.$selectedPush)) return true;
  return paintsSurface(variants.$selectedLighten);
}

import * as ak from "@ariakit/react";
import type { RecipeLike, VariantProps, VariantPropsWithRecipe } from "clava";
import { cv, cx, splitProps } from "clava";
import type * as React from "react";
import {
  control,
  controlBarBase,
  controlContent,
  controlDescription,
  controlDisabledClass,
  controlGroup,
  controlLabel,
  controlSlot,
  fadesDisabledSurface,
  getBarOffset,
} from "./control.ts";
import { focusHighlight } from "./focus.ts";
import type { frame } from "./frame.tsx";
import { hover } from "./hover.ts";
import { INVERT_LIGHTNESS, layer } from "./layer.tsx";
import { hasSelectedSurface, paintsSurface } from "./selected.ts";
import type { ColorValues, StyleValue } from "./ui.ts";
import {
  appendOptionalChild,
  COLOR_VALUES,
  createOptionalRender,
  getLightnessStyleClass,
  getPaddingValue,
  getScaledStyleClass,
  getScaledStyleValue,
  includes,
  LIGHTNESS_STYLE_MULTIPLIER,
  prependOptionalSeparator,
} from "./ui.ts";

/**
 * Converts a lightness step to CSS, like the value that
 * `getLightnessStyleClass` writes.
 */
function getLightnessStyleValue(value: StyleValue) {
  return getScaledStyleValue(value, { multiplier: LIGHTNESS_STYLE_MULTIPLIER });
}

/**
 * Keeps a selected surface while hovered: the selected offset, or the selected
 * push or lighten alone when the offset is unset.
 */
const selectedHoverClass = "ui-selected:ui-hover:ak-state-(--selected-offset,0)";

/**
 * The disabled and forced colors states of a selected fill. A disabled fill
 * fades into the parent layer, like a disabled control with a colored or an
 * inverted layer, so that it does not look enabled. Forced colors replace a
 * fill with the canvas color, which hides the state, so the system highlight
 * colors paint it. A disabled item keeps the system disabled colors there, so
 * an edge marks its state.
 */
const selectedFillClass = cx(
  // The group skips its forced-colors selection edge when this highlight
  // already marks selection.
  "ui-selected-fill",
  "ui-selected:ui-disabled:ak-layer-fade-80",
  // This class overrides caller styles so forced-colors backplates don't
  // obscure highlighted text. Disabling automatic adjustment requires setting
  // each color below.
  "ui-selected:not-ui-disabled:forced-colors:forced-color-adjust-none",
  "ui-selected:not-ui-disabled:forced-colors:bg-[Highlight]",
  // The hover ink would replace the text color.
  "ui-selected:not-ui-disabled:forced-colors:text-[HighlightText]!",
  // Override descendants' own colors and fills, except the bar's system fill.
  "ui-selected:not-ui-disabled:forced-colors:**:text-[HighlightText]",
  "ui-selected:not-ui-disabled:forced-colors:**:not-[.ui-bar]:bg-transparent",
  // Match the focus outline of other controls in forced colors.
  "ui-selected:not-ui-disabled:forced-colors:outline-[Highlight]",
  "ui-selected:ui-disabled:forced-colors:ak-frame-border-[length:max(1px,var(--border-width,1px))]",
);

/**
 * Shared surface effects for pressed, checked, selected, and current items. A
 * selected surface stays the same while hovered. Without one, a selected item
 * shows the hover state like the others, such as a current tab marked only by a
 * bar.
 */
const selected = cv({
  class: "[--selected-offset:initial]",
  variants: {
    /**
     * Sets text strength from `0` to `100` while pressed, checked, selected, or
     * current. The value inherits into slots. `false` clears a component
     * default.
     */
    $selectedInk(value?: (string & {}) | number | false) {
      return getScaledStyleClass({
        value,
        allowZero: true,
        property: "--selected-ink",
        class: "ui-selected:ak-ink-(--selected-ink)",
      });
    },
    /**
     * Sets the maximum lightness shift while pressed, checked, selected, or
     * current. Numbers use the same scale as `$hoverOffset`; `true` means one
     * step. The shift decreases as contrast requirements increase.
     */
    $selectedOffset(value?: string | number | boolean) {
      return getLightnessStyleClass({
        value,
        property: "--selected-offset",
        class: "ui-selected:ak-state-(--selected-offset)",
      });
    },
    /**
     * Sets the minimum lightness shift while pressed, checked, selected, or
     * current. Numbers use the same scale as `$hoverPush`; `true` means one
     * step. The shift increases as contrast requirements increase.
     */
    $selectedPush(value?: string | number | boolean) {
      return getLightnessStyleClass({
        value,
        property: "--selected-push",
        class: "ui-selected:ak-state-push-(--selected-push)",
      });
    },
    /**
     * Lightens the layer while pressed, checked, selected, or current, on light
     * and dark surfaces. Numbers use the same scale as `$hoverLighten`; `true`
     * means one step.
     */
    $selectedLighten(value?: string | number | boolean) {
      return getLightnessStyleClass({
        value,
        property: "--selected-lighten",
        class: "ui-selected:ak-state-lighten-(--selected-lighten)",
      });
    },
    /**
     * Sets the layer color while pressed, checked, selected, or current: a
     * color name, a CSS color, or `true` for the color of the parent layer. The
     * layer paints, also when it is transparent at rest, and the hover state
     * still shows on it. `false` clears a component default, and so does
     * `"transparent"`, because a class can't stop a painted layer from
     * painting.
     */
    $selectedLayer(value?: ColorValues | (string & {}) | boolean) {
      if (!value) return;
      // As a CSS color, transparent would also hide the text.
      if (value === "transparent") return;
      if (value === true) {
        return ["ui-selected:ak-layer-color-(--ak-layer-parent)", selectedFillClass];
      }
      if (includes(COLOR_VALUES, value)) {
        const colorMap = {
          canvas: "ui-selected:ak-layer-canvas",
          brand: "ui-selected:ak-layer-brand",
          secondary: "ui-selected:ak-layer-secondary",
          success: "ui-selected:ak-layer-success",
          warning: "ui-selected:ak-layer-warning",
          danger: "ui-selected:ak-layer-danger",
        } satisfies Record<ColorValues, string>;
        // Like the `$layer` colors, which cap chroma near white and black.
        return [colorMap[value], "ui-selected:ak-layer-max-c-auto", selectedFillClass];
      }
      return {
        class: [
          "ui-selected:ak-layer-color-(--selected-layer)",
          "ui-selected:ak-layer-max-c-auto",
          selectedFillClass,
        ],
        style: { "--selected-layer": value },
      };
    },
    /**
     * Inverts the lightness of the layer while pressed, checked, selected, or
     * current, like `$invert`. A layer with the color of its parent turns dark
     * on a light surface and light on a dark one. With `$selectedLayer`, the
     * color of that variant inverts. The layer paints, also when it is
     * transparent at rest, and the hover state still shows on it.
     */
    $selectedInvert(value?: boolean) {
      if (!value) return;
      return {
        class: [
          // Like `$invert`, which also doubles the hover offset.
          "ui-selected:[--layer-lightness-multiplier:2]",
          "ui-selected:ak-layer-push-(--selected-invert-push)",
          "ui-selected:ak-layer-min-(--selected-invert-min)",
          "ui-selected:ak-layer-max-(--selected-invert-max)",
          "ui-selected:ak-layer-max-c-auto",
          selectedFillClass,
        ],
        style: {
          "--selected-invert-push": getLightnessStyleValue(INVERT_LIGHTNESS.push),
          "--selected-invert-min": getScaledStyleValue(INVERT_LIGHTNESS.min),
          "--selected-invert-max": getScaledStyleValue(INVERT_LIGHTNESS.max),
        },
      };
    },
  },
  refine({ variants, addClass }) {
    if (!hasSelectedSurface(variants)) return;
    addClass(selectedHoverClass);
  },
});

// The group publishes whether it has a surface. With `1`, the thumb lightens
// the surface. With `0`, it moves away from the surface around the group, like
// the fill of a button.
const SEGMENT_LIGHTEN = "calc(2 * var(--segment-surface, 1))";

const SEGMENT_PUSH = "calc(2 * (1 - var(--segment-surface, 1)))";

/** Whether the caller colors the thumb of a segment in another way. */
function hasOwnThumb(variants: VariantProps<typeof frame>) {
  if (variants.$invert) return true;
  if (variants.$lighten) return true;
  return variants.$layer !== true;
}

/** Whether the caller shades the thumb of a segment instead of lifting it. */
function shadesThumb(variants: VariantProps<typeof selected>) {
  if (paintsSurface(variants.$selectedOffset)) return true;
  if (variants.$selectedPush === SEGMENT_PUSH) return false;
  return paintsSurface(variants.$selectedPush);
}

/** The classes of the segmented kind, for extenders that replace `$kind`. */
const segmentClass = cx(
  "ui-segment-base not-ui-selected:ak-layer-color-(--ak-layer-parent)",
  "not-ui-selected:ak-layer-lighten-0 not-ui-selected:ak-layer-offset-0",
  // Keep the selected offset on hover since pressing a settled segment can't
  // change it.
  "ui-settled:ui-hover:ak-state-(--selected-offset,0)",
  // In forced colors, a ring inside the segment would look like the edge that
  // marks the selected one. Widen it by the padding that the group lacks.
  "ui-focus-visible-within:forced-colors:outline-[max(2px,4px-var(--segment-inset,3px))]!",
);

const separatorEdge = cx(
  "ui-control-separator--edge ak-edge-alpha-[calc((24-var(--width)*6)/100)]",
);

interface LightnessShiftVariants {
  $lighten?: string | number | boolean;
  $darken?: string | number | boolean;
  $lightnessPush?: string | number | boolean;
}

/**
 * Whether `$lighten`, `$darken`, or `$lightnessPush` moves the layer. `0` and
 * `false` add no class.
 */
function hasLightnessShift(variants: LightnessShiftVariants) {
  if (variants.$lighten) return true;
  if (variants.$darken) return true;
  return !!variants.$lightnessPush;
}

/**
 * An interactive control with hover, focus, press, selected, and disabled
 * styles. A flat button is transparent at rest, so only its icon and text show,
 * inset by its padding. Set `$lightnessPush` on a button that stands alone at a
 * content edge, such as an action at the end of a card, so its box shows at
 * rest and lines up with the content around it.
 */
export const button = cv({
  extend: [control, hover, focusHighlight, selected],
  class: ["ui-active", "ui-button"],
  variants: {
    /** Whether to scale the element when active (pressed). */
    $active: [
      "ui-active--on",
      // Press and release share an origin. As a class it sorts before the
      // override in `carouselButton`.
      "origin-bottom",
    ],
    /**
     * Animates press scaling. Extenders with their own transition list must
     * replace this variant and include `--active-transition` and
     * `--active-duration`.
     */
    $transition: "ui-active--transition",
    /**
     * Horizontal press depth, overriding `$activeDepth`. Use smaller values for
     * wider elements.
     */
    $activeDepthX: (value: number) => ({
      style: { "--active-depth-x": `${value}` },
    }),
    /**
     * Vertical press depth, overriding `$activeDepth`. Use smaller values for
     * taller elements. Controls with descriptions halve the shared depth by
     * default.
     */
    $activeDepthY: (value: number) => ({
      style: { "--active-depth-y": `${value}` },
    }),
    /**
     * Press depth. Use smaller values for larger elements.
     * @default 5
     */
    $activeDepth: (value: number) => ({
      style: { "--active-depth": `${value}` },
    }),
    /**
     * Sets the button surface. `flat` paints the layer. `segmented` goes inside
     * a group with `$kind="segmented"`, where only the selected button paints.
     */
    $kind: {
      segmented: segmentClass,
      flat: "",
    },
    /**
     * Lifts the selected surface with a thin edge and a small shadow, which
     * show only in a group with a surface. It's on by default for a segment,
     * except with `$selectedOffset`, or your own `$selectedPush`, which shade
     * the thumb instead of lifting it.
     */
    $selectedShadow: "ui-segment--selected-shadow",
  },
  defaultVariants: {
    // Computed defaults run after static ones, so these replace the defaults of
    // extenders, such as a tab. Caller values still win.
    $layer(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return true;
    },
    $lightnessOffset(defaultValue, variants) {
      if (variants.$kind === "segmented") return false;
      if (defaultValue != null) return defaultValue;
      // Offsets add to explicit shifts and could darken a lightened button on a
      // light surface.
      if (hasLightnessShift(variants)) return false;
      if (variants.$layer === "transparent") return false;
      return true;
    },
    $edgeWeight(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return defaultValue ?? "adaptive";
    },
    $borderType(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (variants.$border === false) return defaultValue;
      if (variants.$edgeWeight !== "adaptive") return defaultValue;
      // A hidden border would still make the segments taller on dark surfaces.
      return "inset";
    },
    $weight(defaultValue, variants) {
      // Text defaults to auto, so another value is the default of an extender.
      if (defaultValue !== "auto") return defaultValue;
      // Only data-text labels reserve the heavier width. Changing a segment's
      // weight would shift its neighbors.
      if (variants.$kind === "segmented") return "normal";
      return "adaptive";
    },
    $gapY: "unset",
    $balanceRoundEnds(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      // A segment takes its radius from its group, so it can be a pill without
      // its own $rounded="full".
      return defaultValue ?? true;
    },
    $rounded(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return "md";
    },
    // With the padding of the group, a segment is as tall as a button. Keep one
    // step in groups with more padding.
    $p(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (defaultValue == null) return defaultValue;
      if (defaultValue === "none") return defaultValue;
      if (defaultValue === "unset") return defaultValue;
      return `max(${getPaddingValue(1)}, ${getPaddingValue(defaultValue)} - var(--segment-inset, 0px))`;
    },
    $focusOffset(defaultValue, variants) {
      // Segments keep the ring in the padding of their group, which clips it.
      if (variants.$kind === "segmented") return "unset";
      return defaultValue;
    },
    $transition: true,
    $activeDepth: 5,
    // Idle segments dim their text, which inherits into slots. Hover and the
    // thumb restore full ink.
    $ink(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return defaultValue ?? 70;
    },
    $selectedInk(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return defaultValue ?? 100;
    },
    // Both thumbs are two steps from the surface behind the segments, one step
    // past hover.
    $selectedLighten(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (hasOwnThumb(variants)) return false;
      if (shadesThumb(variants)) return false;
      return SEGMENT_LIGHTEN;
    },
    $selectedPush(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (hasOwnThumb(variants)) return false;
      if (paintsSurface(variants.$selectedOffset)) return false;
      // Another lighten is the caller's own thumb, in any group.
      if (variants.$selectedLighten === SEGMENT_LIGHTEN) return SEGMENT_PUSH;
      if (paintsSurface(variants.$selectedLighten)) return false;
      return SEGMENT_PUSH;
    },
    $selectedShadow(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return defaultValue ?? !shadesThumb(variants);
    },
    $lighten(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return false;
    },
    // The edge shows only in high contrast, unless the caller sets a weight.
    $border(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return defaultValue ?? true;
    },
    $kind: "flat",
    $hoverOffset: true,
    $hoverInk: 100,
    $focus: true,
    $active: true,
  },
  refine({ variants, setVariants, addClass }) {
    if (variants.$kind === "segmented") {
      if (variants.$invert) {
        // Only the thumb inverts. Idle segments keep the color of the group, so
        // their text stays readable on it.
        addClass([
          "not-ui-selected:[--layer-lightness-multiplier:1]",
          "not-ui-selected:ak-layer-push-0",
          // The lightness bounds of an inverted surface would move the idle layer
          // away from the group, such as from a black group in high contrast.
          "not-ui-selected:ak-layer-min-0",
          "not-ui-selected:ak-layer-max-100",
        ]);
      }
      if (variants.$edgeWeight === "adaptive") {
        addClass([
          "not-ui-selected:border-transparent",
          "not-ui-selected:ring-0",
          // A transparent border would hide the only selection indicator in
          // forced colors. Override the disabled color too.
          "not-ui-selected:forced-colors:border-[Canvas]!",
          // Extenders can keep a faint edge on disabled items.
          "[--disabled-border:transparent]!",
        ]);
      } else {
        // Segments with visible edges keep them while disabled, so the row of cells
        // stays closed.
        addClass([
          "[--disabled-border:var(--ak-edge)]",
          // With edges on every cell, mark selection with a second pixel. As
          // contrast increases and the fill fades, widen the mark and shift it
          // toward the text color. Forced colors need an inset outline because
          // shadows and fills disappear.
          "inset-ring-[color-mix(in_oklab,currentColor_calc(var(--contrast)*1%),var(--ak-edge))]",
          "ui-selected:inset-ring-[calc(1px+var(--contrast)*0.01px)]",
          "ui-selected:forced-colors:outline-2",
          // The focus ring replaces this mark, so focus stays visible.
          "ui-selected:forced-colors:not-ui-focus-visible-within:-outline-offset-4",
        ]);
      }
    }

    // Mirror the $disabled surface fade when DOM state changes after render.
    if (fadesDisabledSurface(variants)) {
      addClass("ui-disabled:ak-layer-fade-80");
    }
    if (!variants.$disabled) {
      // control.$disabled already supplies these classes when set.
      addClass(controlDisabledClass);
      return;
    }
    // Clearing hover and press also removes inline values and keeps separators
    // visible beside a disabled breadcrumb step.
    setVariants({
      $hoverOffset: false,
      $hoverPush: false,
      $hoverLighten: false,
      $hoverDarken: false,
      $hoverSaturate: false,
      $hoverDesaturate: false,
      $hoverInk: false,
      $active: false,
    });
  },
});

/**
 * A button label that truncates to one line by default.
 *
 * Set `data-text` to the label text to show the label of a selected, checked,
 * or current control in the `adaptive` weight while the control uses a lighter
 * weight, as tabs and segments do. The label keeps the width of that heavier
 * text in advance, so the control keeps its size. Directly in a control, the
 * label centers its text in that width unless `$grow` is set. `$weight`, weight
 * classes, and alignment classes on the label apply in every state. A selected
 * label with `data-text` keeps the `adaptive` weight over `$weight` or a weight
 * class on the control, so a heavier weight goes on the label.
 */
export const buttonLabel = cv({
  extend: [controlLabel],
  class: "ui-button-label",
  variants: {
    /**
     * Fills the free space in its row, so the slots after it sit together at
     * the row end.
     */
    $grow: {
      // Start-align growing labels. Center other row labels in the width
      // reserved for both weights.
      false: "ui-button-label--grow-false",
    },
  },
  defaultVariants: {
    $truncate: true,
  },
});

/** A button description that truncates to one line by default. */
export const buttonDescription = cv({
  extend: [controlDescription],
  defaultVariants: {
    $truncate: true,
  },
});

/** A thin bar inside a button that marks it while checked or current. */
export const buttonBar = cv({
  extend: [controlBarBase],
  class: "ui-control-bar",
  variants: {
    /** Places the bar after or before its control on the group's cross axis. */
    $side: {
      end: "ui-control-bar--side-end",
      start: "ui-control-bar--side-start",
    },
    /**
     * Sets the gap from the control to the bar. `edge` puts the bar on the
     * group's padding edge, and `halfway` centers it between the control and
     * that edge. Numbers scale the spacing token, so `0` puts the bar against
     * the control; other strings are CSS lengths. Defaults to `edge`.
     *
     * A bar outside the control contrasts with the surface around it. A
     * negative number or a length that starts with `-`, such as `-0.5` or
     * `-3px`, puts the bar over the control and makes it contrast with the
     * control instead. Other offsets keep the outside contrast even when they
     * put the bar over the control, which can hide the bar in high contrast
     * mode. This includes named offsets with padding thinner than the bar, and
     * `calc()` or `var()` values that resolve to a negative length. Use a
     * negative number or a length that starts with `-` there.
     */
    $offset: getBarOffset,
  },
  defaultVariants: {
    $side: "end",
    $offset: "edge",
  },
});

/** A button group with shared spacing and optional joined edges. */
export const buttonGroup = controlGroup;

/** A line, slash, or chevron between buttons. */
export const buttonSeparator = cv({
  extend: [layer],
  class: [
    "ui-control-separator",
    // This class clears the `layer` background without losing its edge color.
    "bg-transparent",
  ],
  variants: {
    /** Sets the separator shape: a line, slash, or chevron. */
    $kind: {
      pipe: "rounded-full",
      slash: "ui-control-separator--kind-slash",
      chevron: "ui-control-separator--kind-chevron",
    },
    /**
     * Sets the separator height. `lg` fills the row; `full` also covers group
     * padding. Chevrons use `md` for both.
     */
    $size: {
      xs: ["ui-control-separator--size-xs", separatorEdge],
      sm: ["ui-control-separator--size-sm", separatorEdge],
      md: ["ui-control-separator--size-md", separatorEdge],
      lg: "self-stretch",
      full: "ui-control-separator--size-full",
    },
    /**
     * Hides the separator beside hovered, selected, or keyboard-focused
     * controls, whose surfaces would touch it. `auto` hides it only when the
     * gap of the group leaves too little room, so a separator in a wide gap
     * stays. Separators outside a control group have no known gap, so `auto`
     * hides them too. `true` always hides it, and `false` never does. Chevrons
     * and `full` separators default to `false`.
     */
    $shy: {
      auto: "ui-control-separator--shy ui-control-separator--shy-auto",
      true: "ui-control-separator--shy [--separator-shy-opacity:0]",
    },
    /** Sets the separator's visual stroke width in pixels. */
    $width: {
      1: "[--width:1]",
      2: "[--width:2]",
      3: "[--width:3]",
    },
  },
  defaultVariants: {
    // Pin the edge color to the surrounding surface.
    $lightnessOffset: 0,
    $size: "md",
    $width: 1,
    $kind: "pipe",
    $shy(defaultValue, variants) {
      if (variants.$kind === "chevron") return defaultValue;
      if (variants.$size === "full") return defaultValue;
      return defaultValue ?? "auto";
    },
  },
  refine({ variants, setVariants }) {
    if (variants.$kind !== "chevron") return;
    if (variants.$size !== "lg" && variants.$size !== "full") return;
    setVariants({ $size: "md" });
  },
});

/** A text-aligned slot for a button icon, avatar, badge, or shortcut. */
export const buttonSlot = controlSlot;

/** A flexible wrapper for a button's label and description. */
export const buttonContent = controlContent;

export type ButtonProps<R extends RecipeLike<typeof button, R> = typeof button> = ak.ButtonProps &
  VariantPropsWithRecipe<typeof button, R> & {
    /**
     * The recipe applied in place of `button`. It must supply every `button`
     * variant.
     */
    recipe?: R;
    /**
     * A bar that marks the button while checked or current, as `true`, an
     * element, or `ButtonBar` props. Rendered after the children. Children of a
     * `render` element replace it, so pass them to the button instead.
     */
    bar?: boolean | React.ReactElement | ButtonBarProps;
    /**
     * A separator before the button, as `true`, an element, or
     * `ButtonSeparator` props. It renders as a sibling of the button, hidden
     * from assistive technologies. Pass `!!index` when mapping the buttons of a
     * `ButtonGroup` to separate each button from the one before it.
     */
    separator?: boolean | React.ReactElement | ButtonSeparatorProps;
  };

/**
 * A button with shared control styles.
 * @example
 * <Button>Save changes</Button>
 * @example
 * // A link that stands on its own, outside of a sentence.
 * <Button render={<a href="/signup" />}>Sign up</Button>
 * @example
 * <ButtonGroup aria-label="Edit history">
 *   <Button>Undo</Button>
 *   <Button separator>Redo</Button>
 * </ButtonGroup>
 * @example
 * // An action at the end of a card shows its box at rest, so the box lines up
 * // with the text above it.
 * <Button $lightnessPush>View invoice history</Button>
 */
export function Button<R extends RecipeLike<typeof button, R> = typeof button>({
  recipe,
  $disabled,
  bar,
  separator,
  ...props
}: ButtonProps<R>) {
  const styles = recipe ?? button;
  const [variantProps, rest] = splitProps(props, styles);
  const disabled =
    props.disabled || props["aria-disabled"] === true || props["aria-disabled"] === "true";
  const barElement = createOptionalRender(ButtonBar, bar === true ? {} : bar);
  return prependOptionalSeparator(
    ButtonSeparator,
    separator,
    <ak.Button {...styles.jsx({ ...variantProps, $disabled: $disabled ?? disabled })} {...rest}>
      {appendOptionalChild(props.children, barElement)}
    </ak.Button>,
  );
}

export interface ButtonBarProps extends ak.RoleProps<"span">, VariantProps<typeof buttonBar> {}

/**
 * A thin bar that marks a checked or current button. Pass it, or its props, to
 * the `bar` prop of `Button` so it renders as the last child.
 * @example
 * <ButtonGroup aria-label="Views">
 *   <Button render={<a href="/list" />} aria-current="page" bar>
 *     List
 *   </Button>
 *   <Button render={<a href="/grid" />} bar={<ButtonBar $offset="halfway" />}>
 *     Grid
 *   </Button>
 * </ButtonGroup>
 */
export function ButtonBar(props: ButtonBarProps) {
  const [variantProps, rest] = splitProps(props, buttonBar);
  return <ak.Role.span aria-hidden {...buttonBar.jsx(variantProps)} {...rest} />;
}

export interface ButtonSeparatorProps
  extends ak.RoleProps<"div">, VariantProps<typeof buttonSeparator> {}

/**
 * A visual divider between grouped buttons. Pass it, or its props, to the
 * `separator` prop of `Button` or `RadioCard` so it renders before the control,
 * hidden from assistive technologies.
 * @example
 * <ButtonGroup aria-label="Edit history">
 *   <Button>Undo</Button>
 *   <Button separator={<ButtonSeparator $kind="slash" />}>Redo</Button>
 * </ButtonGroup>
 */
export function ButtonSeparator(props: ButtonSeparatorProps) {
  const [variantProps, rest] = splitProps(props, buttonSeparator);
  return <ak.Role.div {...buttonSeparator.jsx(variantProps)} {...rest} />;
}

export interface ButtonContentProps
  extends ak.RoleProps<"span">, VariantProps<typeof buttonContent> {}

/**
 * Stacks a button label and description.
 * @example
 * <Button>
 *   <ButtonContent>
 *     <ButtonLabel>Download</ButtonLabel>
 *     <ButtonDescription>PDF document</ButtonDescription>
 *   </ButtonContent>
 * </Button>
 */
export function ButtonContent(props: ButtonContentProps) {
  const [variantProps, rest] = splitProps(props, buttonContent);
  return <ak.Role.span {...buttonContent.jsx(variantProps)} {...rest} />;
}

export interface ButtonLabelProps extends ak.RoleProps<"span">, VariantProps<typeof buttonLabel> {
  /**
   * The label text, rendered when `children` is omitted. A current segment
   * shows its label in a heavier weight only when this is set, because the text
   * reserves the heavier width in advance and keeps the segment size. Keep it
   * equal to the visible text of custom `children`.
   */
  text?: string;
}

/**
 * The main text of a button. Truncates to one line by default; set
 * `$truncate={false}` to let it wrap. Set `$stack` to keep the width of a
 * button whose label changes.
 * @example
 * <Button>
 *   <ButtonLabel>Save changes</ButtonLabel>
 * </Button>
 * @example
 * <Button onClick={save}>
 *   <ButtonLabel $stack>
 *     <span data-show={!saved}>Save</span>
 *     <span data-show={saved}>Saved</span>
 *   </ButtonLabel>
 * </Button>
 * @example
 * <ButtonGroup aria-label="Pages" $kind="segmented">
 *   <Button $kind="segmented" render={<a href="/first" aria-current="page" />}>
 *     <ButtonLabel text="First" />
 *   </Button>
 *   <Button $kind="segmented" render={<a href="/second" />}>
 *     <ButtonLabel text="Second" />
 *   </Button>
 * </ButtonGroup>
 */
export function ButtonLabel({ text, children = text, ...props }: ButtonLabelProps) {
  const [variantProps, rest] = splitProps(props, buttonLabel);
  return (
    <ak.Role.span data-text={text} {...buttonLabel.jsx(variantProps)} {...rest}>
      {children}
    </ak.Role.span>
  );
}

export interface ButtonDescriptionProps
  extends ak.RoleProps<"span">, VariantProps<typeof buttonDescription> {}

/**
 * Secondary text below a button label. Truncates to one line by default; set
 * `$truncate={false}` to let it wrap.
 * @example
 * <Button>
 *   <ButtonContent>
 *     <ButtonLabel>Download</ButtonLabel>
 *     <ButtonDescription>PDF document</ButtonDescription>
 *   </ButtonContent>
 * </Button>
 */
export function ButtonDescription(props: ButtonDescriptionProps) {
  const [variantProps, rest] = splitProps(props, buttonDescription);
  return <ak.Role.span {...buttonDescription.jsx(variantProps)} {...rest} />;
}

export interface ButtonSlotProps extends ak.RoleProps<"span">, VariantProps<typeof buttonSlot> {}

/**
 * An icon or other content beside a button label. Pass `aria-hidden` when the
 * entire slot is decorative.
 * @example
 * <Button>
 *   <ButtonSlot aria-hidden>+</ButtonSlot>
 *   <ButtonLabel>Add item</ButtonLabel>
 * </Button>
 */
export function ButtonSlot(props: ButtonSlotProps) {
  const [variantProps, rest] = splitProps(props, buttonSlot);
  return <ak.Role.span {...buttonSlot.jsx(variantProps)} {...rest} />;
}

import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import type { ReactNode } from "react";
import { Children } from "react";
import { controlSlot, getDisabledContentClass } from "./control.ts";
import { isLayerColor } from "./layer.tsx";
import { slotFrame, slotFrameText } from "./slot-frame.tsx";
import { tint } from "./tint.ts";

/**
 * A compact badge with a rounded edge. It keeps its pill shape in any parent
 * frame. With `$forceRounded={false}`, it follows the parent corners, and its
 * radius defaults to `lg`. In a slot, it fills the slot height, so it grows
 * with the control. Use a `box` slot, which is one line tall and takes the
 * width of the badge. The badge leaves flex and grid alignment to its
 * container, so a flex row stretches it to the height of text with more lines
 * beside it. Put it in a `box` slot there too.
 */
export const badge = cv({
  extend: [slotFrame, tint],
  class: [
    // Rules that keep controls at their content width or color the border of a
    // floating slot also match this marker.
    "ui-badge",
    "font-medium",
    // As a class, inline-flex overrides `ui-slot-frame` display so badges align
    // with surrounding text.
    "inline-flex",
  ],
  variants: {
    /**
     * Sets how the badge is painted. `tint` blends the `$layer` color into the
     * parent surface and colors the text. Use `$border` to add an inset ring.
     * `solid` fills the badge with the `$layer` color, which defaults to
     * `brand`. Other variants can override these defaults.
     * @default "tint"
     */
    $kind: { tint: "", solid: "" },
    /**
     * Keeps a short count round. Its round ends add no room, so a single digit
     * stays a circle. Use it for counts, not for words, such as "New". In a
     * slot, the side padding also follows the slot height, so longer text gets
     * less of it. There, a raw `$px` length overrides it, and a named `$px` has
     * no effect.
     */
    $round: "ui-badge--round",
  },
  defaultVariants: {
    $kind: "tint",
    // A badge is usually a pill, and the room follows its radius otherwise.
    $balanceRoundEnds: true,
    $layer(defaultValue, variants) {
      // Replace only frame's transparent default; preserve explicit colors.
      if (defaultValue !== "transparent") return defaultValue;
      return variants.$kind === "solid" ? "brand" : true;
    },
    // Concentric rounding can collapse the pill when the parent's padding is
    // smaller than its radius.
    $forceRounded: true,
    $rounded(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // Where concentric rounding doesn't apply, use a tag shape to avoid a
      // partial pill.
      return variants.$forceRounded ? "full" : "lg";
    },
    // A numeric size scales with the surrounding font, even in a slot, so the
    // capitals can align.
    $size: 0.8125,
    // Give short labels more contrast against the small tinted area.
    $textPush(defaultValue, variants) {
      if (variants.$kind !== "tint") return defaultValue;
      return 40;
    },
    // Half a step fits within leading-tight. In a slot the slot height sets the
    // padding.
    $p: 0.5,
    $border(defaultValue, variants) {
      if (variants.$kind === "solid") return defaultValue;
      // An explicit border type needs its own width. Otherwise, leave the
      // border unset so the slot frame adds one only in forced colors.
      if (variants.$borderType == null) return defaultValue;
      return defaultValue ?? true;
    },
    $borderType(defaultValue, variants) {
      if (variants.$kind === "solid") return defaultValue;
      // Only replace the frame's default for a requested border. An
      // unconditional inset ring would pick up a parent frame's width.
      return defaultValue === "auto" ? "inset" : defaultValue;
    },
    $edgeWeight(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (variants.$kind === "solid") return defaultValue;
      if (variants.$edgeRaw) return defaultValue;
      // When requested, the border follows the tint. On neutral badges it shows
      // only at high contrast.
      if (isLayerColor(variants.$layer)) return "medium";
      return "adaptive";
    },
    $edge(defaultValue, variants) {
      if (!isLayerColor(variants.$layer)) return defaultValue;
      return defaultValue ?? variants.$layer;
    },
    $edgeHue(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (!isLayerColor(variants.$layer)) return defaultValue;
      // Copy the layer hue unless the caller chose a different edge color. The
      // computed $edge may not be resolved yet.
      if (variants.$edge != null && variants.$edge !== variants.$layer) {
        return defaultValue;
      }
      return variants.$hue;
    },
    $lightnessOffset(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (variants.$kind === "solid") return defaultValue;
      // Only neutral badges shift away from their parent surface.
      if (variants.$layer === "transparent") return false;
      if (isLayerColor(variants.$layer)) return false;
      return true;
    },
  },
  refine({ variants, addClass }) {
    // Center the capitals by shifting half the difference in cap heights. The
    // parent's cap height is 1cap divided by the font scale. Flex and grid
    // items ignore vertical-align.
    if (typeof variants.$size === "number") {
      addClass("align-[calc(1cap*(1/var(--font-scale)-1)/2)]");
    }
    addClass(getDisabledContentClass(variants));
    if (variants.$p !== "none") {
      addClass([
        // Pad inside the fill, keeping the extra $px at the sides. The
        // registered --slot-height uses the slot's font, while 1lh and 1cap use
        // the badge's.
        "[.ui-slot-frame-slot>&]:[--py:max(0px,calc((var(--slot-height)-1lh)/2))]",
        "[.ui-slot-frame-slot>&]:[--px:max(0px,calc((var(--slot-height)-1lh)/2+(1lh-1cap)*var(--px-scale)))]",
      ]);
    }
    if (variants.$kind === "solid") return;
    if (!isLayerColor(variants.$layer)) return;
    if (variants.$edgeRaw) return;
    if (variants.$edgeLightnessMin != null) return;
    if (variants.$edgeLightnessMax != null) return;
    // Keep low-contrast hues such as yellow distinct from their tinted surface
    // with a minimum 40-point lightness difference.
    addClass("ak-light:ak-edge-max-l-60 ak-dark:ak-edge-min-l-60");
  },
});

/**
 * Badge text with capital-height alignment. The texts of a `$stack` align by
 * their line height instead, which can differ by less than a pixel.
 */
export const badgeLabel = cv({
  extend: [slotFrameText],
  class: "ui-badge-label",
  variants: {
    /**
     * Truncates the label to one line with an ellipsis. Uses `overflow-x: clip`
     * because Firefox does not trim scroll containers created by `overflow:
     * hidden`.
     */
    $truncate(value?: boolean) {
      if (!value) return;
      // Without a scroll container, the flex item needs an explicit minimum
      // width.
      return "min-w-0 overflow-x-clip text-ellipsis whitespace-nowrap";
    },
  },
});

/**
 * A text-aligned slot for badge icons and other content. In a disabled control,
 * its painted content fades like the badge.
 */
export const badgeSlot = controlSlot;

export interface BadgeProps extends ak.RoleProps<"span">, VariantProps<typeof badge> {}

/** Whether the children are only text and numbers, such as `{count} new`. */
function isPlainText(children: ReactNode) {
  const nodes = Children.toArray(children);
  if (!nodes.length) return false;
  return nodes.every((node) => {
    return typeof node === "string" || typeof node === "number";
  });
}

/**
 * An inline badge for a short label or status. Plain text and numbers go in a
 * `BadgeLabel` automatically. Add `BadgeLabel` yourself when the badge also has
 * an icon. In a slot, the badge fills the slot height. Use a `box` slot, which
 * takes the width of the badge.
 * @example
 * <Badge>New</Badge>
 * @example
 * <Button>
 *   <ButtonLabel>Inbox</ButtonLabel>
 *   <ButtonSlot $kind="box">
 *     <Badge $kind="solid" $round>3</Badge>
 *   </ButtonSlot>
 * </Button>
 * @example
 * // A box slot keeps the badge one line tall beside text with more lines.
 * <SlotFrame $p="none">
 *   <SlotFrameContent>
 *     <SlotFrameText>Maya Chen joined the team</SlotFrameText>
 *     <SlotFrameText $size="sm" $ink={70}>2 hours ago</SlotFrameText>
 *   </SlotFrameContent>
 *   <SlotFrameSlot $kind="box">
 *     <Badge>New</Badge>
 *   </SlotFrameSlot>
 * </SlotFrame>
 */
export function Badge(props: BadgeProps) {
  const [variantProps, rest] = splitProps(props, badge);
  return (
    <ak.Role.span {...badge.jsx(variantProps)} {...rest}>
      {isPlainText(rest.children) ? <BadgeLabel>{rest.children}</BadgeLabel> : rest.children}
    </ak.Role.span>
  );
}

export interface BadgeLabelProps extends ak.RoleProps<"span">, VariantProps<typeof badgeLabel> {}

/**
 * Text inside a badge, aligned to the capital height. `Badge` adds it
 * automatically around plain text.
 * @example
 * <Badge>
 *   <BadgeSlot aria-hidden>★</BadgeSlot>
 *   <BadgeLabel>Featured</BadgeLabel>
 * </Badge>
 */
export function BadgeLabel(props: BadgeLabelProps) {
  const [variantProps, rest] = splitProps(props, badgeLabel);
  return <ak.Role.span {...badgeLabel.jsx(variantProps)} {...rest} />;
}

export interface BadgeSlotProps extends ak.RoleProps<"span">, VariantProps<typeof badgeSlot> {}

/**
 * An icon or other content beside a badge label. Pass `aria-hidden` when the
 * entire slot is decorative.
 * @example
 * <Badge>
 *   <BadgeSlot aria-hidden>★</BadgeSlot>
 *   <BadgeLabel>Featured</BadgeLabel>
 * </Badge>
 */
export function BadgeSlot(props: BadgeSlotProps) {
  const [variantProps, rest] = splitProps(props, badgeSlot);
  return <ak.Role.span {...badgeSlot.jsx(variantProps)} {...rest} />;
}

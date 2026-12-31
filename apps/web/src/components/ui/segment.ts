import type { VariantProps } from "clava";
import { cv, cx } from "clava";
import { frame } from "./frame.tsx";
import { hasLayerBackground } from "./layer.tsx";
import { isAutoGap } from "./ui.ts";

/**
 * The classes of a frame that scrolls sideways as the viewport of a `carousel`
 * root, such as a segmented group or a horizontal navigation. The root paints
 * the surface and the edge of the frame, so the fade of the viewport fades only
 * the items. The frame covers the root, so it takes the padding and the corners
 * of the root. Outside a carousel, the frame scrolls without fades.
 */
export const carouselFrameClass = cx(
  "ui-carousel-frame",
  // Use classes so `tabStrip` can override the inset and scroll padding. Add
  // the fade width to the larger of the button space and `--carousel-clear`
  // to keep focused items visible. Outside carousels only the padding applies.
  "[--carousel-inset:calc(var(--ak-frame-padding)+max(var(--carousel-button-space,0px),var(--carousel-clear,0px))+var(--carousel-fade-size,0px))]",
  "scroll-px-(--carousel-inset)",
  // Read the layer outside the root, so the frame matches the root instead of
  // shading its surface again.
  "[.ui-carousel>&]:ak-outset",
);

type SegmentGroupVariants = VariantProps<typeof frame>;

/** Whether a segmented group paints a surface behind its segments. */
function hasGroupSurface(variants: SegmentGroupVariants) {
  // A tab list uses `$fade` for the ends of its row, not for its layer. Fading
  // alone paints no surface.
  return hasLayerBackground({ ...variants, $fade: undefined });
}

/** Whether a segmented group shows its box, with a surface or an edge. */
function hasGroupBox(variants: SegmentGroupVariants) {
  if (variants.$border) return true;
  return hasGroupSurface(variants);
}

/**
 * Whether the automatic gap of a segmented group would join its segments. It
 * follows the padding, which a group without a box doesn't have.
 */
function hasAutoSegmentGap(variants: SegmentGroupVariants) {
  if (hasGroupBox(variants)) return false;
  if (variants.$p !== "none") return false;
  return variants.$gap == null || isAutoGap(variants.$gap);
}

/**
 * Adds the segmented kind to a group of segments. On a surface, the group looks
 * like one button, with the selected segment lifted inside it. Without one, the
 * segments look like a row of buttons, and the selected one is filled. A group
 * that doesn't fit its container scrolls, so every segment stays reachable. In
 * the style components, it scrolls in a `carousel` row, which fades the
 * segments at each end and shows buttons that scroll it with a fine pointer. A
 * stretched group shares its width and truncates labels instead.
 */
export const segmentGroup = cv({
  extend: [frame],
  variants: {
    /**
     * Holds segmented items on a shaded surface with the height of a button.
     * The items have the corners of a button, which `$rounded` sets. Set
     * `$layer="transparent"` for a row of buttons without the surface, and also
     * `$border` for an edge in place of the surface.
     */
    $kind: {
      segmented: "ui-segment-group",
    },
  },
  defaultVariants: {
    $layer(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return true;
    },
    // Shade the track toward the text color, like the fill of a button.
    // Darkening it would leave a hole on dark surfaces.
    $lightnessOffset(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (defaultValue != null) return defaultValue;
      if (variants.$layer !== true) return defaultValue;
      // Offsets add to explicit shifts.
      if (variants.$lighten) return defaultValue;
      if (variants.$darken) return defaultValue;
      if (variants.$lightnessPush) return defaultValue;
      return true;
    },
    $rounded(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return "md";
    },
    // The segments keep the radius of a button, and the group adds its padding
    // to it.
    $innerRounded(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return true;
    },
    // Room for the focus ring, which the group clips at its padding box.
    $p(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      return hasGroupBox(variants) ? "2px" : "none";
    },
    $edgeWeight(defaultValue, variants) {
      if (variants.$kind !== "segmented") return defaultValue;
      if (variants.$edgeRaw) return defaultValue;
      return defaultValue ?? "light";
    },
  },
  refine({ variants, addClass, setVariants }) {
    if (variants.$kind !== "segmented") return;
    if (hasAutoSegmentGap(variants)) {
      setVariants({ $gap: 1 });
    }
    // A group that doesn't fit scrolls, which clips the shadow of the thumb at
    // the padding box. The focus ring fits inside it.
    addClass(carouselFrameClass);
    // An edge alone gives the thumb no surface to lighten.
    if (hasGroupSurface(variants)) return;
    addClass("ui-segment-group--plain");
  },
});

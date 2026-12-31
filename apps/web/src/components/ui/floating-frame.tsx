import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import { frame } from "./frame.tsx";

/**
 * A frame that floats over the page, with a lightened canvas surface, a border,
 * a shadow, and `2xl` corners. It is the look of a popover on an element that
 * doesn't open or close, such as a floating toolbar, a bar of actions for
 * selected items, or map controls. It doesn't position itself. The `popover`
 * style recipe extends it with the open and close animations.
 */
export const floatingFrame = cv({
  extend: [frame],
  variants: {
    /** Sets the surface shadow. Use `none` to omit it. */
    $shadow: {
      none: "",
      md: "shadow-md",
      xl: "shadow-xl",
    },
  },
  defaultVariants: {
    $layer: "canvas",
    $shadow: "xl",
    $rounded: "2xl",
    // A floating frame sits outside the parent padding, so using it to
    // calculate the radius would misalign corners.
    $forceRounded: true,
    $p: 4,
    $lighten: true,
    $border: true,
  },
});

export interface FloatingFrameProps
  extends ak.RoleProps<"div">, VariantProps<typeof floatingFrame> {}

/**
 * Renders a frame with the look of a popover that stays on the page, such as a
 * floating toolbar, a bar of actions for selected items, or map controls. It
 * doesn't position itself, so give it a position with a class, such as
 * `absolute` or `sticky`.
 * @example
 * <FloatingFrame $p={1} $gap $rounded="full" className="flex">
 *   <Button>Archive</Button>
 *   <Button>Delete</Button>
 * </FloatingFrame>
 */
export function FloatingFrame(props: FloatingFrameProps) {
  const [variantProps, rest] = splitProps(props, floatingFrame);
  return <ak.Role.div {...floatingFrame.jsx(variantProps)} {...rest} />;
}

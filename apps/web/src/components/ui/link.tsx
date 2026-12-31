import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import { focus } from "./focus.ts";
import { text } from "./text.tsx";

/**
 * An underlined text link with adaptive color and keyboard focus. A link with
 * `target="_blank"` shows a trailing arrow.
 */
export const link = cv({
  // A transparent link needs a focus ring; focusHighlight would paint no
  // indicator.
  extend: [text, focus],
  class: [
    "ui-link font-medium underline decoration-1",
    // Use a separate class so forced colors override caller styles without
    // replacing the indicator with Canvas.
    "ui-new-window:forced-colors:after:forced-color-adjust-none",
    "ui-new-window:forced-colors:after:bg-[LinkText]",
  ],
  defaultVariants: {
    $text: "brand",
    $textPush(defaultValue, variants) {
      if (!variants.$text) return defaultValue;
      // Increase lightness on dark layers. A computed default lets callers
      // override the value without a competing CSS rule.
      return defaultValue ?? "calc(var(--link-dark, 0) * 20)";
    },
    $focus: true,
    // The padding already separates the ring from the text.
    $focusOffset: 0,
  },
});

export interface LinkProps extends ak.RoleProps<"a">, VariantProps<typeof link> {}

/**
 * Renders an inline text link as an anchor element. Use the `render` prop to
 * swap in a framework router link.
 * @example
 * <p>
 *   Read the <Link href="/docs">documentation</Link> first.
 * </p>
 */
export function Link(props: LinkProps) {
  const [variantProps, rest] = splitProps(props, link);
  return <ak.Role.a {...link.jsx(variantProps)} {...rest} />;
}

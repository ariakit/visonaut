import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import { edge } from "./edge.ts";
import { getSpacingValue } from "./ui.ts";

/** A section divider with adaptive edge color and prose spacing. */
export const separator = cv({
  extend: [edge],
  class: "ui-separator",
  variants: {
    /** Sets the divider line style. */
    $line: {
      solid: "border-solid",
      dashed: "border-dashed",
      dotted: "border-dotted",
    },
    /**
     * Sets the margin above and below the divider. Numbers scale the spacing
     * token. Defaults to half the surrounding column gap; `0` uses only the
     * column gap.
     */
    $my(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--separator-my": getSpacingValue(value) },
      };
    },
  },
  defaultVariants: {
    // Resolve the edge against the surrounding surface without painting a
    // layer.
    $layer: "transparent",
    $edgeWeight: "medium",
    $line: "dashed",
  },
});

export interface SeparatorProps extends ak.RoleProps<"hr">, VariantProps<typeof separator> {}

/**
 * Renders a rule between sections. Use the `$edge*` variants to set the line
 * color. Layer variants set the surface color used to calculate the edge.
 * @example
 * <Prose>
 *   <p>Project details</p>
 *   <Separator $line="solid" />
 *   <p>Project activity</p>
 * </Prose>
 */
export function Separator(props: SeparatorProps) {
  const [variantProps, rest] = splitProps(props, separator);
  return <ak.Role.hr role="separator" {...separator.jsx(variantProps)} {...rest} />;
}

import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import { text } from "./text.tsx";

/**
 * Heading typography with element-based sizes. It has no margins, so the parent
 * sets the space around it.
 */
export const heading = cv({
  extend: [text],
  class: "ui-heading",
  variants: {
    /**
     * Sets visual size independently of the heading element. Otherwise, h1–h5
     * use their own steps. Use a text-* class for sizes outside this scale.
     */
    $level(value?: "auto" | 1 | 2 | 3 | 4 | 5) {
      if (!value) return;
      if (value === "auto") return;
      // Inline size overrides the element-based rule regardless of stylesheet
      // order.
      return { style: { fontSize: `var(--heading-size-${value})` } };
    },
    /**
     * Disables the inherited variant, which the heading line height outside
     * list items would override. A `leading-*` class still sets the line
     * height.
     */
    $leading: null,
  },
  defaultVariants: {
    // Full strength, also inside a parent with weaker ink.
    $ink: 100,
    // A default, not a rule in the CSS file, so `$weight` and weight classes
    // replace it.
    $weight: "medium",
  },
});

/**
 * Muted text under a heading. It keeps the font size of its parent. As a direct
 * child of `prose`, it sits closer to the heading before it.
 */
export const headingDescription = cv({
  class: "ui-heading-description ak-ink-70",
});

export interface HeadingProps extends ak.HeadingProps, VariantProps<typeof heading> {}

/**
 * Renders an `h1` to `h6` element based on the surrounding `HeadingLevel`. Use
 * `$level` to change the visual size without changing the semantic level. It
 * has no margins, so the parent sets the space around it.
 * @example
 * <HeadingLevel level={1}>
 *   <Heading>Projects</Heading>
 * </HeadingLevel>
 * @example
 * <HeadingLevel level={2}>
 *   <Heading $level={4}>Project details</Heading>
 * </HeadingLevel>
 */
export function Heading(props: HeadingProps) {
  const [variantProps, rest] = splitProps(props, heading);
  return <ak.Heading {...heading.jsx(variantProps)} {...rest} />;
}

export interface HeadingDescriptionProps
  extends ak.RoleProps<"p">, VariantProps<typeof headingDescription> {}

/**
 * Renders muted text under a `Heading`. It keeps the font size of its parent.
 * Put both as direct children of `Prose` for a tight space between them.
 * @example
 * <Prose>
 *   <Heading>Projects</Heading>
 *   <HeadingDescription>Organize your work.</HeadingDescription>
 * </Prose>
 */
export function HeadingDescription(props: HeadingDescriptionProps) {
  const [variantProps, rest] = splitProps(props, headingDescription);
  return <ak.Role.p {...headingDescription.jsx(variantProps)} {...rest} />;
}

export interface HeadingLevelProps extends ak.HeadingLevelProps {}

/**
 * Sets the semantic heading level for descendants without adding an element.
 * @example
 * <HeadingLevel>
 *   <Heading>Projects</Heading>
 *   <HeadingLevel>
 *     <Heading>Active projects</Heading>
 *   </HeadingLevel>
 * </HeadingLevel>
 */
export function HeadingLevel(props: HeadingLevelProps) {
  return <ak.HeadingLevel {...props} />;
}

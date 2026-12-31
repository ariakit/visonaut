import { mergeProps } from "@ariakit/react-utils";
import type { StyleClassValue } from "clava";
import * as React from "react";

const LIGHTNESS_MULTIPLIER = 6;

const DEFAULT_CHROMA_OFFSET = 4;

export const COLOR_VALUES = [
  "canvas",
  "brand",
  "secondary",
  "success",
  "warning",
  "danger",
] as const;

export type ColorValues = (typeof COLOR_VALUES)[number];

export const CHROMA_VALUES = ["muted", "balanced", "vivid", "neon"] as const;

export type ChromaValues = (typeof CHROMA_VALUES)[number];

export const HUE_VALUES = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "magenta",
  "complementary",
  "split1",
  "split2",
  "analogous1",
  "analogous2",
  "triadic1",
  "triadic2",
  "tetradic1",
  "tetradic2",
  "tetradic3",
  "square1",
  "square2",
  "square3",
] as const;

export type HueValues = (typeof HUE_VALUES)[number];

export type StyleValue = string | number;

type OptionalStyleValue = StyleValue | boolean | null | undefined;

/**
 * Converts a spacing prop value to CSS: numbers scale the `--spacing` theme
 * token and strings pass through as raw lengths or expressions.
 */
export function getSpacingValue(value: string | number) {
  return typeof value === "string" ? value : `calc(var(--spacing) * (${value}))`;
}

/**
 * Converts a padding prop value to CSS: numbers scale the `--spacing` theme
 * token and round to a whole pixel, and strings pass through as raw lengths or
 * expressions.
 */
export function getPaddingValue(value: string | number) {
  if (typeof value === "string") return value;
  // One spacing step is 3.5px at 14px text. Chrome paints the half pixel on one
  // side, so a slot that fills the line would sit 1px off center.
  return `round(${getSpacingValue(value)}, 1px)`;
}

/**
 * The values that every `$gap` and `$gapY` variant takes. `auto` and `true` use
 * the gap that the style recipe works out. `false` and `0` remove the gap, and
 * `unset` leaves it to the CSS. Numbers scale the spacing token. Strings are
 * CSS lengths or expressions. A style recipe can add named steps.
 */
export type GapValue = "unset" | "auto" | boolean | (string & {}) | number;

/**
 * Checks whether a gap value asks for the gap that the style recipe works out.
 */
export function isAutoGap(value: unknown): value is "auto" | true {
  return value === "auto" || value === true;
}

/**
 * Converts a gap value to a CSS length. Returns nothing for `auto`, `true`, and
 * `unset`, which the style recipe resolves. `toLength` converts numbers and
 * strings; it defaults to frame padding, which rounds to a whole pixel.
 */
export function getGapLength(
  value?: GapValue,
  toLength: (value: string | number) => string = getPaddingValue,
) {
  if (value == null) return;
  if (value === "unset") return;
  if (isAutoGap(value)) return;
  if (value === false) return "0px";
  if (value === 0) return "0px";
  // Ignore named steps of other style recipes; accept lengths and expressions.
  if (typeof value === "string" && !/[(.\d%]/.test(value)) return;
  return toLength(value);
}

/**
 * Converts a spacing prop value to CSS, like `getSpacingValue`, but numbers
 * scale the resolved step of the nearest spacing context. Use it on a spacing
 * context for a length that its parts share, such as the indentation of the
 * button and the body of a disclosure. On the context itself, `--spacing` stays
 * in em, so a length from `getSpacingValue` would resolve against the text size
 * of each part. Use it only on a spacing context: outside one, the step is 0.
 */
export function getContextSpacingValue(value: string | number) {
  return typeof value === "string" ? value : `calc(var(--spacing-context) * (${value}))`;
}

/**
 * Converts a spacing prop value to CSS, like `getSpacingValue`, but numbers
 * scale the `--spacing-em` step. The value stays in em, so each element that
 * reads it resolves it against its own text size. Use it for a length that a
 * component gives to its controls, such as the gap between the slots of the
 * rows of a navigation. Then a row with smaller text gets a smaller length.
 */
export function getEmSpacingValue(value: string | number) {
  return typeof value === "string" ? value : `calc(var(--spacing-em) * (${value}))`;
}

/**
 * Converts a padding prop value to CSS, like `getPaddingValue`, but numbers
 * scale the `--spacing-em` step. Use it for a padding that a component gives to
 * its controls, such as the padding of the rows of a list.
 */
export function getEmPaddingValue(value: string | number) {
  if (typeof value === "string") return value;
  return `round(${getEmSpacingValue(value)}, 1px)`;
}

interface GetScaledStyleClassParams {
  /** Class name to emit when the value produces a style class. */
  class: string;
  /** CSS custom property that receives the scaled value. */
  property: `--${string}`;
  /** Raw value from the component prop; use `true` to apply the default. */
  value?: OptionalStyleValue;
  /** Fallback value used when `value` is `true`. */
  defaultValue?: StyleValue;
  /** Scale factor for non-percent values before writing the CSS property. */
  multiplier?: StyleValue;
  /**
   * Output unit mode; use `%` when the value should map directly to percent.
   */
  unit?: "%";
  /** Allows zero values to generate a style class instead of being ignored. */
  allowZero?: boolean;
}

interface GetScaledStyleValueOptions extends Pick<
  GetScaledStyleClassParams,
  "multiplier" | "unit"
> {}

export function getScaledStyleValue(value: StyleValue, options: GetScaledStyleValueOptions = {}) {
  const { multiplier, unit } = options;
  if (unit === "%") {
    return `calc((${value}) * 1%)`;
  }
  if (multiplier != null) {
    return `calc((${value}) * ${multiplier} / 100)`;
  }
  return `calc((${value}) / 100)`;
}

export function getScaledStyleClass({
  value,
  class: className,
  property,
  defaultValue,
  multiplier,
  unit,
  allowZero,
}: GetScaledStyleClassParams): StyleClassValue | undefined {
  if (value == null) return;
  if (value === false) return;
  if (value === "") return;
  if (!allowZero && !value) return;
  const styleValue = value === true ? defaultValue : value;
  if (styleValue == null) return;
  return {
    class: className,
    style: {
      [property]: getScaledStyleValue(styleValue, { multiplier, unit }),
    },
  };
}

export const LIGHTNESS_STYLE_MULTIPLIER = `calc(${LIGHTNESS_MULTIPLIER} * var(--layer-lightness-multiplier, 1))`;

export function getLightnessStyleClass(params: GetScaledStyleClassParams) {
  return getScaledStyleClass({
    defaultValue: 1,
    multiplier: LIGHTNESS_STYLE_MULTIPLIER,
    ...params,
  });
}

export function getChromaStyleClass(params: GetScaledStyleClassParams) {
  return getScaledStyleClass({
    defaultValue: DEFAULT_CHROMA_OFFSET,
    ...params,
  });
}

export function includes<T>(array: readonly T[], value: unknown): value is T {
  return array.includes(value as T);
}

/**
 * Returns whether a value safely implements the iterable protocol.
 */
export function isIterable(value: unknown): value is Iterable<unknown> {
  if (value == null) return false;
  // Any other value allows a property lookup, even a string or a number.
  const maybeIterable = value as Partial<Iterable<unknown>>;
  return typeof maybeIterable[Symbol.iterator] === "function";
}

/**
 * Whether an optional render shorthand requests an element. Nullish values and
 * `false` omit it; `0` and an explicit empty string remain content.
 */
export function isRenderable(value: unknown) {
  return value != null && value !== false;
}

/**
 * Whether children have content, such as text, a number, or an element. Unlike
 * `isRenderable`, a blank string and a list of only nullish values or booleans
 * have none. An element always counts, even one that renders nothing.
 */
export function hasContent(children: React.ReactNode) {
  return React.Children.toArray(children).some((child) =>
    typeof child === "string" ? child.trim() !== "" : true,
  );
}

/**
 * Returns the props of a value that `createRender` takes as an element or a
 * props object, such as a `guide` prop. For an element, these are the props of
 * that element, whatever its component.
 * @example
 * const radius = getRenderProps(guide)?.$radius;
 */
export function getRenderProps<P extends object>(value: React.ReactElement<P> | P | undefined) {
  if (React.isValidElement<P>(value)) return value.props;
  return value;
}

/** Like `createRender`, but nullish values and `false` omit the element. */
export function createOptionalRender<P extends object>(
  Component: React.ElementType<P> | React.ExoticComponent<P>,
  props?: P | React.ReactNode,
  defaultProps?: P,
) {
  if (!isRenderable(props)) return null;
  return createRender(Component, props, defaultProps);
}

/**
 * Appends an optional element, such as a bar, after children. The children keep
 * their position when the element toggles, so they keep their state. Without
 * children, only the element is returned, so a void element such as an input
 * can render when the element is omitted.
 * @example
 * <a>{appendOptionalChild(props.children, barElement)}</a>
 */
export function appendOptionalChild(children: React.ReactNode, element: React.ReactNode) {
  if (children == null) return element;
  return React.createElement(React.Fragment, null, children, element);
}

interface SeparatorBaseProps {
  "aria-hidden"?: React.AriaAttributes["aria-hidden"];
}

/**
 * Places an optional separator before an element as its sibling, hidden from
 * assistive technologies. The separator takes the value of a `separator` prop:
 * `true`, an element, or separator props. Both keep their positions in one
 * fragment when the separator toggles, so the element keeps its state and
 * focus.
 * @example
 * return prependOptionalSeparator(TabSeparator, separator, <ak.Tab />);
 */
export function prependOptionalSeparator<P extends SeparatorBaseProps>(
  Separator: React.ComponentType<P>,
  separator: boolean | React.ReactElement | P | undefined,
  element: React.ReactNode,
) {
  const separatorElement: React.ReactElement<SeparatorBaseProps> | null =
    separator === true
      ? React.createElement(Separator)
      : createOptionalRender(Separator, separator);
  // Hide decorative separators from assistive technology unless the element
  // specifies aria-hidden.
  const hiddenElement =
    separatorElement &&
    React.cloneElement(separatorElement, {
      "aria-hidden": separatorElement.props["aria-hidden"] ?? true,
    });
  return React.createElement(React.Fragment, null, hiddenElement, element);
}

/**
 * Creates a React element from a component and a flexible prop value, merging
 * default props and supporting an element, a props object, or plain children.
 * @example
 * const element = createRender(Component, { children: "Hi" });
 * const element = createRender(Component, <Component />);
 * const element = createRender(Component, <Component />, { children: "Hi" });
 */
export function createRender<P extends object>(
  Component: React.ElementType<P> | React.ExoticComponent<P>,
  props?: P | React.ReactNode,
  defaultProps?: P,
) {
  if (props == null || (typeof props === "object" && "then" in props)) {
    return React.createElement(Component, defaultProps);
  }
  // A fragment can't take props, so it becomes the component's children.
  if (React.isValidElement(props) && props.type === React.Fragment) {
    return React.createElement(Component, defaultProps, props);
  }
  if (React.isValidElement(props)) {
    const element = props as React.ReactElement<P>;
    if (defaultProps) {
      const mergedProps = mergeProps(defaultProps, element.props);
      return React.cloneElement(element, mergedProps);
    }
    return element;
  }
  if (typeof props !== "object" || isIterable(props)) {
    return React.createElement(Component, defaultProps, props);
  }
  const mergedProps = defaultProps ? mergeProps(defaultProps, props) : props;
  return React.createElement(Component, mergedProps);
}

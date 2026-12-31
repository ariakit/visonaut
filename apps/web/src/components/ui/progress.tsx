import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import type * as React from "react";
import { frame } from "./frame.tsx";
import { createRender, getSpacingValue } from "./ui.ts";

/** Shared track geometry, color, and value for linear and circular progress. */
const progressBase = cv({
  extend: [frame],
  class: [
    "ui-progress-base",
    // Forced colors remove shadow edges. The outline class sorts after caller
    // styles and leaves the fill unobstructed.
    "forced-colors:outline",
  ],
  variants: {
    /** Sets the track edge type; forced colors use the outer outline. */
    $borderType: {
      // The outer outline supplies the forced-colors edge without shrinking the
      // fill.
      inset: "forced-colors:ak-frame-border-0!",
    },
    /**
     * Sets progress from `0` to `1`. The inherited `--progress-value`
     * registration in progress.css enables fill animation.
     */
    $value(value?: number | string) {
      if (value == null) return;
      return {
        style: { "--progress-value": `${value}` },
      };
    },
    /**
     * Sets the track thickness: the bar height, or the ring width when
     * circular. Numbers scale the spacing token.
     */
    $thickness(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--progress-thickness": getSpacingValue(value) },
      };
    },
  },
  defaultVariants: {
    $lightnessOffset: 2,
    $edgeWeight: "adaptive",
    // An inset ring preserves the track dimensions.
    $borderType: "inset",
    $border: true,
    $rounded: "full",
    $forceRounded: true,
    $p: "none",
    $thickness: 2,
  },
});

/** A linear progress track that fills its available width. */
export const progress = cv({
  extend: [progressBase],
  class: "ui-progress",
});

/** A circular progress track with room for content in its center. */
export const progressCircular = cv({
  extend: [progressBase],
  class: [
    "ui-progress-circular after:ak-layer",
    // A separate class preserves the inner ring edge over caller styles in
    // forced colors.
    "forced-colors:after:outline",
  ],
});

/** Shared color and motion settings for progress fills. */
const progressFillBase = cv({
  extend: [frame],
  class: [
    "ui-progress-fill-base",
    // Keep duration as a class so reduced motion overrides caller timing.
    "motion-reduce:duration-0",
    // These classes override caller styles to preserve the circular gradient in
    // system highlight colors.
    "forced-colors:forced-color-adjust-none forced-colors:[--ak-layer:Highlight]",
  ],
  defaultVariants: {
    $layer: "brand",
    $contrast: 50,
  },
});

/** A linear progress fill with determinate and indeterminate animations. */
export const progressFill = cv({
  extend: [progressFillBase],
  class: "ui-progress-fill",
});

/** A circular progress arc with determinate and indeterminate animations. */
export const progressCircularFill = cv({
  extend: [progressFillBase],
  class: [
    "ui-progress-circular-fill",
    // This class clears the `layer` background so only the arc shows.
    "bg-transparent",
  ],
  defaultVariants: {
    // The arc supplies its own radius; a frame context would round it again.
    $frame: false,
  },
});

export interface ProgressProps
  extends ak.RoleProps<"div">, Omit<VariantProps<typeof progress>, "$value"> {
  /**
   * Progress between `0` and `1`. Omit it when the progress is unknown: the bar
   * then has no `aria-valuenow` and shows a moving segment. With reduced
   * motion, the segment stays in the middle of the track.
   */
  value?: number;
  /** Custom fill element or props to render a `ProgressFill`. */
  fill?: React.ReactElement | ProgressFillProps;
}

/**
 * Renders a progress bar. Omit `value` when the progress is unknown.
 * @example
 * <Progress value={0.5} aria-label="Upload progress" />
 * @example
 * <Progress aria-label="Loading projects" />
 */
export function Progress({ value, fill, children, ...props }: ProgressProps) {
  const [variantProps, rest] = splitProps(props, progress);
  return (
    <ak.Role
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={1}
      data-indeterminate={value == null || undefined}
      {...progress.jsx({ ...variantProps, $value: value ?? 0 })}
      {...rest}
    >
      <ak.Role
        data-indeterminate={value == null || undefined}
        render={createRender(ProgressFill, fill)}
      />
      {children}
    </ak.Role>
  );
}

export interface ProgressFillProps extends ak.RoleProps<"div">, VariantProps<typeof progressFill> {}

/**
 * Renders the filled portion of a progress bar.
 * @example
 * <Progress
 *   value={0.5}
 *   aria-label="Upload progress"
 *   fill={<ProgressFill className="opacity-80" />}
 * />
 */
export function ProgressFill(props: ProgressFillProps) {
  const [variantProps, rest] = splitProps(props, progressFill);
  return <ak.Role {...progressFill.jsx(variantProps)} {...rest} />;
}

export interface ProgressCircularProps
  extends ak.RoleProps<"div">, Omit<VariantProps<typeof progressCircular>, "$value"> {
  /**
   * Progress between `0` and `1`. Omit it when the progress is unknown: the
   * ring then has no `aria-valuenow` and shows a spinning quarter arc. With
   * reduced motion, the arc stays in a fixed position.
   */
  value?: number;
  /** Custom fill element or props to render a `ProgressCircularFill`. */
  fill?: React.ReactElement | ProgressCircularFillProps;
}

/**
 * Renders a progress ring. Omit `value` when the progress is unknown.
 * @example
 * <ProgressCircular
 *   value={0.5}
 *   aria-label="Upload progress"
 *   style={{ width: 32, height: 32 }}
 * />
 * @example
 * <ProgressCircular
 *   aria-label="Loading projects"
 *   style={{ width: 32, height: 32 }}
 * />
 */
export function ProgressCircular({ value, fill, children, ...props }: ProgressCircularProps) {
  const [variantProps, rest] = splitProps(props, progressCircular);
  return (
    <ak.Role
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={1}
      data-indeterminate={value == null || undefined}
      {...progressCircular.jsx({ ...variantProps, $value: value ?? 0 })}
      {...rest}
    >
      <ak.Role
        data-indeterminate={value == null || undefined}
        render={createRender(ProgressCircularFill, fill)}
      />
      {children}
    </ak.Role>
  );
}

export interface ProgressCircularFillProps
  extends ak.RoleProps<"div">, VariantProps<typeof progressCircularFill> {}

/**
 * Renders the filled portion of a progress ring.
 * @example
 * <ProgressCircular
 *   value={0.5}
 *   aria-label="Upload progress"
 *   fill={<ProgressCircularFill className="opacity-80" />}
 *   style={{ width: 32, height: 32 }}
 * />
 */
export function ProgressCircularFill(props: ProgressCircularFillProps) {
  const [variantProps, rest] = splitProps(props, progressCircularFill);
  return <ak.Role {...progressCircularFill.jsx(variantProps)} {...rest} />;
}

import * as ak from "@ariakit/react";
import { useMergeRefs, useSafeLayoutEffect } from "@ariakit/react-utils";
import { getWindow } from "@ariakit/utils";
import type { RecipeLike, VariantProps, VariantPropsWithRecipe } from "clava";
import { cv, cx, splitProps } from "clava";
import * as React from "react";
import { useEffect, useRef, useState } from "react";
import { frame } from "./frame.tsx";

const WEIGHT_STEPS = { light: 1, normal: 2, medium: 4, bold: 6 } as const;

/**
 * The loading area. It owns the animation, so all parts inside it move in step.
 * Parts outside a root never animate.
 */
export const skeleton = cv({
  class: "ui-skeleton",
  variants: {
    /**
     * Sets the animation of the parts. `shimmer` moves a highlight across each
     * part and falls back to `pulse` with reduced motion. `pulse` fades the
     * whole area.
     */
    $animate: {
      shimmer: "ui-skeleton--animate-shimmer motion-reduce:animate-pulse",
      pulse: "animate-pulse",
      false: "",
    },
  },
  defaultVariants: {
    $animate: "shimmer",
  },
});

const shimmerInsetEdge = cx(
  "ui-skeleton-shimmer-inset-edge",
  // This class overrides the `frameBase` ring during shimmer.
  "ui-skeleton-shimmer:ring-0",
);

/** Shared tint, edge, and highlight for every skeleton part. */
const skeletonBase = cv({
  extend: [frame],
  class: "ui-skeleton-base",
  variants: {
    /** Sets the tint strength against the parent surface. */
    $weight: { light: "", normal: "", medium: "", bold: "" },
    /** Sets the edge type; forced colors use an outline instead. */
    $borderType: {
      // The outline supplies the forced-colors edge without a real border that
      // would change the size.
      inset: "forced-colors:ak-frame-border-0!",
    },
  },
  defaultVariants: {
    $weight: "normal",
    $p: "none",
    $border: true,
    // The edge grows with the contrast preference, so parts stay visible when a
    // lighter tint would disappear.
    $edgeWeight: "adaptive",
    $borderType(defaultValue) {
      // The frame resolves an unset border type to `auto`.
      if (defaultValue === undefined) return "inset";
      if (defaultValue === "auto") return "inset";
      return defaultValue;
    },
    $lightnessOffset(defaultValue, variants) {
      if (defaultValue != null) {
        return defaultValue;
      }
      if (variants.$weight == null) {
        return WEIGHT_STEPS.normal;
      }
      return WEIGHT_STEPS[variants.$weight];
    },
  },
});

/** A rectangular placeholder, such as for an image or a card. */
export const skeletonBox = cv({
  extend: [skeletonBase],
  class: [
    "ui-skeleton-box ui-skeleton-shimmer-before",
    // Use an outline class so the forced-colors edge overrides caller styles.
    "forced-colors:outline",
  ],
  variants: {
    $borderType: { inset: shimmerInsetEdge },
  },
  defaultVariants: {
    $rounded: "md",
  },
});

/** A round placeholder, such as for an avatar. */
export const skeletonCircle = cv({
  extend: [skeletonBase],
  class: [
    "ui-skeleton-circle ui-skeleton-shimmer-before",
    // As on the box, keep the outline as a class to override caller styles in
    // forced colors.
    "forced-colors:outline",
  ],
  variants: {
    $borderType: { inset: shimmerInsetEdge },
  },
  defaultVariants: {
    $rounded: "full",
    // Stay round inside padded frames, which would otherwise reduce the radius
    // to follow their corners.
    $forceRounded: true,
  },
});

/**
 * A placeholder for one line of text. It takes the height of one line box and
 * paints a bar about as tall as the letters with ascenders and descenders, so
 * text that replaces it does not move the layout.
 */
export const skeletonLine = cv({
  extend: [skeletonBase],
  class: [
    "ui-skeleton-line",
    // The bar needs its own outline class to override caller styles in forced
    // colors.
    "forced-colors:before:outline",
  ],
  defaultVariants: {
    // About a quarter of the bar height.
    $rounded: "sm",
    // Bars sit away from frame corners, so tight frames needn't reduce their
    // radius.
    $forceRounded: true,
    // The bar draws its own ring.
    $borderType: "unset",
    // Increase tint contrast instead of outlining thin bars in high contrast.
    $border: false,
    $lightnessOffset: false,
    $lightnessPush(defaultValue, variants) {
      if (defaultValue != null) {
        return defaultValue;
      }
      // A caller offset replaces the weight-based push, including `0`, which
      // pins the parent lightness.
      if (variants.$lightnessOffset != null && variants.$lightnessOffset !== false) {
        return defaultValue;
      }
      if (variants.$weight == null) {
        return WEIGHT_STEPS.normal;
      }
      return WEIGHT_STEPS[variants.$weight];
    },
  },
});

/**
 * Paints its only child as the placeholder, so the child keeps its own size and
 * corners. Use it for controls such as buttons, badges, and inputs. The child
 * must generate its own box, because the highlight cannot be clipped to inline
 * text, such as a link or a key. Use a line placeholder for text. Inputs,
 * selects, and textareas show the tint without the shimmer highlight.
 */
export const skeletonFill = cv({
  extend: [skeletonBase],
  class: [
    "ui-skeleton-fill",
    // Keep these rules as classes to sort with child utilities. Use !important
    // to replace the child's own paint.
    "*:bg-(--skeleton-tint)! *:bg-none! *:text-transparent!",
    "*:border-transparent! *:[box-shadow:inset_0_0_0_var(--border-width)_var(--skeleton-edge)]!",
    // A boxless wrapper can't fade. Use a class to match the child's timing to
    // the other parts and keep its order with child utilities.
    "*:[transition:opacity_var(--default-transition-duration)_var(--default-transition-timing-function)]!",
    // Forced colors replace transparent text, so match the background and set a
    // separate outline color. Class variants preserve order with child styles.
    "forced-colors:*:text-[Canvas]! forced-colors:*:outline",
    // This class overrides the child's `ak-outline` color.
    "forced-colors:*:outline-[CanvasText]",
    // A class keeps nested visibility in order with descendants' utilities.
    "*:*:invisible",
  ],
  defaultVariants: {
    $borderType: "unset",
    // A frame wrapper would make the child's corners concentric with it, so the
    // child would change shape while it loads.
    $frame: false,
  },
});

/** Fades in content that replaces a skeleton placeholder. */
export const skeletonReveal = cv({
  class: "motion-safe:animate-ui-skeleton-reveal",
});

interface UsePerceptibleValueOptions<T> {
  /**
   * Milliseconds to wait before a new value appears. A change that reverts
   * within this time never appears.
   * @default 0
   */
  delay?: number;
  /**
   * Milliseconds that each value stays after it appears, so a quick change does
   * not flash on screen.
   * @default 350
   */
  minDuration?: number;
  /**
   * The value returned before the first change appears. Defaults to the initial
   * `value`. For example, pass `false` for a loading flag so that a fast load
   * on mount never shows a loading state.
   */
  initialValue?: T;
}

/**
 * Returns `value` after it stays the same for `delay` milliseconds, and keeps
 * each returned value for at least `minDuration` milliseconds.
 * @example
 * const showSpinner = usePerceptibleValue(loading, {
 *   delay: loading ? 300 : 0,
 *   minDuration: 200,
 *   initialValue: false,
 * });
 */
function usePerceptibleValue<T>(value: T, options: UsePerceptibleValueOptions<T> = {}) {
  const { delay = 0, minDuration = 350 } = options;
  const [perceptibleValue, setPerceptibleValue] = useState<T>(() => {
    if (!Object.hasOwn(options, "initialValue")) {
      return value;
    }
    // The key is present, so an undefined value is the caller's own T.
    return options.initialValue as T;
  });
  const nextThresholdRef = useRef<number | null>(null);

  useEffect(() => {
    // The first value also gets the minimum duration when it already matches
    // the value to show.
    const unchanged = Object.is(value, perceptibleValue);
    if (nextThresholdRef.current == null) {
      nextThresholdRef.current = unchanged ? Date.now() + minDuration : 0;
    }
    // An unchanged value must not start a timer or a new minimum window.
    if (unchanged) return;
    const remaining = Math.max(0, nextThresholdRef.current - Date.now());
    // Delay and minimum duration overlap, so wait only for the later deadline.
    const timer = setTimeout(
      () => {
        nextThresholdRef.current = Date.now() + minDuration;
        setPerceptibleValue(value);
      },
      Math.max(delay, remaining),
    );
    return () => clearTimeout(timer);
  }, [value, perceptibleValue, delay, minDuration]);

  return perceptibleValue;
}

/**
 * The state of a skeleton area:
 * - `pending`: loading, but the placeholders are not shown yet. Parts keep
 *   their space without painting.
 * - `skeleton`: the placeholders are shown.
 * - `content`: the content loaded. Parts render their children, or replace
 *   their placeholders with them row by row.
 */
export type SkeletonState = "pending" | "skeleton" | "content";

// Reveal loaded content one row at a time from the top.
type SkeletonPhase = SkeletonState | "reveal";

interface SkeletonStatus {
  phase: SkeletonPhase;
  // Until measurement, -1 keeps every row on placeholders.
  step: number;
  rows: Map<string, number> | null;
}

interface SkeletonPartContextValue {
  status: SkeletonStatus;
  // Register placeholders by id so parts in portals work outside the root's
  // DOM.
  parts: Map<string, HTMLElement>;
}

const SkeletonContext = React.createContext<SkeletonState | null>(null);

const SkeletonPartContext = React.createContext<SkeletonPartContextValue | null>(null);

// Time between two rows of a reveal, and the longest time from the first row to
// the last. Rows a screen height apart take the longest time.
const REVEAL_STEP = 80;

const REVEAL_SPREAD = 320;

// Matches --animate-ui-skeleton-reveal.
const REVEAL_DURATION = 200;

// The reveal row of parts off the screen.
const OFFSCREEN_ROW = -1;

/**
 * Returns the state of the closest `Skeleton`, or `content` outside of one. Use
 * it for content that is not inside a skeleton part.
 * @example
 * function SaveButton() {
 *   const state = useSkeletonState();
 *   return <Button disabled={state !== "content"}>Save</Button>;
 * }
 */
export function useSkeletonState() {
  return React.useContext(SkeletonContext) ?? "content";
}

function getNextStatus(status: SkeletonStatus, state: SkeletonState): SkeletonStatus {
  const { phase } = status;
  if (state === "content") {
    if (phase === "skeleton") {
      return { phase: "reveal", step: -1, rows: null };
    }
    if (phase === "reveal") {
      return status;
    }
  }
  if (phase === state) {
    return status;
  }
  // Other changes apply at once, including content that loads before the
  // placeholders show.
  return { phase: state, step: -1, rows: null };
}

/**
 * Returns the rect of a skeleton part. A skeleton fill generates no box, so its
 * child stands in for it.
 */
function getPartRect(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  if (rect.width || rect.height) {
    return rect;
  }
  return element.firstElementChild?.getBoundingClientRect() ?? rect;
}

function skeletonPrefersReducedMotion(element: HTMLElement) {
  const win = getWindow(element);
  return win.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Groups visible parts by distance from the topmost one. Offscreen parts get a
 * separate marker so they can skip the fade and switch with the first row.
 */
function getRevealRows(parts: Map<string, HTMLElement>, viewportHeight: number) {
  const rows = new Map<string, number>();
  const tops = new Map<string, number>();
  let first = Number.POSITIVE_INFINITY;
  if (viewportHeight <= 0) {
    return rows;
  }
  for (const [id, element] of parts) {
    const rect = getPartRect(element);
    const hidden = rect.bottom <= 0 || rect.top >= viewportHeight;
    if (hidden) {
      rows.set(id, OFFSCREEN_ROW);
      continue;
    }
    tops.set(id, rect.top);
    first = Math.min(first, rect.top);
  }
  for (const [id, top] of tops) {
    // A part joins the last row that starts before its delay.
    const distance = Math.min((top - first) / viewportHeight, 1);
    rows.set(id, Math.floor((distance * REVEAL_SPREAD) / REVEAL_STEP));
  }
  return rows;
}

export interface SkeletonProps extends ak.RoleProps<"div">, VariantProps<typeof skeleton> {
  /**
   * Whether the content is loading. The placeholders stay for at least 200
   * milliseconds, so fast loads do not flash.
   * @default true
   */
  loading?: boolean;
  /**
   * Milliseconds to wait after loading starts before the placeholders fade in.
   * Loading that ends within this time never shows them. With `0`, the
   * placeholders render with the first render, including the server HTML.
   * @default 0
   */
  delay?: number;
}

/**
 * Renders a loading area for skeleton parts. The parts show placeholders while
 * `loading` is `true`, and their children when it is `false`. When loading
 * ends, the children fade in where the placeholders were, one row at a time
 * from the top. Add `aria-busy` and a status message to the region that loads.
 * The animation also reaches the parts of nested roots, so nested roots should
 * use the same `$animate`.
 * @example
 * <Skeleton loading={!user}>
 *   <SkeletonCircle className="size-10">
 *     <Avatar $size={10}>
 *       <AvatarImage src={user?.avatar} />
 *       <AvatarFallback>{user?.initials}</AvatarFallback>
 *     </Avatar>
 *   </SkeletonCircle>
 *   <SkeletonLine className="w-32">{user?.name}</SkeletonLine>
 * </Skeleton>
 */
export function Skeleton({ loading = true, delay = 0, ref, ...props }: SkeletonProps) {
  const [variantProps, rest] = splitProps(props, skeleton);
  const shown = usePerceptibleValue(loading, {
    delay: loading ? delay : 0,
    // Enforce a minimum only for placeholders. Holding content during a new
    // load could expose blank pending parts.
    minDuration: loading ? 200 : 0,
    // A delay starts from the pending state, so a fast load on mount never
    // shows the placeholders.
    initialValue: delay > 0 ? false : loading,
  });
  const state = shown ? "skeleton" : loading ? "pending" : "content";
  const [status, setStatus] = React.useState<SkeletonStatus>(() => ({
    phase: state,
    step: -1,
    rows: null,
  }));
  const nextStatus = getNextStatus(status, state);
  if (nextStatus !== status) {
    setStatus(nextStatus);
  }

  const [parts] = React.useState(() => new Map<string, HTMLElement>());
  const rootRef = React.useRef<HTMLDivElement>(null);
  const mergedRef = useMergeRefs(ref, rootRef);
  const { phase } = status;
  const shimmer = (variantProps.$animate ?? "shimmer") === "shimmer";
  // Keep unrevealed placeholders shimmering. Stop the pulse because it would
  // fade the newly visible content too.
  const animated = phase === "skeleton" || (phase === "reveal" && shimmer);

  // Measure while all placeholders are still present, before paint.
  useSafeLayoutEffect(() => {
    if (status.phase !== "reveal") return;
    if (status.step !== -1) return;
    const root = rootRef.current;
    if (!root || skeletonPrefersReducedMotion(root)) {
      setStatus({ phase: "content", step: -1, rows: null });
      return;
    }
    const rows = getRevealRows(parts, getWindow(root).innerHeight);
    setStatus((status) => ({ ...status, step: 0, rows }));
  }, [status, parts]);

  // Shows the next row, or ends the reveal after the last row fades in.
  React.useEffect(() => {
    if (status.phase !== "reveal") return;
    if (status.step === -1) return;
    const lastRow = Math.max(0, ...(status.rows?.values() ?? []));
    const done = status.step >= lastRow;
    const timeout = setTimeout(
      () => {
        setStatus((status) => {
          if (done) {
            return { phase: "content", step: -1, rows: null };
          }
          return { ...status, step: status.step + 1 };
        });
      },
      done ? REVEAL_DURATION : REVEAL_STEP,
    );
    return () => clearTimeout(timeout);
  }, [status]);

  const partContext = React.useMemo(() => ({ status, parts }), [status, parts]);

  return (
    <SkeletonContext.Provider value={phase === "reveal" ? "content" : phase}>
      <SkeletonPartContext.Provider value={partContext}>
        <ak.Role.div
          {...skeleton.jsx({
            ...variantProps,
            ...(!animated && { $animate: false }),
          })}
          {...rest}
          ref={mergedRef}
        />
      </SkeletonPartContext.Provider>
    </SkeletonContext.Provider>
  );
}

interface SkeletonPart {
  // Whether the part renders its children instead of the placeholder.
  content: boolean;
  // Whether the children replace the placeholder and fade in.
  reveal: boolean;
  pending: boolean;
  ref: (element: HTMLElement | null) => void;
}

function useSkeletonPart(): SkeletonPart {
  const context = React.useContext(SkeletonPartContext);
  const id = React.useId();
  const parts = context?.parts;
  const ref = React.useCallback(
    (element: HTMLElement | null) => {
      if (!parts) return;
      if (element) {
        parts.set(id, element);
      } else {
        parts.delete(id);
      }
    },
    [parts, id],
  );
  // A part without a root is a static placeholder, such as in a thumbnail.
  if (!context) {
    return { content: false, reveal: false, pending: false, ref };
  }
  const { phase, step, rows } = context.status;
  if (phase === "reveal") {
    const row = rows?.get(id) ?? 0;
    const content = step !== -1 && row <= step;
    const reveal = content && row !== OFFSCREEN_ROW;
    return { content, reveal, pending: false, ref };
  }
  return {
    content: phase === "content",
    reveal: false,
    pending: phase === "pending",
    ref,
  };
}

/**
 * Checks whether the children contain only strings and numbers after React
 * removes empty nodes. These can take a temporary wrapper without losing state.
 */
function isText(children: React.ReactNode) {
  return React.Children.toArray(children).every(
    (child) => typeof child === "string" || typeof child === "number",
  );
}

/**
 * Animates a single element in place and wraps only text when `wrap` is set.
 * Removing a temporary wrapper would remount other children. Memoization keeps
 * each reveal step from rendering every child tree again.
 */
function useRevealContent(reveal: boolean, children: React.ReactNode, wrap = false) {
  return React.useMemo(() => {
    if (!reveal) {
      return children;
    }
    if (children == null) {
      return children;
    }
    if (typeof children === "boolean") {
      return children;
    }
    const { className } = skeletonReveal.jsx();
    if (
      React.isValidElement<{ className?: unknown }>(children) &&
      children.type !== React.Fragment
    ) {
      const childClassName = children.props.className;
      // A class name that is not a string, such as a function, can't take the
      // animation class.
      if (childClassName != null && typeof childClassName !== "string") {
        return children;
      }
      return React.cloneElement(children, {
        className: cx(childClassName, className),
      });
    }
    if (!wrap) {
      return children;
    }
    if (!isText(children)) {
      return children;
    }
    return <span className={className}>{children}</span>;
  }, [reveal, children, wrap]);
}

export interface SkeletonBoxProps extends ak.RoleProps<"div">, VariantProps<typeof skeletonBox> {}

/**
 * Renders a rectangular placeholder, or its children when the content loads.
 * Outside a `Skeleton`, it renders a static placeholder. Give the children the
 * same size, because the part renders only its children after loading.
 * @example
 * <SkeletonBox className="aspect-video w-full">
 *   <img src={post?.image} alt="" className="aspect-video w-full" />
 * </SkeletonBox>
 */
export function SkeletonBox({ children, ref, ...props }: SkeletonBoxProps) {
  const part = useSkeletonPart();
  const [variantProps, rest] = splitProps(props, skeletonBox);
  const mergedRef = useMergeRefs(ref, part.ref);
  const content = useRevealContent(part.reveal, children);
  if (part.content) {
    return <>{content}</>;
  }
  return (
    <ak.Role.div
      aria-hidden
      data-pending={part.pending || undefined}
      {...skeletonBox.jsx(variantProps)}
      {...rest}
      ref={mergedRef}
    />
  );
}

export interface SkeletonCircleProps
  extends ak.RoleProps<"div">, VariantProps<typeof skeletonCircle> {}

/**
 * Renders a round placeholder, or its children when the content loads. Outside
 * a `Skeleton`, it renders a static placeholder.
 * @example
 * <SkeletonCircle className="size-10">
 *   <Avatar $size={10}>
 *     <AvatarImage src={user?.avatar} />
 *     <AvatarFallback>{user?.initials}</AvatarFallback>
 *   </Avatar>
 * </SkeletonCircle>
 */
export function SkeletonCircle({ children, ref, ...props }: SkeletonCircleProps) {
  const part = useSkeletonPart();
  const [variantProps, rest] = splitProps(props, skeletonCircle);
  const mergedRef = useMergeRefs(ref, part.ref);
  const content = useRevealContent(part.reveal, children);
  if (part.content) {
    return <>{content}</>;
  }
  return (
    <ak.Role.div
      aria-hidden
      data-pending={part.pending || undefined}
      {...skeletonCircle.jsx(variantProps)}
      {...rest}
      ref={mergedRef}
    />
  );
}

export type SkeletonLineProps<R extends RecipeLike<typeof skeletonLine, R> = typeof skeletonLine> =
  ak.RoleProps<"span"> &
    VariantPropsWithRecipe<typeof skeletonLine, R> & {
      /**
       * The recipe applied in place of `skeletonLine`, such as one that extends
       * it. It must supply every `skeletonLine` variant.
       */
      recipe?: R;
    };

/**
 * Renders a placeholder for one line of text, or its children when the content
 * loads. It follows the font size and line height, so put it where the text
 * goes. Outside a `Skeleton`, it renders a static placeholder.
 * @example
 * <Heading>
 *   <SkeletonLine className="w-48">{post?.title}</SkeletonLine>
 * </Heading>
 */
export function SkeletonLine<R extends RecipeLike<typeof skeletonLine, R> = typeof skeletonLine>({
  recipe,
  children,
  ref,
  ...props
}: SkeletonLineProps<R>) {
  const styles = recipe ?? skeletonLine;
  const part = useSkeletonPart();
  const [variantProps, rest] = splitProps(props, styles);
  const mergedRef = useMergeRefs(ref, part.ref);
  const content = useRevealContent(part.reveal, children, true);
  if (part.content) {
    return <>{content}</>;
  }
  return (
    <ak.Role.span
      aria-hidden
      data-pending={part.pending || undefined}
      {...styles.jsx(variantProps)}
      {...rest}
      ref={mergedRef}
    />
  );
}

// Emit inert before hydration to prevent focus. React 19 and its types expect a
// boolean, while React 18 needs an empty string.
const inertProps = (Number.parseInt(React.version, 10) >= 19 ? { inert: true } : { inert: "" }) as {
  inert?: boolean;
};

export interface SkeletonFillProps
  extends ak.RoleProps<"span">, VariantProps<typeof skeletonFill> {}

/**
 * Paints its only child as the placeholder, so the child keeps its own size and
 * corners. The child cannot receive focus or input until the content loads. Use
 * it for controls such as buttons, badges, and inputs. The child must generate
 * its own box, so use `SkeletonLine` for inline text, such as a link or a key.
 * Inputs, selects, and textareas show the tint without the shimmer highlight.
 * @example
 * <SkeletonFill>
 *   <Button>Follow</Button>
 * </SkeletonFill>
 */
export function SkeletonFill({ children, ref, ...props }: SkeletonFillProps) {
  const part = useSkeletonPart();
  const [variantProps, rest] = splitProps(props, skeletonFill);
  const mergedRef = useMergeRefs(ref, part.ref);
  const content = useRevealContent(part.reveal, children);
  if (part.content) {
    return <>{content}</>;
  }
  return (
    <ak.Role.span
      {...inertProps}
      aria-hidden
      data-pending={part.pending || undefined}
      {...skeletonFill.jsx(variantProps)}
      {...rest}
      ref={mergedRef}
    >
      {children}
    </ak.Role.span>
  );
}

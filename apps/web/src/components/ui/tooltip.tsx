import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import * as React from "react";
import { popover, popoverPositioner, usePopoverPositionerProps } from "./popover.tsx";
import type { SlotFrameGapStep } from "./slot-frame.tsx";
import { getSlotFrameGapClass, slotFrame, slotFrameSlot, slotFrameText } from "./slot-frame.tsx";
import type { GapValue } from "./ui.ts";
import { createOptionalRender, hasContent } from "./ui.ts";

// All text in an anchor moves at one speed in pixels per second, so shorter
// runs finish first.
const SPEED = 75;

// Speed up longer runs to fit the delay and movement within this many
// milliseconds when possible.
const MAX_TIME = 5000;

// Reserve at least this many milliseconds for movement so a long delay doesn't
// cause a jump.
const MIN_MOVE_TIME = 1000;

/**
 * The speed of the marquee for the texts of one anchor, in pixels per second.
 * It's 75, or faster when the longest text, which moves by `distance` pixels,
 * would take longer than 5 seconds minus `delay`, so that the delay and the
 * move end within 5 seconds. The faster speed still gives the move at least a
 * second, so with a delay longer than 4 seconds, the delay and the move can end
 * later. `delay` is the time before the texts start to move, such as the show
 * delay of a tooltip, in milliseconds.
 */
function getMarqueeSpeed(distance: number, delay = 0) {
  const time = Math.max(MAX_TIME - delay, MIN_MOVE_TIME);
  return Math.max(SPEED, (distance / time) * 1000);
}

/**
 * A compact popover with the optical side padding of a text frame and wrapping
 * text. It inverts the page colors without an edge by default. A layer color
 * such as `brand` keeps its hue and the popover edge. Put icons, badges, and
 * keyboard keys in `TooltipSlot` parts, and the text beside them in a
 * `TooltipText` part.
 */
export const tooltip = cv({
  extend: [popover, slotFrame],
  class: "ui-tooltip",
  variants: {
    /**
     * Sets the gap between the tooltip text and its slots, like the slot frame
     * `$gap`.
     */
    // The popover reaches the frame `$gap` too. Declaring the slot frame steps
    // here keeps the frame from adding a second gap.
    $gap(value?: SlotFrameGapStep | GapValue) {
      return getSlotFrameGapClass(value);
    },
  },
  defaultVariants: {
    $size: "sm",
    $shadow: "md",
    $rounded: "lg",
    $p: 1,
    $invert(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // A color tooltip keeps its hue. Inverting would turn it into a pale
      // tint.
      if (variants.$layer === "canvas") return true;
      if (variants.$layer === true) return true;
      return variants.$layer === "transparent";
    },
    $border(defaultValue, variants) {
      if (!variants.$invert) return defaultValue;
      // Keep a border width that an extending style recipe sets.
      if (defaultValue !== true) return defaultValue;
      // An inverted surface already stands out from the page.
      return false;
    },
  },
  refine({ variants, addClass }) {
    // Forced colors paint the surface in the page color, so a tooltip without
    // an edge needs a system border there.
    if (variants.$border !== false) return;
    addClass("forced-colors:ak-frame-border");
  },
});

/**
 * An icon, badge, keyboard key, or short text beside the tooltip text, aligned
 * like a slot of a control.
 */
export const tooltipSlot = slotFrameSlot;

/**
 * The arrow of a tooltip, through `TooltipArrow`. Ariakit places it with
 * insets, so it keeps no margin.
 */
export const tooltipArrow = cv({
  class: [
    // First and last item selectors skip the floating arrow.
    "ui-slot-frame-floating",
    // A following line-tall slot adds a margin that would displace the arrow.
    // The slot rule comes later, so override it with !important.
    "m-0!",
  ],
});

/**
 * The tooltip text beside its slots. Inline elements, such as `strong`, stay on
 * its lines, and a line-tall slot sits at least as far from it as from the side
 * of the tooltip. Without slots, bare text works too.
 */
export const tooltipText = slotFrameText;

/** What text reports to a `TruncationContext` about how its element cuts it. */
interface TruncationReport {
  /** Whether the element cuts the text off. */
  truncated: boolean;
  /**
   * How far a marquee can move the text toward its start to show its end, in
   * pixels. It's 0 when the text can't move.
   */
  distance: number;
}

interface TruncationContextValue {
  setTruncation: (id: string, report: TruncationReport | null) => void;
  /**
   * Whether the text that can move moves now, such as while the tooltip around
   * it would show.
   */
  moving: boolean;
  /** How fast the text moves, in pixels per second. */
  speed: number;
}

/**
 * Lets text report how its element cuts it off, so an element around it, such
 * as the anchor of a tooltip, can react to it and move it.
 */
const TruncationContext = React.createContext<TruncationContextValue | null>(null);

function isSameReport(a: TruncationReport, b: TruncationReport) {
  return a.truncated === b.truncated && a.distance === b.distance;
}

/**
 * Tracks the text that reports through a `TruncationContext` provider with the
 * returned `setTruncation`. `truncated` is `undefined` while no text reports,
 * and otherwise tells whether any of the text is cut off. `moves` tells whether
 * all the text that is cut off can move to show its end, and `distance` is the
 * longest distance that a text can move, in pixels.
 */
function useTruncationRegistry() {
  const [entries, setEntries] = React.useState<ReadonlyMap<string, TruncationReport>>(
    () => new Map(),
  );

  const setTruncation = React.useCallback((id: string, report: TruncationReport | null) => {
    setEntries((current) => {
      const previous = current.get(id);
      if (!report && !previous) return current;
      if (report && previous && isSameReport(report, previous)) {
        return current;
      }
      const next = new Map(current);
      if (report) {
        next.set(id, report);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);

  const values = Array.from(entries.values());
  const truncated = entries.size ? values.some((entry) => entry.truncated) : undefined;
  const moves = !!truncated && values.every((entry) => !entry.truncated || entry.distance > 0);
  const distance = Math.max(0, ...values.map((entry) => entry.distance));

  return { truncated, moves, distance, setTruncation };
}

type TooltipProviderPropKey =
  | "store"
  | "open"
  | "setOpen"
  | "defaultOpen"
  | "placement"
  | "timeout"
  | "showTimeout"
  | "hideTimeout"
  | "skipTimeout";

export interface TooltipProps
  extends
    Omit<TooltipPopoverProps, "children" | "content" | TooltipProviderPropKey>,
    Pick<ak.TooltipProviderProps, TooltipProviderPropKey> {
  /**
   * The anchor: one element that spreads the props it receives and forwards its
   * ref, such as `Button`. For a disabled anchor, use `accessibleWhenDisabled`
   * so it can still receive focus and hover. An element that ignores the props
   * never shows the tooltip, with no warning.
   */
  children: React.ReactElement;
  /**
   * The tooltip text, as a string or inline nodes such as `strong`. It renders
   * in a `TooltipText`. Empty text, such as `null`, `false`, a blank string, or
   * an empty list, turns the tooltip off. The anchor stays mounted when its
   * text becomes empty or stops being empty, so it keeps its state. It also
   * keeps focus if it's focusable without a tooltip, such as a button or a
   * link. A `TruncatedText` in the anchor also turns the tooltip off while its
   * text shows in full. While it is cut off, the tooltip uses the popover
   * surface with an edge, as with `$invert={false}`, unless `$invert` is set. A
   * `TruncatedText` with `marquee` moves its text while the tooltip would show,
   * and the tooltip then shows no popup, unless another `TruncatedText` in the
   * anchor is cut off and can't move.
   */
  text?: React.ReactNode;
  /**
   * A slot before the text, such as an icon, as a `TooltipSlot` element or
   * `TooltipSlot` props. It shows only with `text`.
   */
  startSlot?: React.ReactElement | TooltipSlotProps;
  /**
   * A slot after the text, such as a keyboard shortcut or a badge, as a
   * `TooltipSlot` element or `TooltipSlot` props. It shows only with `text`.
   * For a shortcut, use a `text` slot with a `Kbd`, and give the anchor
   * `aria-keyshortcuts` too.
   */
  endSlot?: React.ReactElement | TooltipSlotProps;
  /**
   * An arrow that points to the anchor, as `true`, an element, or
   * `TooltipArrow` props. Omitted by default.
   */
  arrow?: boolean | React.ReactElement | TooltipArrowProps;
}

/**
 * Shows a tooltip for its child element, which becomes the anchor. Other props
 * go to the `TooltipPopover`, so `className` and variant props style the
 * tooltip, and store props such as `placement` go to the tooltip store. The
 * tooltip is visual only, so the anchor needs its own accessible name, such as
 * `aria-label` on an icon button.
 * @example
 * <Tooltip text="Save changes">
 *   <Button>Save</Button>
 * </Tooltip>
 * @example
 * <Tooltip
 *   text="Bold"
 *   endSlot={
 *     <TooltipSlot $kind="text">
 *       <Kbd>⌘B</Kbd>
 *     </TooltipSlot>
 *   }
 * >
 *   <Button aria-label="Bold" aria-keyshortcuts="Meta+B">…</Button>
 * </Tooltip>
 */
export function Tooltip({
  children,
  text,
  startSlot,
  endSlot,
  arrow,
  store,
  open,
  setOpen,
  defaultOpen,
  placement,
  timeout,
  showTimeout,
  hideTimeout,
  skipTimeout,
  ...props
}: TooltipProps) {
  const truncation = useTruncationRegistry();
  // A TruncatedText in the anchor keeps the tooltip off while none of its text
  // is cut off.
  const hasText = hasContent(text) && truncation.truncated !== false;
  // Pass the store directly. A provider would also capture nested disclosures
  // and make them open the tooltip instead of their own dialog or popover.
  const tooltipStore = ak.useTooltipStore({
    store,
    // Close on text removal so restoring text won't reopen the tooltip. Forcing
    // an externally controlled store closed can loop if its owner keeps it
    // open.
    open: hasText || store ? open : false,
    setOpen,
    defaultOpen,
    placement,
    timeout,
    showTimeout,
    hideTimeout,
    skipTimeout,
  });
  const { setTruncation, distance } = truncation;
  // A marquee starts after the tooltip delay. Subscribe only movable text to
  // open state to avoid rerendering other tooltips on every toggle.
  const tooltipOpen = ak.useStoreState(distance ? tooltipStore : undefined, "open");
  const showDelay = ak.useStoreState(tooltipStore, (state) => state.showTimeout ?? state.timeout);
  const truncationContext = React.useMemo(
    () => ({
      setTruncation,
      moving: !!tooltipOpen,
      speed: getMarqueeSpeed(distance, showDelay),
    }),
    [setTruncation, tooltipOpen, distance, showDelay],
  );
  const arrowElement = createOptionalRender(TooltipArrow, arrow === true ? {} : arrow);
  return (
    <>
      {/* Keep the anchor mounted to preserve focus across text changes.
          Ignore hover and focus without text so other tooltips and delays
          stay intact. */}
      <TruncationContext.Provider value={truncationContext}>
        <ak.TooltipAnchor
          store={tooltipStore}
          render={children}
          focusable={hasText}
          showOnHover={hasText}
        />
      </TruncationContext.Provider>
      {hasText && (
        <TooltipPopover
          store={tooltipStore}
          // The full text of a TruncatedText extends the text on the page, so
          // it keeps the popover surface and edge instead of a label that
          // inverts the page colors.
          $invert={truncation.truncated ? false : undefined}
          // Hide the popup while all clipped text scrolls. Keep it mounted so
          // pointer exit, blur, and Escape still close it and reset the
          // marquee.
          hidden={truncation.moves || undefined}
          {...props}
        >
          {arrowElement}
          {createOptionalRender(TooltipSlot, startSlot)}
          <TooltipText>{text}</TooltipText>
          {createOptionalRender(TooltipSlot, endSlot)}
        </TooltipPopover>
      )}
    </>
  );
}

export interface TooltipProviderProps extends ak.TooltipProviderProps {}

/**
 * Shares visibility and anchor state between a tooltip and its anchor.
 * @example
 * <TooltipProvider>
 *   <TooltipAnchor render={<button type="button" />}>Save</TooltipAnchor>
 *   <TooltipPopover>Save changes</TooltipPopover>
 * </TooltipProvider>
 */
export function TooltipProvider(props: TooltipProviderProps) {
  return <ak.TooltipProvider {...props} />;
}

export interface TooltipAnchorProps extends ak.TooltipAnchorProps {}

/**
 * Shows its tooltip when the anchor receives hover or keyboard focus.
 * @example
 * <TooltipProvider>
 *   <TooltipAnchor render={<button type="button" />}>Save</TooltipAnchor>
 *   <TooltipPopover>Save changes</TooltipPopover>
 * </TooltipProvider>
 */
export function TooltipAnchor(props: TooltipAnchorProps) {
  return <ak.TooltipAnchor {...props} />;
}

export interface TooltipPopoverProps
  extends ak.TooltipProps, VariantProps<typeof tooltip>, VariantProps<typeof popoverPositioner> {}

/**
 * Renders the tooltip popup: a short label or description for its anchor. It is
 * not a dialog, so keep interactive content out of it. It unmounts while
 * hidden, unless `unmountOnHide` is `false`.
 * @example
 * <TooltipProvider>
 *   <TooltipAnchor render={<button type="button" />}>Save</TooltipAnchor>
 *   <TooltipPopover>Save changes</TooltipPopover>
 * </TooltipProvider>
 */
export function TooltipPopover({
  unmountOnHide = true,
  wrapperProps,
  ...props
}: TooltipPopoverProps) {
  const [variantProps, positionerProps, rest] = splitProps(props, tooltip, popoverPositioner);
  const positioner = usePopoverPositionerProps(positionerProps, wrapperProps);
  return (
    <ak.Tooltip
      unmountOnHide={unmountOnHide}
      wrapperProps={positioner}
      {...tooltip.jsx(variantProps)}
      {...rest}
    />
  );
}

export interface TooltipArrowProps
  extends ak.TooltipArrowProps, VariantProps<typeof tooltipArrow> {}

/**
 * Renders an arrow that points from the tooltip to its anchor.
 * @example
 * <TooltipProvider>
 *   <TooltipAnchor render={<button type="button" />}>Save</TooltipAnchor>
 *   <TooltipPopover>
 *     <TooltipArrow />
 *     Save changes
 *   </TooltipPopover>
 * </TooltipProvider>
 */
export function TooltipArrow(props: TooltipArrowProps) {
  const [variantProps, rest] = splitProps(props, tooltipArrow);
  return <ak.TooltipArrow {...tooltipArrow.jsx(variantProps)} {...rest} />;
}

export interface TooltipSlotProps extends ak.RoleProps<"span">, VariantProps<typeof tooltipSlot> {}

/**
 * Renders an icon, badge, keyboard key, or short text beside the tooltip text,
 * like a slot of a control. For a keyboard shortcut, put a `Kbd` in a `text`
 * slot. Put the text beside it in a `TooltipText`. The tooltip is visual only,
 * so give the anchor `aria-keyshortcuts` too.
 * @example
 * <TooltipPopover>
 *   <TooltipText>Bold</TooltipText>
 *   <TooltipSlot $kind="text">
 *     <Kbd>⌘B</Kbd>
 *   </TooltipSlot>
 * </TooltipPopover>
 */
export function TooltipSlot(props: TooltipSlotProps) {
  const [variantProps, rest] = splitProps(props, tooltipSlot);
  return <ak.Role.span {...tooltipSlot.jsx(variantProps)} {...rest} />;
}

export interface TooltipTextProps extends ak.RoleProps<"span">, VariantProps<typeof tooltipText> {}

/**
 * Renders the tooltip text beside its slots. Inline elements, such as `strong`,
 * stay on its lines, and a line-tall slot sits at least as far from it as from
 * the side of the tooltip. `Tooltip` renders its `text` in it.
 * @example
 * <TooltipPopover>
 *   <TooltipSlot>
 *     <Check />
 *   </TooltipSlot>
 *   <TooltipText>Copied</TooltipText>
 * </TooltipPopover>
 */
export function TooltipText(props: TooltipTextProps) {
  const [variantProps, rest] = splitProps(props, tooltipText);
  return <ak.Role.span {...tooltipText.jsx(variantProps)} {...rest} />;
}

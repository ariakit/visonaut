import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import { XIcon } from "lucide-react";
import type { ComponentProps, HTMLAttributes } from "react";
import { useMemo } from "react";
import { button, ButtonSlot } from "./button.tsx";
import { floatingFrame } from "./floating-frame.tsx";
import { frameBase } from "./frame.tsx";
import { scroller } from "./scroller.tsx";
import { hasSelectedSurface } from "./selected.ts";
import { hasContent } from "./ui.ts";

/**
 * A floating frame with open, close, and backdrop animations. Static markup
 * needs `data-open` to appear open. It sets no text size, so a popup in a
 * portal, such as a menu with `portal`, takes the text size of the document by
 * default, not of a `Shell`. Set the size on the popup, such as with `text-sm`.
 */
export const popover = cv({
  extend: [floatingFrame],
  class: [
    "ui-popover",
    // Animate only opacity. A display transition would delay removal of the
    // hidden backdrop. Classes preserve the order with other backdrop
    // utilities.
    "ui-backdrop:transition-opacity ui-backdrop:duration-250 ui-backdrop:ease-[ease]",
    "motion-reduce:ui-backdrop:transition-none",
    // Remove the transition itself so state-specific durations can't delay
    // hiding. The reduced-motion class sorts after caller styles.
    "motion-reduce:transition-none",
  ],
});

/**
 * The element that Ariakit positions around a popup, through the `wrapperProps`
 * of the popup. The Ariakit UI popup style components apply it and take its
 * variants as props. With an Ariakit component, pass `popoverPositioner.jsx()`
 * to `wrapperProps`.
 */
export const popoverPositioner = cv({
  variants: {
    /**
     * Slides a popup that several anchors share when it moves to another
     * anchor. Ariakit adds `data-enter` to the popup after its first paint,
     * which comes after the default positioning puts it at its first anchor, so
     * the slide waits for it, and the popup does not travel when it opens. A
     * custom `updatePosition` that places the popup after that paint makes it
     * travel from where the positioner starts. The popup needs its own enter
     * animation for that order, which the `popover` style recipe has. Reduced
     * motion turns the slide off. In a scroll container, an open popup trails
     * its anchor while the container scrolls.
     */
    $slide: "ui-popover-positioner--slide",
  },
});

/**
 * A button that opens a popover. `$selectedOffset`, `$selectedPush`, and
 * `$selectedLighten` also paint while the popover is open.
 */
export const popoverDisclosure = cv({
  extend: [button],
  refine({ variants, addClass }) {
    if (!hasSelectedSurface(variants)) return;
    // Limit this to popover disclosures. A shared ui-selected rule would also
    // match long-lived expanded states like nav sections, sidebar toggles and
    // comboboxes.
    addClass([
      "ui-popover-disclosure--surface",
      "[--selected-push:initial] [--selected-lighten:initial]",
      "aria-expanded:ak-state-(--selected-offset,0)",
      "aria-expanded:ak-state-push-(--selected-push,0)",
      "aria-expanded:ak-state-lighten-(--selected-lighten,0)",
      "aria-expanded:ui-hover:ak-state-(--selected-offset,0)",
      "aria-expanded:ui-hover:ak-state-push-(--selected-push,0)",
      "aria-expanded:ui-hover:ak-state-lighten-(--selected-lighten,0)",
    ]);
  },
});

/** A button that closes a popover. */
export const popoverDismiss = cv({
  extend: [button],
});

/**
 * A scrollable viewport that uses the popover surface without painting its own.
 */
export const popoverScroller = cv({
  extend: [frameBase, scroller],
  class: "ui-popover-scroller",
  defaultVariants: {
    $cover: true,
  },
});

/** A prominent heading for a popover. */
export const popoverHeading = cv({
  class: "text-lg font-medium",
});

/** Muted description text for a popover. */
export const popoverDescription = cv({
  class: "ak-ink-80",
});

export interface PopoverProviderProps extends ak.PopoverProviderProps {}

/**
 * Shares open state and anchor position with a popover.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover aria-label="Project details">
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverProvider(props: PopoverProviderProps) {
  return <ak.PopoverProvider {...props} />;
}

export interface PopoverDisclosureProps
  extends ak.PopoverDisclosureProps, VariantProps<typeof popoverDisclosure> {}

/**
 * Renders the button that opens and anchors its popover.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover aria-label="Project details">
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverDisclosure(props: PopoverDisclosureProps) {
  const [variantProps, rest] = splitProps(props, popoverDisclosure);
  return <ak.PopoverDisclosure {...popoverDisclosure.jsx(variantProps)} {...rest} />;
}

export interface PopoverProps
  extends ak.PopoverProps, VariantProps<typeof popover>, VariantProps<typeof popoverPositioner> {}

/**
 * Renders a popup anchored to its disclosure, with an 8px gutter by default. An
 * arrow adds its own offset to the gutter. With `portal`, or with `modal` by
 * default, it renders outside a `Shell`, so it doesn't take the text size of
 * the shell. Set the size on the popover, such as with `className="text-sm"`. A
 * hidden popover keeps its elements in the page, so set `unmountOnHide` when it
 * repeats, such as a menu in each row of a table, or when it holds much
 * content.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover aria-label="Project details">
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function Popover({ gutter = 8, wrapperProps, ...props }: PopoverProps) {
  const [variantProps, positionerProps, rest] = splitProps(props, popover, popoverPositioner);
  const positioner = usePopoverPositionerProps(positionerProps, wrapperProps);
  return (
    <ak.Popover
      gutter={gutter}
      wrapperProps={positioner}
      {...popover.jsx(variantProps)}
      {...rest}
    />
  );
}

/**
 * Returns the `wrapperProps` of a popup with the `popoverPositioner` style
 * recipe, so its variants style the element that Ariakit positions. The
 * `className` and `style` of the caller's `wrapperProps` come after it.
 * @example
 * const wrapperProps = usePopoverPositionerProps({ $slide: true });
 * <ak.Hovercard wrapperProps={wrapperProps} />;
 */
export function usePopoverPositionerProps(
  { $slide }: VariantProps<typeof popoverPositioner>,
  wrapperProps?: HTMLAttributes<HTMLDivElement>,
) {
  return useMemo(() => {
    const styles = popoverPositioner.jsx({
      $slide,
      className: wrapperProps?.className,
      style: wrapperProps?.style,
    });
    return { ...wrapperProps, ...styles };
  }, [$slide, wrapperProps]);
}

export interface PopoverArrowProps extends ak.PopoverArrowProps {}

/**
 * Renders an arrow that points from the popover to its anchor.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover aria-label="Project details">
 *     <PopoverArrow />
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverArrow(props: PopoverArrowProps) {
  return <ak.PopoverArrow {...props} />;
}

export interface PopoverHeadingProps
  extends ak.PopoverHeadingProps, VariantProps<typeof popoverHeading> {}

/**
 * Renders a heading that gives its popover an accessible name.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover>
 *     <PopoverHeading>Project details</PopoverHeading>
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverHeading(props: PopoverHeadingProps) {
  const [variantProps, rest] = splitProps(props, popoverHeading);
  return <ak.PopoverHeading {...popoverHeading.jsx(variantProps)} {...rest} />;
}

export interface PopoverDescriptionProps
  extends ak.PopoverDescriptionProps, VariantProps<typeof popoverDescription> {}

/**
 * Renders text that describes its popover to assistive technology.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Archive</PopoverDisclosure>
 *   <Popover aria-label="Archive project">
 *     <PopoverDescription>You can restore it later.</PopoverDescription>
 *     <PopoverDismiss>Cancel</PopoverDismiss>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverDescription(props: PopoverDescriptionProps) {
  const [variantProps, rest] = splitProps(props, popoverDescription);
  return <ak.PopoverDescription {...popoverDescription.jsx(variantProps)} {...rest} />;
}

export interface PopoverDismissProps
  extends ak.PopoverDismissProps, VariantProps<typeof popoverDismiss> {}

/**
 * Renders a button that closes its popover. Without children, it shows an icon
 * in a square button named "Dismiss popup".
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover aria-label="Project details">
 *     <PopoverDismiss />
 *     <p>The project is ready.</p>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverDismiss({ children, ...props }: PopoverDismissProps) {
  const [variantProps, rest] = splitProps(props, popoverDismiss);
  // For empty children, use a slot to keep the button square. The decorative
  // icon can't name the button, so provide a fallback label.
  const iconOnly = !hasContent(children);
  const fallbackLabel = iconOnly ? "Dismiss popup" : undefined;
  return (
    <ak.PopoverDismiss
      {...popoverDismiss.jsx(variantProps)}
      {...rest}
      // Preserve the fallback when the caller passes undefined.
      aria-label={rest["aria-label"] ?? fallbackLabel}
    >
      {iconOnly ? (
        <ButtonSlot>
          <XIcon />
        </ButtonSlot>
      ) : (
        children
      )}
    </ak.PopoverDismiss>
  );
}

export interface PopoverScrollerProps
  extends ComponentProps<"div">, VariantProps<typeof popoverScroller> {}

/**
 * Renders a scrollable viewport for long popover content. Give the popover a
 * maximum height and a flex column layout so the viewport can shrink.
 * @example
 * <PopoverProvider>
 *   <PopoverDisclosure>Details</PopoverDisclosure>
 *   <Popover
 *     aria-label="Project details"
 *     className="flex flex-col max-h-(--popover-available-height)"
 *   >
 *     <PopoverScroller>
 *       <p>The project is ready.</p>
 *     </PopoverScroller>
 *   </Popover>
 * </PopoverProvider>
 */
export function PopoverScroller(props: PopoverScrollerProps) {
  const [variantProps, rest] = splitProps(props, popoverScroller);
  return <div {...popoverScroller.jsx(variantProps)} {...rest} />;
}

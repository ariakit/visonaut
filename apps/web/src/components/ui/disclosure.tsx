import * as ak from "@ariakit/react";
import type { RecipeLike, VariantProps, VariantPropsWithRecipe } from "clava";
import { cv, splitProps } from "clava";
import { ChevronDownIcon } from "lucide-react";
import * as React from "react";
import { button, buttonContent, buttonDescription, buttonLabel, buttonSlot } from "./button.tsx";
import { edge } from "./edge.ts";
import type { FrameRoundedValue } from "./frame.tsx";
import { frame, getFrameRoundedClass } from "./frame.tsx";
import type { SlotFrameGapStep } from "./slot-frame.tsx";
import { getGapYClass, getSlotFrameGapClass } from "./slot-frame.tsx";
import type { GapValue } from "./ui.ts";
import {
  createOptionalRender,
  createRender,
  getContextSpacingValue,
  getGapLength,
  getSpacingValue,
  isAutoGap,
  isRenderable,
} from "./ui.ts";

/**
 * Uses the container's `auto` icon size when the slot keeps its default `md`
 * size. Other slot kinds retain their normal sizes.
 */
function getIconSlotSize<Size extends string>(
  defaultValue: Size | undefined,
  variants: { $kind?: string },
) {
  if (variants.$kind !== "icon") return defaultValue;
  if (defaultValue !== "md") return defaultValue;
  return "auto" as const;
}

/** A shared frame with dividers between disclosures. */
export const disclosureGroup = cv({
  extend: [frame],
  class: "ui-disclosure-group",
  variants: {
    /**
     * Grows the open disclosure into the height that closed ones leave, so its
     * body reaches the group's end, and scrolls the body when its content needs
     * more height. The group grows in a flex column parent, such as a `Nav`
     * with `$fill`, which must have a height. The group's end edge moves below
     * a closed last disclosure.
     */
    $fill: [
      // The CSS of this class applies ui-scroller to the open body. The import
      // of scroller.ts brings scroller.css along when the files are copied.
      "ui-disclosure-group--fill flex-col",
      // Keep these classes in order with child utilities. The growth transition
      // must override the root's transition reset.
      "*:transition-[flex-grow]! *:flex *:flex-col",
    ],
  },
  defaultVariants: {
    // Members cover this frame and use its padding.
    $rounded: "none",
    $p: 4,
  },
  refine({ variants, addClass }) {
    // Avoid doubling a frame border and offsetting its concentric corners.
    if (variants.$border) return;
    addClass("border-y");
  },
});

/**
 * A disclosure frame that shares geometry and state with its button and
 * content.
 */
export const disclosure = cv({
  extend: [frame],
  class: [
    "ui-disclosure",
    // Keep reduced motion as a class so it overrides caller durations.
    "motion-reduce:duration-0",
    // Cover the group frame; this utility sorts after the member's radius and
    // padding.
    "ui-disclosure-group:ak-frame-cover",
  ],
  variants: {
    /**
     * Separates the button and content with a border and content padding.
     * `false` clears inherited split state.
     */
    $split: {
      true: "[--disclosure-split:1]",
      false: "[--disclosure-split:0]",
    },
    /**
     * Keeps top padding on the content and removes the button's hover fade
     * across that gap. A split layout enables this automatically.
     */
    $contentPadding: {
      true: "ui-disclosure--content-padding-true",
      false: "ui-disclosure--content-padding-false",
    },
    /**
     * Sets the button icon size and body indentation from the root. Defaults to
     * text size. Numbers multiply the spacing token.
     */
    $iconSize(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--disclosure-icon-size": getContextSpacingValue(value) },
      };
    },
    /**
     * Sets the slot-to-label gap and matching body indentation. Defaults to
     * half the frame padding, at least one base spacing step. Numbers multiply
     * the spacing token.
     */
    $slotGap(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--disclosure-gap": getSpacingValue(value) },
      };
    },
    /**
     * Sets the body and guide offset below the button. Defaults to zero.
     * Numbers multiply the spacing token.
     */
    $bodyOffset(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--disclosure-body-offset": getSpacingValue(value) },
      };
    },
    /**
     * Sets the label and body start indentation. A leading icon or guide aligns
     * the body with the label instead. Numbers multiply the spacing token.
     */
    $indent(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--disclosure-ps": getContextSpacingValue(value) },
      };
    },
    /**
     * Overrides leading-icon detection and the matching body indentation. Leave
     * unset to detect a slot before the label.
     */
    $leadingIcon(value?: boolean) {
      if (value == null) return;
      // The inline style overrides the detection rule of the root.
      return {
        style: { "--disclosure-icon": value ? "1" : "0" },
      };
    },
  },
  defaultVariants: {
    $rounded: "lg",
    $p: 2,
    // The map has an implicit false default, so nullish fallback cannot detect
    // it.
    $contentPadding(defaultValue, variants) {
      if (defaultValue) return defaultValue;
      return !!variants.$split;
    },
  },
});

/**
 * A disclosure trigger with frame-aligned padding and open-state transitions.
 */
export const disclosureButton = cv({
  extend: [button],
  class: [
    "ui-disclosure-button",
    // This class overrides `textFrame` start padding for guide and list
    // indents. Otherwise preserve matching space at both round ends.
    "ps-(--disclosure-ps,var(--px-plain,var(--px)))",
  ],
  variants: {
    /**
     * Animates the button corners, hover fade, and press. Disable this when the
     * row supplies its own transitions.
     */
    $transition(value?: boolean) {
      // A function replaces active's transition list instead of adding a second
      // one.
      if (!value) return;
      return [
        "transition-[border-radius,--tw-gradient-from-position,--tw-gradient-to-position,var(--active-transition)]",
        // Corners and hover fade wait for content closing at half duration;
        // press motion stays immediate.
        "duration-[calc(var(--disclosure-duration)*0.5),calc(var(--disclosure-duration)*0.5),calc(var(--disclosure-duration)*0.5),var(--active-duration)]",
        "delay-[calc(var(--disclosure-duration)/1.5),calc(var(--disclosure-duration)/1.5),calc(var(--disclosure-duration)/1.5),0s]",
        "ui-disclosure-open:delay-0",
      ];
    },
    /**
     * Sets the button radius from a named step, CSS length, or expression.
     * `auto` follows the disclosure radius minus its border.
     */
    $rounded(value?: FrameRoundedValue | "auto" | (string & {})) {
      if (value !== "auto") return getFrameRoundedClass(value);
      return [
        "[--disclosure-button-radius:calc(var(--disclosure-radius)-var(--disclosure-border))]",
        "ak-frame-(--disclosure-button-radius)",
      ];
    },
    /**
     * Sets the gap of the button content. `auto` and `true` use spacing from
     * the disclosure frame: half its padding, at least one base spacing step.
     * Keep `auto` to align body text with the label. Other values work as in
     * the slot frame `$gap`.
     */
    $gap(value?: SlotFrameGapStep | GapValue) {
      if (isAutoGap(value)) return "ui-disclosure-button--gap-auto";
      return getSlotFrameGapClass(value);
    },
    /**
     * Sets the vertical label-to-description gap. `auto`, the default, and
     * `true` are half the frame padding, capped at two base spacing steps.
     * Other values work as in the slot frame `$gapY`.
     */
    $gapY(value?: GapValue) {
      // Replace the inherited gap variant instead of adding a competing
      // --gap-y.
      return getGapYClass(value, "[--gap-y:min(var(--py)/2,--spacing(2))] gap-y-(--gap-y)");
    },
    /**
     * Extends the focus ring offsets with `inset`, which draws the ring inside
     * the button rather than over the disclosure edge it covers.
     */
    $focusOffset: {
      inset: "-outline-offset-2",
    },
  },
  defaultVariants: {
    $transition: true,
    $gapY: "auto",
    // Use frame padding plus the control's optical side inset.
    $p: "var(--disclosure-padding)",
    $gap: "auto",
    $rounded: "auto",
    $forceRounded: true,
    $focusOffset: "inset",
    $activeDepthX: 3,
  },
  refine({ addClass }) {
    addClass([
      // Fade across twice the button's bottom padding unless the content
      // supplies its own gap.
      "[--disclosure-hover-fade:calc(var(--py,0px)*2*var(--disclosure-open,0)*(1-var(--disclosure-content-padding,0)))]",
      // Stop the fade at the bottom curve. Split layouts square the open
      // corners and a pill's visible radius can't exceed half its height.
      "[--disclosure-hover-end:calc(min(var(--ak-frame-radius,0px),50%)*var(--disclosure-open,0)*(1-var(--disclosure-content-padding,0))*(1-var(--disclosure-split,0)))]",
      // As with ak-frame-cover, square the bottom of every visible group member
      // except the last or those with $frameEnd.
      "[.ui-disclosure-group>:not(.ak-frame-end):has(~:not([hidden],template))>&]:[--disclosure-hover-end:0px]",
      // Animate the fade on open and close, without animating it on hover.
      "from-[calc(100%-var(--disclosure-hover-fade)-var(--disclosure-hover-end))]",
      "to-[calc(100%-var(--disclosure-hover-end))]",
      // Replace the opaque layer background so the gradient can fade to
      // transparency.
      "ui-hover:bg-transparent ui-hover:bg-linear-to-b",
      "ui-hover:from-(--ak-layer) ui-hover:to-transparent",
    ]);
  },
});

/** A flexible wrapper for a disclosure button's label and description. */
export const disclosureButtonContent = buttonContent;

/**
 * A wrapping disclosure label that can shrink with its row and fills it, so
 * trailing slots and an end indicator sit at its end.
 */
export const disclosureButtonLabel = cv({
  extend: [buttonLabel],
  class: "ui-disclosure-button-label",
  defaultVariants: {
    $truncate: false,
    $grow: true,
  },
});

/** A wrapping description with vertically spaced child content. */
export const disclosureButtonDescription = cv({
  extend: [buttonDescription],
  // Inherit the measured gap so smaller description text does not rescale it.
  class: [
    "gap-y-[inherit]",
    // As a class, grid overrides the display from `controlDescription`.
    "grid",
  ],
  defaultVariants: {
    $truncate: false,
  },
});

/**
 * A disclosure slot whose icon follows the root's `$iconSize`. Only an icon can
 * lead the label while preserving body alignment.
 */
export const disclosureButtonSlot = cv({
  extend: [buttonSlot],
  class: "ui-disclosure-button-slot",
  variants: {
    /**
     * Adds `auto`, which follows the root's `$iconSize` or text size. Icons use
     * this by default; other slot kinds keep their normal size. Automatic
     * margins preserve label and body alignment for oversized icons.
     */
    $size: {
      auto: "ui-disclosure-button-slot--size-auto",
    },
  },
  defaultVariants: {
    $size: getIconSlotSize,
  },
});

const disclosureIndicatorVariants = {
  /**
   * Places the indicator in the row. `next` follows the label text, or the
   * row's content when a description wraps the label, which fills the row.
   * `end` sits at the far edge, even when no label fills the row.
   */
  $position: {
    start: "",
    next: "ui-disclosure-indicator--position-next",
    end: "ms-auto!",
  },
};

/** A direction-aware chevron that rotates when the disclosure opens. */
export const disclosureChevron = cv({
  extend: [buttonSlot],
  class: "ui-disclosure-chevron",
  variants: {
    ...disclosureIndicatorVariants,
    /**
     * Sets the closed direction. `right` follows the row direction and opens
     * downward; `down` opens upward.
     */
    $direction: {
      right: "ui-disclosure-chevron--direction-right",
      down: "ui-disclosure-chevron--direction-down",
    },
  },
  defaultVariants: {
    $direction: "right",
    $size: "lg",
  },
});

/** A plus indicator that changes to a minus when the disclosure opens. */
export const disclosurePlus = cv({
  extend: [buttonSlot],
  class: "ui-disclosure-plus",
  variants: disclosureIndicatorVariants,
  defaultVariants: {
    $size: "xl",
    $rounded: "full",
    // The cross fills only part of its box, so extra sibling margins would
    // misalign the body.
    $mx: "unset",
  },
});

/** An animated disclosure region with an optional guide line. */
export const disclosureContent = cv({
  class: "ui-disclosure-content",
  variants: {
    /**
     * Draws a guide below a leading icon or indicator and aligns content with
     * the label. Set `--disclosure-guide-width` on an ancestor to change the
     * default `1px` width.
     */
    $guide: "ui-disclosure-content--guide",
  },
});

/** Prose spacing capped by the disclosure's frame padding. */
const disclosureProse = cv({
  class: [
    "ui-prose-column",
    "flex-col",
    // Keep flex as a class so `listDisclosureContentBody` can override it.
    "flex",
    // This class overrides the gap from `ui-nav-rows`.
    "gap-(--prose-gap)",
    "ui-prose",
    // These classes override the default alpha from `ink`.
    "ak-dark:ak-ink-75 ak-light:ak-ink-90",
  ],
  variants: {
    /**
     * Sets the vertical gap between children. Numbers scale the spacing token.
     * By default, and with `auto` or `true`, it is 5. `false` and `0` remove
     * it, and `unset` leaves it to the CSS.
     */
    $gap(value?: GapValue) {
      const length = getGapLength(value, getSpacingValue);
      if (length == null) return;
      return { style: { "--prose-gap": length } };
    },
  },
  defaultVariants: {
    $gap: "min(var(--ak-frame-padding), calc(var(--spacing) * 4))",
  },
});

/** Disclosure body spacing, borders, and optional prose styles. */
export const disclosureContentBody = cv({
  extend: [edge],
  class: [
    "ui-disclosure-content-body",
    // Keep padding classes in Tailwind order so start padding overrides the
    // shorthand and `listDisclosureContentBody` can override both.
    "p-(--ak-frame-padding)",
    "ps-(--disclosure-body-ps)",
    // Use a padding class so the list can override it. A margin could collapse
    // through clipped content and keep the disclosure tall when closed.
    "pbs-[calc(var(--disclosure-body-offset)+var(--ak-frame-padding)*var(--disclosure-content-padding,0))]",
    // As a class, this sorts before the border style from `frameBase`.
    "border-bs-[calc(var(--disclosure-border)*var(--disclosure-split,0))]",
  ],
  variants: {
    /**
     * Applies prose typography and spacing with the frame-capped rhythm gap.
     */
    $prose(value?: boolean) {
      if (!value) return;
      return disclosureProse({});
    },
  },
});

export interface DisclosureOwnProps {
  /**
   * Button content, a custom element, or `DisclosureButton` props. When
   * omitted, children must include the button and content components.
   */
  button?: React.ReactNode | DisclosureButtonProps;
  /**
   * Custom content element or `DisclosureContent` props. Used when `button` is
   * set; defaults to a `DisclosureContent` containing the children.
   */
  content?: React.ReactElement | DisclosureContentProps;
  /**
   * Element rendered as the root's last child, after the content. Reserved for
   * absolutely positioned decorations that have to span the whole disclosure,
   * including its open content. It follows the content, so a custom content
   * element that stretches to the frame edges no longer counts as the root's
   * last child. `ListDisclosure` fills this slot on every instance, so that
   * applies there whether or not the caller passes one.
   */
  decoration?: React.ReactNode;
  /**
   * Separates the button and content with a border and content padding.
   * `$split` takes precedence when both props are set.
   */
  split?: boolean;
}

export type DisclosureProps<R extends RecipeLike<typeof disclosure, R> = typeof disclosure> = Omit<
  ak.RoleProps<"div">,
  "content"
> &
  Pick<ak.DisclosureProviderProps, "open" | "setOpen" | "defaultOpen"> &
  VariantPropsWithRecipe<typeof disclosure, R> &
  DisclosureOwnProps & {
    /**
     * The recipe applied to the root in place of `disclosure`. It must supply
     * every `disclosure` variant.
     */
    recipe?: R;
  };

/**
 * Connects a button and collapsible content through a shared provider. Pass
 * `button` to wrap children in `DisclosureContent` automatically.
 * @example
 * <Disclosure>
 *   <DisclosureButton>Open</DisclosureButton>
 *   <DisclosureContent>Content</DisclosureContent>
 * </Disclosure>
 * @example
 * <Disclosure button="Open">Content</Disclosure>
 */
export function Disclosure<R extends RecipeLike<typeof disclosure, R> = typeof disclosure>({
  recipe,
  open,
  setOpen,
  defaultOpen,
  split,
  $split,
  button,
  content,
  decoration,
  children,
  ...props
}: DisclosureProps<R>) {
  const store = ak.useDisclosureStore({ open, setOpen, defaultOpen });
  const isOpen = ak.useStoreState(store, "open");
  const styles = recipe ?? disclosure;
  const [variantProps, rest] = splitProps(props, styles);
  // Explicit props avoid making the generic component's recipe required.
  const buttonEl = createOptionalRender<DisclosureButtonProps>(DisclosureButton, button);
  const contentEl = createRender(DisclosureContent, content);
  return (
    <ak.DisclosureProvider store={store}>
      <ak.Role
        data-open={isOpen || undefined}
        {...styles.jsx({ ...variantProps, $split: $split ?? split })}
        {...rest}
      >
        {buttonEl ? (
          <>
            <ak.Role render={buttonEl} />
            <ak.Role render={contentEl}>{children}</ak.Role>
          </>
        ) : (
          children
        )}
        {decoration}
      </ak.Role>
    </ak.DisclosureProvider>
  );
}

export interface DisclosureGroupProps
  extends ak.RoleProps<"div">, VariantProps<typeof disclosureGroup> {}

/**
 * Groups disclosures in a shared frame with dividers between them.
 * @example
 * <DisclosureGroup>
 *   <Disclosure button="Shipping">Ships in two days.</Disclosure>
 *   <Disclosure button="Returns">Return within 30 days.</Disclosure>
 * </DisclosureGroup>
 */
export function DisclosureGroup(props: DisclosureGroupProps) {
  const [variantProps, rest] = splitProps(props, disclosureGroup);
  return <ak.Role {...disclosureGroup.jsx(variantProps)} {...rest} />;
}

export type DisclosureIndicator =
  | "chevron-down-start"
  | "chevron-down-next"
  | "chevron-down-end"
  | "chevron-right-start"
  | "chevron-right-next"
  | "chevron-right-end"
  | "plus-start"
  | "plus-next"
  | "plus-end";

export interface DisclosureButtonOwnProps {
  /**
   * Label content, a custom label element, or `DisclosureButtonLabel` props.
   * When omitted, children form the label. When set, children render beside the
   * label and description. Set `null` or `false` to omit the label. Custom
   * label elements must forward their props to the label element.
   */
  label?: React.ReactNode | DisclosureButtonLabelProps;
  /** Secondary text shown below the main label. */
  description?: React.ReactNode;
  /** Icon before the label, inside a `DisclosureButtonSlot`. */
  icon?: React.ReactNode;
  /**
   * Selects a chevron or plus and its position. `start` precedes the icon and
   * label; `next` follows the label; `end` sits at the far edge. Defaults to
   * `chevron-down-end` with an icon and `chevron-right-start` without one. Set
   * `false` to hide it.
   */
  indicator?: DisclosureIndicator | false;
}

export type DisclosureButtonProps<
  R extends RecipeLike<typeof disclosureButton, R> = typeof disclosureButton,
> = ak.DisclosureProps &
  VariantPropsWithRecipe<typeof disclosureButton, R> &
  DisclosureButtonOwnProps & {
    /**
     * The recipe applied to the button in place of `disclosureButton`. It must
     * supply every `disclosureButton` variant.
     */
    recipe?: R;
  };

function getIndicatorPosition(indicator: DisclosureIndicator) {
  if (indicator.endsWith("-next")) return "next";
  if (indicator.endsWith("-end")) return "end";
  return "start";
}

function renderIndicator(indicator: DisclosureIndicator) {
  const $position = getIndicatorPosition(indicator);
  if (indicator.startsWith("plus")) {
    return <span data-disclosure-indicator {...disclosurePlus.jsx({ $position })} />;
  }
  const $direction = indicator.startsWith("chevron-down") ? "down" : "right";
  return (
    <span data-disclosure-indicator {...disclosureChevron.jsx({ $direction, $position })}>
      <ChevronDownIcon />
    </span>
  );
}

/**
 * Toggles disclosure content. Wraps its label and connects optional secondary
 * text as an accessible description.
 * @example
 * <Disclosure>
 *   <DisclosureButton description="Delivery times">Shipping</DisclosureButton>
 *   <DisclosureContent>Ships in two days.</DisclosureContent>
 * </Disclosure>
 */
export function DisclosureButton<
  R extends RecipeLike<typeof disclosureButton, R> = typeof disclosureButton,
>({
  recipe,
  label,
  description,
  icon,
  indicator = isRenderable(icon) ? "chevron-down-end" : "chevron-right-start",
  ...props
}: DisclosureButtonProps<R>) {
  const context = ak.useDisclosureContext();
  const isOpen = ak.useStoreState(props.store ?? context, "open");
  const baseId = React.useId();
  const descriptionId = `${baseId}-description`;
  const styles = recipe ?? disclosureButton;
  const [variantProps, rest] = splitProps(props, styles);
  const labelProps =
    label === undefined && isRenderable(props.children) ? { children: props.children } : label;
  const labelEl = createOptionalRender(DisclosureButtonLabel, labelProps, {
    id: `${baseId}-label`,
  });
  const hasLabelContent = !!labelEl;
  const hasDescription = isRenderable(description);
  const labelElement = hasDescription ? (
    <span {...disclosureButtonContent.jsx()}>
      {labelEl}
      <span id={descriptionId} {...disclosureButtonDescription.jsx()}>
        {description}
      </span>
    </span>
  ) : (
    labelEl
  );
  const iconElement = isRenderable(icon) ? (
    <DisclosureButtonSlot>{icon}</DisclosureButtonSlot>
  ) : null;
  const indicatorEl = indicator ? renderIndicator(indicator) : null;
  const atStart = indicator ? indicator.endsWith("-start") : false;
  // Without a label, the description contributes to the button's name. An
  // explicit accessible name makes it a separate description instead.
  const hasLabel =
    hasLabelContent || props["aria-label"] != null || props["aria-labelledby"] != null;
  return (
    <ak.Disclosure
      data-disclosure-button
      aria-labelledby={hasDescription ? labelEl?.props.id : undefined}
      aria-describedby={hasDescription && hasLabel ? descriptionId : undefined}
      data-open={isOpen || undefined}
      {...styles.jsx(variantProps)}
      {...rest}
    >
      {atStart && indicatorEl}
      {iconElement}
      {labelElement}
      {label !== undefined && props.children}
      {!atStart && indicatorEl}
    </ak.Disclosure>
  );
}

export interface DisclosureButtonLabelProps
  extends ak.RoleProps<"span">, VariantProps<typeof disclosureButtonLabel> {}

/**
 * A custom label for the disclosure button's `label` prop.
 * @example
 * <Disclosure>
 *   <DisclosureButton
 *     label={<DisclosureButtonLabel>Shipping</DisclosureButtonLabel>}
 *   />
 *   <DisclosureContent>Ships in two days.</DisclosureContent>
 * </Disclosure>
 */
export function DisclosureButtonLabel(props: DisclosureButtonLabelProps) {
  const [variantProps, rest] = splitProps(props, disclosureButtonLabel);
  return <ak.Role.span {...disclosureButtonLabel.jsx(variantProps)} {...rest} />;
}

export interface DisclosureButtonSlotProps
  extends ak.RoleProps<"span">, VariantProps<typeof disclosureButtonSlot> {}

/**
 * An icon, badge, avatar, or shortcut beside the button's `label`.
 * @example
 * <Disclosure>
 *   <DisclosureButton label="Updates">
 *     <DisclosureButtonSlot $kind="box">
 *       <Badge $kind="solid" $round>3</Badge>
 *     </DisclosureButtonSlot>
 *   </DisclosureButton>
 *   <DisclosureContent>Three updates are available.</DisclosureContent>
 * </Disclosure>
 */
export function DisclosureButtonSlot(props: DisclosureButtonSlotProps) {
  const [variantProps, rest] = splitProps(props, disclosureButtonSlot);
  return <ak.Role.span {...disclosureButtonSlot.jsx(variantProps)} {...rest} />;
}

export interface DisclosureContentProps
  extends ak.DisclosureContentProps, VariantProps<typeof disclosureContent> {
  /**
   * Custom body element or `DisclosureContentBody` props. Defaults to a
   * `DisclosureContentBody` containing the content children.
   */
  body?: React.ReactElement | DisclosureContentBodyProps;
  /**
   * Draws a vertical guide below the leading icon or indicator. Disabled by
   * default. `$guide` takes precedence when both props are set.
   */
  guide?: boolean;
  /**
   * Applies prose typography and spacing to the content body. Disabled by
   * default. The body's `$prose` prop takes precedence when set.
   */
  prose?: boolean;
}

/**
 * Collapsible content with an inner `DisclosureContentBody` for padding and
 * optional prose styles. Connects to the surrounding disclosure provider.
 * @example
 * <Disclosure>
 *   <DisclosureButton>Shipping</DisclosureButton>
 *   <DisclosureContent prose><p>Ships in two days.</p></DisclosureContent>
 * </Disclosure>
 */
export function DisclosureContent({ body, guide, prose, ...props }: DisclosureContentProps) {
  const [variantProps, rest] = splitProps(props, disclosureContent);
  // Explicit props avoid making the generic component's recipe required.
  const bodyEl = createRender<DisclosureContentBodyProps>(DisclosureContentBody, body, {
    $prose: prose,
  });
  return (
    <ak.DisclosureContent
      {...disclosureContent.jsx({
        ...variantProps,
        $guide: variantProps.$guide ?? guide,
      })}
      {...rest}
    >
      <ak.Role render={bodyEl}>{rest.children}</ak.Role>
    </ak.DisclosureContent>
  );
}

export type DisclosureContentBodyProps<
  R extends RecipeLike<typeof disclosureContentBody, R> = typeof disclosureContentBody,
> = React.ComponentProps<"div"> &
  VariantPropsWithRecipe<typeof disclosureContentBody, R> & {
    /**
     * The recipe applied to the body in place of `disclosureContentBody`. It
     * must supply every `disclosureContentBody` variant.
     */
    recipe?: R;
  };

/**
 * Applies padding and optional prose styles inside `DisclosureContent`, which
 * renders this body by default.
 * @example
 * <Disclosure
 *   button="Shipping"
 *   content={<DisclosureContent body={<DisclosureContentBody $prose />} />}
 * >
 *   <p>Ships in two days.</p>
 * </Disclosure>
 */
export function DisclosureContentBody<
  R extends RecipeLike<typeof disclosureContentBody, R> = typeof disclosureContentBody,
>({ recipe, ...props }: DisclosureContentBodyProps<R>) {
  const styles = recipe ?? disclosureContentBody;
  const [variantProps, rest] = splitProps(props, styles);
  return <div {...styles.jsx(variantProps)} {...rest} />;
}

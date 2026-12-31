import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, cx, splitProps } from "clava";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import * as React from "react";
import { button, buttonContent, buttonDescription, buttonSlot } from "./button.tsx";
import {
  control,
  controlField,
  controlFieldContent,
  controlFieldDescription,
  controlFieldError,
  controlFieldErrorIcon,
  controlFieldErrorText,
  controlFieldLabel,
} from "./control.ts";
import { frameBase } from "./frame.tsx";
import { getInputEdgeRaw, input, inputInvalidEdge } from "./input.tsx";
import { optionLabel, optionSlot } from "./option.tsx";
import { popover, popoverPositioner, usePopoverPositionerProps } from "./popover.tsx";
import { scroller } from "./scroller.tsx";
import { textFrame } from "./text-frame.tsx";
import { text } from "./text.tsx";
import { createOptionalRender, createRender, hasContent, isRenderable } from "./ui.ts";

/** Arranges an option's label and description. */
const optionContent = buttonContent;

/** Secondary text for an option. */
const optionDescription = buttonDescription;

/** A combobox input that does not shrink in a flex layout. */
export const comboboxInput = cv({
  extend: [input],
  class: "ui-combobox-input shrink-0",
});

/**
 * A field that lays out a combobox label, its control, and the control's texts.
 */
export const comboboxField = controlField;

/**
 * Holds a combobox and its texts in the second column of a horizontal field.
 */
export const comboboxFieldContent = controlFieldContent;

/** Combobox label text with optional truncation. */
export const comboboxLabel = controlFieldLabel;

/** Hint text for a combobox or select. */
export const comboboxDescription = controlFieldDescription;

/**
 * Error text for a combobox or select. Put the text in a `comboboxErrorText`
 * part, and put a `comboboxErrorIcon` part before it to mark the error with an
 * icon. Frame variants show the error on a panel.
 */
export const comboboxError = controlFieldError;

/**
 * An icon before the text of a combobox or select error, centered on its first
 * line. Put it first in the error, and hide it from assistive technology.
 */
export const comboboxErrorIcon = controlFieldErrorIcon;

/**
 * The text of a combobox or select error. It takes the danger color, also on a
 * colored panel.
 */
export const comboboxErrorText = controlFieldErrorText;

/** A scrollable combobox popup constrained to its available space. */
export const comboboxPopover = cv({
  extend: [popover, scroller],
  class: "ui-combobox-popover",
  defaultVariants: {
    // The options keep their lg radius: the popup adds its padding and border
    // to it.
    $rounded: "lg",
    $innerRounded: true,
    $p: 1,
  },
});

/** A scrollable list of combobox options. */
export const comboboxList = cv({
  extend: [scroller],
  class: "ui-combobox-list",
});

/** A group of combobox options that covers the parent frame. */
export const comboboxGroup = cv({
  extend: [frameBase],
  defaultVariants: {
    $cover: true,
  },
});

/** A compact, muted label for a group of combobox options. */
export const comboboxGroupLabel = cv({
  extend: [textFrame, text],
  class: "cursor-default font-medium",
  defaultVariants: {
    $p: 2,
    $size: "sm",
    $ink: 50,
  },
});

/** A combobox option with focus and forced-colors highlights. */
export const comboboxItem = cv({
  extend: [button],
  class: [
    "justify-start",
    "ui-combobox-item",
    // Keep these as classes so forced colors override caller styles. Disabling
    // backplates requires HighlightText on all descendants. The pointer also
    // focuses hovered options, so !important must beat hover ink.
    "ui-focus:forced-colors:forced-color-adjust-none",
    "ui-focus:forced-colors:bg-[Highlight]",
    "ui-focus:forced-colors:text-[HighlightText]!",
    "ui-focus:forced-colors:**:text-[HighlightText]",
    // Disabled options can still receive focus. The extra selector beats the
    // disabled color and separate classes preserve priority over caller styles.
    "ui-focus:ui-disabled:forced-colors:text-[HighlightText]!",
    "ui-focus:ui-disabled:forced-colors:**:text-[HighlightText]!",
  ],
  variants: {
    /**
     * Paints the highlighted appearance for static content, as when the item
     * has focus. It doesn't move focus to the item.
     */
    $highlighted: "ui-focused",
  },
  defaultVariants: {
    $lightnessOffset: false,
    $rounded: "lg",
    $p: 1.5,
    $hoverOffset: false,
    $focusHighlight: true,
  },
});

/** An empty-state message on the combobox popup's surface. */
export const comboboxEmpty = cv({
  extend: [control],
  class: "justify-start",
  defaultVariants: {
    $layer: "transparent",
  },
});

/** A flexible wrapper for a combobox item's label and description. */
export const comboboxItemContent = optionContent;

/** Secondary combobox item text that truncates by default. */
export const comboboxItemDescription = optionDescription;

/** Combobox item label text that truncates by default. */
export const comboboxItemLabel = optionLabel;

/** A text-aligned slot for combobox item icons and other content. */
export const comboboxItemSlot = optionSlot;

/**
 * Checks whether a select uses input styling. Neutral selects with
 * `$kind="field"` do. Transparent and colored ones keep button styling.
 */
function isSelectField(variants: { $kind?: unknown; $layer?: unknown }) {
  if (variants.$kind !== "field") return false;
  return variants.$layer === true;
}

/**
 * A select trigger that looks like a button by default. Set `$kind="field"` on
 * a select in a form, such as one in a `comboboxField`, so it looks like an
 * input, with its edge and its invalid and disabled styles. A select with a
 * color or `"transparent"` in `$layer` keeps the button look.
 */
export const comboboxSelect = cv({
  extend: [button],
  variants: {
    /**
     * Sets the select surface. `flat`, the default, looks like a button.
     * `field` looks like an input, for a select in a form. With a color or
     * `"transparent"` in `$layer`, a `field` select keeps the look of a button.
     */
    $kind: {
      field: "",
    },
  },
  // Replace only the primitives' computed defaults.
  defaultVariants: {
    $layer(defaultValue, variants) {
      if (variants.$kind !== "field") return defaultValue;
      if (defaultValue !== "transparent") return defaultValue;
      return true;
    },
    $lightnessOffset(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (defaultValue !== true) return defaultValue;
      // Input surfaces use $lighten; disabled fields return to the surrounding
      // surface.
      if (variants.$disabled) return 0;
      return false;
    },
    $lighten(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (variants.$disabled) return defaultValue;
      return defaultValue ?? true;
    },
    $chromaMax(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (!variants.$disabled) return defaultValue;
      // Like a disabled input, match the surrounding surface without a cap.
      return defaultValue ?? null;
    },
    $border(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      return defaultValue ?? true;
    },
    $borderType(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (!variants.$border) return defaultValue;
      // Keep field geometry consistent across light and dark surfaces.
      if (defaultValue != null && defaultValue !== "auto") return defaultValue;
      return "border";
    },
    $edgeWeight(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (!variants.$border) return defaultValue;
      if (defaultValue != null) return defaultValue;
      // Disabled fields keep a faint edge.
      if (variants.$disabled) return 10;
      return defaultValue;
    },
    $edgeContrast(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (!variants.$border) return defaultValue;
      // Match the input's 3:1 boundary contrast.
      return defaultValue ?? true;
    },
    $edgeRaw(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      return getInputEdgeRaw(defaultValue, variants);
    },
    $rounded(defaultValue, variants) {
      if (!isSelectField(variants)) return defaultValue;
      if (defaultValue !== "md") return defaultValue;
      return "lg";
    },
  },
  refine({ variants, addClass }) {
    if (!isSelectField(variants)) return;
    if (!variants.$border) return;
    addClass(inputInvalidEdge);
    if (variants.$borderType !== "border") return;
    // Preserve the field boundary when button disabled styles clear its border.
    addClass("[--disabled-border:var(--ak-edge)]");
  },
});

/** A select arrow aligned at the end of the control. */
export const comboboxSelectArrow = cv({
  extend: [buttonSlot],
  class: "ui-combobox-select-arrow",
});

/** Select label text with optional truncation. */
export const comboboxSelectLabel = controlFieldLabel;

/** Placeholder-colored text for an empty select trigger. */
export const comboboxSelectPlaceholder = cv({
  class: "ak-ink-0",
});

/** A selection mark that keeps its space when empty. */
export const comboboxItemCheck = cv({
  extend: [optionSlot],
  class: "ui-combobox-item-check",
});

export type { ComboboxProviderProps } from "@ariakit/react";

// Whether a `ComboboxField` is around, so a select in it looks like a field.
const ComboboxFieldContext = React.createContext(false);

export interface ComboboxProps
  extends
    Omit<ComboboxInputProps, "value" | "defaultValue" | "popover">,
    Pick<ak.ComboboxProviderProps, "inputValue" | "setInputValue" | "defaultInputValue"> {
  /**
   * Label content, a custom element, or `ComboboxLabel` props. Omitted by
   * default; use `aria-label` or `aria-labelledby` to name an unlabeled input.
   */
  label?: React.ReactNode | ComboboxLabelProps;
  /**
   * Custom popover element or `ComboboxPopover` props. Defaults to a
   * `ComboboxPopover` containing the combobox children.
   */
  popover?: React.ReactElement<ComboboxPopoverProps> | ComboboxPopoverProps;
}

/**
 * Wires the provider, input, label, and popover. Children form the suggestion
 * list; filter them using `inputValue` and `setInputValue`.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple" />
 *   <ComboboxItem value="Orange" />
 * </Combobox>
 */
export function Combobox({
  inputValue,
  setInputValue,
  defaultInputValue,
  label,
  popover,
  children,
  store,
  ...props
}: ComboboxProps) {
  const labelElement = createOptionalRender(ComboboxLabel, label);
  const popoverElement = createRender(ComboboxPopover, popover, { children });
  return (
    <ComboboxProvider
      store={store}
      inputValue={inputValue}
      setInputValue={setInputValue}
      defaultInputValue={defaultInputValue}
    >
      {labelElement}
      <ComboboxInput {...props} />
      {popoverElement}
    </ComboboxProvider>
  );
}

/**
 * Shares input, selection, and popover state with combobox components.
 * @example
 * <ComboboxProvider>
 *   <ComboboxInput aria-label="Fruit" />
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 */
export const ComboboxProvider = ak.ComboboxProvider;

export interface ComboboxInputProps
  extends ak.ComboboxProps, Omit<VariantProps<typeof comboboxInput>, "$disabled"> {}

/**
 * A text field that opens a combobox suggestion list.
 * @example
 * <ComboboxProvider>
 *   <ComboboxInput aria-label="Fruit" />
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 */
export function ComboboxInput(props: ComboboxInputProps) {
  const [variantProps, rest] = splitProps(props, comboboxInput);
  return <ak.Combobox {...comboboxInput.jsx(variantProps)} {...rest} />;
}

export interface ComboboxLabelProps
  extends ak.ComboboxLabelProps, VariantProps<typeof comboboxLabel> {}

/**
 * A visible label for a combobox input.
 * @example
 * <Combobox label={<ComboboxLabel>Fruit</ComboboxLabel>}>
 *   <ComboboxItem value="Apple" />
 * </Combobox>
 */
export function ComboboxLabel(props: ComboboxLabelProps) {
  const [variantProps, rest] = splitProps(props, comboboxLabel);
  return <ak.ComboboxLabel {...comboboxLabel.jsx(variantProps)} {...rest} />;
}

export interface ComboboxFieldProps
  extends ak.RoleProps<"div">, VariantProps<typeof comboboxField> {}

/**
 * Stacks a combobox or select label above its control and the control's error
 * and hints, or puts the label in a start column with
 * `$orientation="horizontal"`. The store connects the label; connect the texts
 * with `aria-describedby`. A `ComboboxSelect` in the field looks like a text
 * field instead of a button.
 * @example
 * <ComboboxProvider>
 *   <ComboboxField>
 *     <ComboboxSelectLabel>Fruit</ComboboxSelectLabel>
 *     <ComboboxSelect aria-describedby="fruit-hint" />
 *     <ComboboxDescription id="fruit-hint">Pick one.</ComboboxDescription>
 *   </ComboboxField>
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 */
export function ComboboxField(props: ComboboxFieldProps) {
  const [variantProps, rest] = splitProps(props, comboboxField);
  return (
    <ComboboxFieldContext.Provider value={true}>
      <ak.Role.div {...comboboxField.jsx(variantProps)} {...rest} />
    </ComboboxFieldContext.Provider>
  );
}

export interface ComboboxFieldContentProps
  extends ak.RoleProps<"div">, VariantProps<typeof comboboxFieldContent> {}

/**
 * Holds a combobox or select and its texts in the second column of a horizontal
 * `ComboboxField`.
 * @example
 * <ComboboxField $orientation="horizontal">
 *   <ComboboxSelectLabel>Fruit</ComboboxSelectLabel>
 *   <ComboboxFieldContent>
 *     <ComboboxSelect />
 *   </ComboboxFieldContent>
 * </ComboboxField>
 */
export function ComboboxFieldContent(props: ComboboxFieldContentProps) {
  const [variantProps, rest] = splitProps(props, comboboxFieldContent);
  return <ak.Role.div {...comboboxFieldContent.jsx(variantProps)} {...rest} />;
}

export interface ComboboxDescriptionProps
  extends ak.RoleProps<"div">, VariantProps<typeof comboboxDescription> {}

/**
 * Hint text for a combobox or select in a `ComboboxField`. List its `id` in the
 * control's `aria-describedby`.
 * @example
 * <ComboboxField>
 *   <ComboboxLabel>Fruit</ComboboxLabel>
 *   <ComboboxInput aria-describedby="fruit-hint" />
 *   <ComboboxDescription id="fruit-hint">Type to filter.</ComboboxDescription>
 * </ComboboxField>
 */
export function ComboboxDescription(props: ComboboxDescriptionProps) {
  const [variantProps, rest] = splitProps(props, comboboxDescription);
  return <ak.Role.div {...comboboxDescription.jsx(variantProps)} {...rest} />;
}

// The error icon requires children, so put dangerouslySetInnerHTML on a child.
export interface ComboboxErrorProps
  extends Omit<ak.RoleProps<"div">, "dangerouslySetInnerHTML">, VariantProps<typeof comboboxError> {
  /**
   * Icon before the error text, hidden from assistive technology. Defaults to a
   * circle alert icon, which shows only while the error has content. Set
   * `false` to remove it.
   */
  icon?: React.ReactNode;
}

/**
 * Error text for a combobox or select in a `ComboboxField`, marked with an
 * icon. While it shows, list its `id` first in the control's `aria-describedby`
 * and set `aria-invalid` on the control. Frame variants, such as `$layer` and
 * `$rounded`, show it on a panel.
 * @example
 * <ComboboxField>
 *   <ComboboxLabel>Fruit</ComboboxLabel>
 *   <ComboboxInput aria-invalid aria-describedby="fruit-error" />
 *   <ComboboxError id="fruit-error">Choose a fruit.</ComboboxError>
 * </ComboboxField>
 */
export function ComboboxError({ icon = <CircleAlertIcon />, ...props }: ComboboxErrorProps) {
  const [variantProps, rest] = splitProps(props, comboboxError);
  const filled = hasContent(rest.children);
  return (
    <ak.Role.div {...comboboxError.jsx(variantProps)} {...rest}>
      {isRenderable(icon) && filled && (
        <span {...comboboxErrorIcon.jsx()} aria-hidden>
          {icon}
        </span>
      )}
      {filled ? <span {...comboboxErrorText.jsx()}>{rest.children}</span> : rest.children}
    </ak.Role.div>
  );
}

export interface ComboboxPopoverProps
  extends
    ak.ComboboxPopoverProps,
    VariantProps<typeof comboboxPopover>,
    VariantProps<typeof popoverPositioner> {}

/**
 * The popup that contains combobox suggestions. Uses a portal and an 8px gap
 * from the input by default. The portal puts it outside a `Shell`, so it
 * doesn't take the text size of the shell. Set the size on the popup, such as
 * with `className="text-sm"`. A hidden popup keeps its elements in the page, so
 * set `unmountOnHide` when it holds many items. Then a `ComboboxSelect` without
 * a selected value selects its first item only when the popup opens.
 * @example
 * <Combobox label="Fruit" popover={<ComboboxPopover gutter={4} />}>
 *   <ComboboxItem value="Apple" />
 * </Combobox>
 */
export function ComboboxPopover({
  portal = true,
  gutter = 8,
  wrapperProps,
  ...props
}: ComboboxPopoverProps) {
  const [variantProps, positionerProps, rest] = splitProps(
    props,
    comboboxPopover,
    popoverPositioner,
  );
  const positioner = usePopoverPositionerProps(positionerProps, wrapperProps);
  return (
    <ak.ComboboxPopover
      portal={portal}
      gutter={gutter}
      wrapperProps={positioner}
      {...comboboxPopover.jsx(variantProps)}
      {...rest}
    />
  );
}

export interface ComboboxListProps
  extends ak.ComboboxListProps, VariantProps<typeof comboboxList> {}

/**
 * Groups options inside a popover that also contains a search field or other
 * content. The list owns the listbox role and the popover becomes a dialog.
 * @example
 * <Combobox label="Fruit" popover={{ "aria-label": "Fruit suggestions" }}>
 *   <ComboboxList aria-label="Suggestions">
 *     <ComboboxItem value="Apple" />
 *   </ComboboxList>
 *   <p>Select a fruit.</p>
 * </Combobox>
 */
export function ComboboxList(props: ComboboxListProps) {
  const [variantProps, rest] = splitProps(props, comboboxList);
  return <ak.ComboboxList {...comboboxList.jsx(variantProps)} {...rest} />;
}

export interface ComboboxGroupProps
  extends ak.ComboboxGroupProps, VariantProps<typeof comboboxGroup> {
  /**
   * Label content, a custom element, or `ComboboxGroupLabel` props. Omitted by
   * default.
   */
  label?: React.ReactNode | ComboboxGroupLabelProps;
}

/**
 * Groups related suggestions under an optional label.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxGroup label="Citrus">
 *     <ComboboxItem value="Orange" />
 *   </ComboboxGroup>
 * </Combobox>
 */
export function ComboboxGroup({ label, ...props }: ComboboxGroupProps) {
  const [variantProps, rest] = splitProps(props, comboboxGroup);
  return (
    <ak.ComboboxGroup {...comboboxGroup.jsx(variantProps)} {...rest}>
      {createOptionalRender(ComboboxGroupLabel, label)}
      {rest.children}
    </ak.ComboboxGroup>
  );
}

export interface ComboboxGroupLabelProps
  extends ak.ComboboxGroupLabelProps, VariantProps<typeof comboboxGroupLabel> {}

/**
 * A visible label for a group of suggestions.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxGroup label={<ComboboxGroupLabel>Citrus</ComboboxGroupLabel>}>
 *     <ComboboxItem value="Orange" />
 *   </ComboboxGroup>
 * </Combobox>
 */
export function ComboboxGroupLabel(props: ComboboxGroupLabelProps) {
  const [variantProps, rest] = splitProps(props, comboboxGroupLabel);
  return <ak.ComboboxGroupLabel {...comboboxGroupLabel.jsx(variantProps)} {...rest} />;
}

export interface ComboboxItemProps extends ak.ComboboxItemProps, VariantProps<typeof comboboxItem> {
  /** Icon beside the label, opposite the checkmark when one is shown. */
  icon?: React.ReactNode;
  /**
   * Shows a selection checkmark before or after the label. Defaults to `false`.
   */
  checkmark?: "before" | "after" | false;
}

/**
 * A suggestion row that displays its `value` when children are omitted. Custom
 * children can use `ComboboxItemSlot`, `ComboboxItemContent`,
 * `ComboboxItemLabel`, and `ComboboxItemDescription` for icons and secondary
 * text. Focus follows pointer hover by default.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple" />
 * </Combobox>
 */
export function ComboboxItem({
  icon,
  checkmark = false,
  focusOnHover = true,
  blurOnHoverEnd = false,
  ...props
}: ComboboxItemProps) {
  const [variantProps, rest] = splitProps(props, comboboxItem);
  const check = checkmark !== false && <ComboboxItemCheck />;
  const iconElement = isRenderable(icon) && <ComboboxItemSlot>{icon}</ComboboxItemSlot>;
  const content = isRenderable(rest.children) ? rest.children : rest.value;
  return (
    <ak.ComboboxItem
      focusOnHover={focusOnHover}
      blurOnHoverEnd={blurOnHoverEnd}
      {...comboboxItem.jsx({
        ...variantProps,
        $disabled: variantProps.$disabled ?? rest.disabled,
      })}
      {...rest}
    >
      {checkmark === "before" && check}
      {checkmark !== "before" && iconElement}
      {typeof content === "string" || typeof content === "number" ? (
        <ComboboxItemLabel className="flex-1">{content}</ComboboxItemLabel>
      ) : (
        content
      )}
      {checkmark === "before" && iconElement}
      {checkmark === "after" && check}
    </ak.ComboboxItem>
  );
}

export interface ComboboxItemCheckProps
  extends ak.ComboboxItemCheckProps, VariantProps<typeof comboboxItemCheck> {}

/**
 * A selection checkmark that keeps its space when unselected so item labels
 * stay aligned. Render it inside a `ComboboxItem`.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple">
 *     <ComboboxItemCheck />
 *     <ComboboxItemLabel>Apple</ComboboxItemLabel>
 *   </ComboboxItem>
 * </Combobox>
 */
export function ComboboxItemCheck({
  checked,
  "aria-hidden": ariaHidden = true,
  ...props
}: ComboboxItemCheckProps) {
  // The item gives the state, so only take the store out of the HTML props.
  const [variantProps, , rest] = splitProps(props, comboboxItemCheck, ["store"]);
  return (
    <ak.ComboboxItemSelected>
      {(selected) => (
        <ak.Role.span aria-hidden={ariaHidden} {...comboboxItemCheck.jsx(variantProps)} {...rest}>
          {(checked ?? selected) ? rest.children || <CheckIcon /> : null}
        </ak.Role.span>
      )}
    </ak.ComboboxItemSelected>
  );
}

export interface ComboboxEmptyProps
  extends ak.RoleProps<"div">, VariantProps<typeof comboboxEmpty> {}

/**
 * Displays an empty-state message. Render it when filtering leaves no
 * suggestions, beside `ComboboxList` so it is outside the options. Defaults to
 * "No results found" when children are omitted.
 *
 * For announcements, keep a separate status region mounted outside the popover
 * and update its text when the matches change. A status mounted only with the
 * empty state can be silent. Hide the visual message from screen readers when
 * the separate region supplies its text.
 * @example
 * import { useState } from "react";
 *
 * function Example() {
 *   const [inputValue, setInputValue] = useState("");
 *   const matches = ["Apple", "Orange"].filter((fruit) =>
 *     fruit.toLowerCase().includes(inputValue.toLowerCase()),
 *   );
 *   const empty = matches.length === 0;
 *   return (
 *     <>
 *       <Combobox
 *         label="Fruit"
 *         inputValue={inputValue}
 *         setInputValue={setInputValue}
 *         popover={{ "aria-label": "Fruit suggestions" }}
 *       >
 *         <ComboboxList aria-label="Suggestions">
 *           {matches.map((fruit) => <ComboboxItem key={fruit} value={fruit} />)}
 *         </ComboboxList>
 *         {empty && <ComboboxEmpty aria-hidden />}
 *       </Combobox>
 *       <div role="status" className="sr-only">
 *         {empty ? "No results found" : `${matches.length} results found`}
 *       </div>
 *     </>
 *   );
 * }
 */
export function ComboboxEmpty(props: ComboboxEmptyProps) {
  const [variantProps, rest] = splitProps(props, comboboxEmpty);
  return (
    <ak.Role.div {...comboboxEmpty.jsx(variantProps)} {...rest}>
      {rest.children ?? "No results found"}
    </ak.Role.div>
  );
}

export interface ComboboxItemContentProps
  extends ak.RoleProps<"span">, VariantProps<typeof comboboxItemContent> {}

/**
 * Stacks a suggestion's label and description.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple">
 *     <ComboboxItemContent>
 *       <ComboboxItemLabel>Apple</ComboboxItemLabel>
 *       <ComboboxItemDescription>Sweet and crisp</ComboboxItemDescription>
 *     </ComboboxItemContent>
 *   </ComboboxItem>
 * </Combobox>
 */
export function ComboboxItemContent(props: ComboboxItemContentProps) {
  const [variantProps, rest] = splitProps(props, comboboxItemContent);
  return <ak.Role.span {...comboboxItemContent.jsx(variantProps)} {...rest} />;
}

export interface ComboboxItemDescriptionProps
  extends ak.RoleProps<"span">, VariantProps<typeof comboboxItemDescription> {}

/**
 * Secondary text below a suggestion's label.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple">
 *     <ComboboxItemContent>
 *       <ComboboxItemLabel>Apple</ComboboxItemLabel>
 *       <ComboboxItemDescription>Sweet and crisp</ComboboxItemDescription>
 *     </ComboboxItemContent>
 *   </ComboboxItem>
 * </Combobox>
 */
export function ComboboxItemDescription(props: ComboboxItemDescriptionProps) {
  const [variantProps, rest] = splitProps(props, comboboxItemDescription);
  return <ak.Role.span {...comboboxItemDescription.jsx(variantProps)} {...rest} />;
}

export interface ComboboxItemLabelProps
  extends ak.RoleProps<"span">, VariantProps<typeof comboboxItemLabel> {}

/**
 * The main text of a suggestion.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple">
 *     <ComboboxItemLabel>Apple</ComboboxItemLabel>
 *   </ComboboxItem>
 * </Combobox>
 */
export function ComboboxItemLabel(props: ComboboxItemLabelProps) {
  const [variantProps, rest] = splitProps(props, comboboxItemLabel);
  return <ak.Role.span {...comboboxItemLabel.jsx(variantProps)} {...rest} />;
}

export interface ComboboxItemSlotProps
  extends ak.RoleProps<"span">, VariantProps<typeof comboboxItemSlot> {}

/**
 * An icon or other content beside a suggestion's label.
 * @example
 * <Combobox label="Fruit">
 *   <ComboboxItem value="Apple">
 *     <ComboboxItemSlot aria-hidden>★</ComboboxItemSlot>
 *     <ComboboxItemLabel>Apple</ComboboxItemLabel>
 *   </ComboboxItem>
 * </Combobox>
 */
export function ComboboxItemSlot(props: ComboboxItemSlotProps) {
  const [variantProps, rest] = splitProps(props, comboboxItemSlot);
  return <ak.Role.span {...comboboxItemSlot.jsx(variantProps)} {...rest} />;
}

export interface ComboboxSelectedValueProps extends ak.ComboboxSelectedValueProps {}

/**
 * Joins several values with commas because React renders adjacent strings
 * without separators.
 */
function joinSelectedValue(value: string | readonly string[]) {
  if (typeof value === "string") {
    return value;
  }
  return value.join(", ");
}

/**
 * Renders the selected value. When several items are selected, it joins their
 * values with a comma. Pass a function as children to render them differently.
 * @example
 * <ComboboxProvider defaultSelectedValue="Apple">
 *   <p>Selected fruit: <ComboboxSelectedValue /></p>
 * </ComboboxProvider>
 */
export function ComboboxSelectedValue({
  children = joinSelectedValue,
  ...props
}: ComboboxSelectedValueProps) {
  return <ak.ComboboxSelectedValue {...props}>{children}</ak.ComboboxSelectedValue>;
}

export interface ComboboxSelectLabelProps
  extends ak.ComboboxSelectLabelProps, VariantProps<typeof comboboxSelectLabel> {}

/**
 * A visible label for a combobox select button.
 * @example
 * <ComboboxProvider>
 *   <ComboboxField>
 *     <ComboboxSelectLabel>Fruit</ComboboxSelectLabel>
 *     <ComboboxSelect />
 *   </ComboboxField>
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 */
export function ComboboxSelectLabel(props: ComboboxSelectLabelProps) {
  const [variantProps, rest] = splitProps(props, comboboxSelectLabel);
  return <ak.ComboboxSelectLabel {...comboboxSelectLabel.jsx(variantProps)} {...rest} />;
}

export interface ComboboxSelectProps
  extends ak.ComboboxSelectProps, VariantProps<typeof comboboxSelect> {
  /**
   * Icon beside the display value, opposite the chevron when one is shown.
   * Renders before the value when `chevron` is `false`.
   */
  icon?: React.ReactNode;
  /**
   * Places the chevron before or after the display value. Defaults to `after`.
   * Set `false` to hide it.
   */
  chevron?: "before" | "after" | false;
  /**
   * Content shown in place of the selected value. Takes precedence over
   * children and `placeholder`.
   */
  displayValue?: React.ReactNode;
  /**
   * Prompt to show with placeholder ink when the selection is empty. Set the
   * provider's `defaultSelectedValue=""` or control its `selectedValue` to
   * start empty; otherwise, the store selects the first item. Custom
   * `displayValue` or `children` take precedence.
   */
  placeholder?: React.ReactNode;
}

/**
 * A button that shows the selected value and opens the suggestion list. It
 * looks like a `Button` by default, such as for a filter in a toolbar. In a
 * `ComboboxField`, it looks like a text field, with the invalid and disabled
 * styles of an `Input`. Set `$kind="field"` for that look without a
 * `ComboboxField`, or `$kind="flat"` for the button look in one. A select with
 * a color or `"transparent"` in `$layer` always keeps the button look.
 * @example
 * <ComboboxProvider defaultSelectedValue="Apple">
 *   <ComboboxSelect aria-label="Fruit" />
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *     <ComboboxItem value="Orange" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 * @example
 * <ComboboxProvider defaultSelectedValue="Apple">
 *   <ComboboxSelectLabel>Fruit</ComboboxSelectLabel>
 *   <ComboboxSelect $kind="field" />
 *   <ComboboxPopover>
 *     <ComboboxItem value="Apple" />
 *     <ComboboxItem value="Orange" />
 *   </ComboboxPopover>
 * </ComboboxProvider>
 */
export function ComboboxSelect({
  icon,
  chevron = "after",
  displayValue,
  placeholder,
  ...props
}: ComboboxSelectProps) {
  const inField = React.useContext(ComboboxFieldContext);
  const [variantProps, rest] = splitProps(props, comboboxSelect);
  const arrow = chevron !== false && <ComboboxSelectArrow $mx="closeGap" />;
  const iconElement = isRenderable(icon) && <ComboboxItemSlot>{icon}</ComboboxItemSlot>;
  return (
    <ak.ComboboxSelect
      {...comboboxSelect.jsx({
        ...variantProps,
        $kind: variantProps.$kind ?? (inField ? "field" : undefined),
        $disabled: variantProps.$disabled ?? rest.disabled,
      })}
      {...rest}
    >
      {chevron === "before" && arrow}
      {chevron !== "before" && iconElement}
      {/* An empty label still fills the row. Cancel its gap to center the arrow
          unless a preceding arrow already closed it. */}
      <ComboboxItemLabel
        className={cx("flex-1 text-start", chevron !== "before" && "empty:-me-(--gap)!")}
      >
        {isRenderable(displayValue) ? (
          displayValue
        ) : isRenderable(rest.children) ? (
          rest.children
        ) : (
          <ComboboxSelectedValue>
            {(value) =>
              value.length || !isRenderable(placeholder) ? (
                joinSelectedValue(value)
              ) : (
                <span {...comboboxSelectPlaceholder.jsx()}>{placeholder}</span>
              )
            }
          </ComboboxSelectedValue>
        )}
      </ComboboxItemLabel>
      {chevron === "before" && iconElement}
      {chevron === "after" && arrow}
    </ak.ComboboxSelect>
  );
}

export interface ComboboxSelectArrowProps
  extends ak.ComboboxSelectArrowProps, VariantProps<typeof comboboxSelectArrow> {}

/**
 * A decorative arrow for a combobox select button. `ComboboxSelect` renders it
 * automatically; use the `chevron` prop to move or remove it.
 */
export function ComboboxSelectArrow(props: ComboboxSelectArrowProps) {
  const [variantProps, rest] = splitProps(props, comboboxSelectArrow);
  const styleProps = comboboxSelectArrow.jsx(variantProps);
  return (
    <ak.ComboboxSelectArrow
      {...styleProps}
      {...rest}
      style={{ width: undefined, height: undefined, ...styleProps.style }}
    />
  );
}

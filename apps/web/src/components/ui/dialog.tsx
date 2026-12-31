import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, cx, splitProps } from "clava";
import { XIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { button, ButtonSlot } from "./button.tsx";
import { popover, popoverDescription, popoverDismiss, popoverScroller } from "./popover.tsx";
import {
  getGapYClass,
  hasSlotSurface,
  slotFrame,
  slotFrameContent,
  slotFrameSlot,
} from "./slot-frame.tsx";
import { text } from "./text.tsx";
import type { GapValue } from "./ui.ts";
import { getSpacingValue, hasContent } from "./ui.ts";

const sheetClass = cx("ui-dialog-fixed-height ui-dialog--sheet");

/**
 * A centered dialog constrained to the viewport, with the `2xl` corners of a
 * popover.
 */
export const dialog = cv({
  extend: [popover],
  class: [
    "ui-dialog",
    // Use classes to keep backdrop colors in Tailwind order with other backdrop
    // utilities.
    "ui-backdrop:bg-(--ak-layer)/10 ak-dark:ui-backdrop:bg-(--ak-layer)/30",
    "ui-backdrop:backdrop-blur-xs",
  ],
  variants: {
    /**
     * Where the dialog sits in the viewport, inside its insets. `start` and
     * `end` make a side sheet: it takes the full height at that side, with a
     * smaller inset, and it slides in from that side. An edge or a corner suits
     * a non-modal dialog, which leaves the page in view.
     */
    $placement: {
      center: "m-auto",
      start: ["ui-dialog--placement-start", sheetClass],
      end: ["ui-dialog--placement-end", sheetClass],
      top: "ui-dialog--placement-top",
      bottom: "ui-dialog--placement-bottom",
      "top-start": "ui-dialog--placement-top-start",
      "top-end": "ui-dialog--placement-top-end",
      "bottom-start": "ui-dialog--placement-bottom-start",
      "bottom-end": "ui-dialog--placement-bottom-end",
    },
    /**
     * Sets the maximum width. The dialog takes this width when the viewport has
     * room for it. Numbers scale the spacing token, so `100`, the default, is
     * `25rem` in 16px text. Strings are CSS lengths.
     */
    $maxWidth(value?: string | number) {
      if (value == null) return;
      return { style: { "--dialog-max-width": getSpacingValue(value) } };
    },
    /**
     * Sets a height that doesn't follow the content, such as for a dialog that
     * changes its content but not its size. The maximum height still applies.
     * Numbers scale the spacing token; strings are CSS lengths. The dialog is
     * then a flex column, so a `DialogScroller` fills it. By default, the
     * dialog fits its content.
     */
    $height(value?: string | number) {
      if (value == null) return;
      return {
        class: "ui-dialog-fixed-height",
        style: { "--dialog-height": getSpacingValue(value) },
      };
    },
  },
  defaultVariants: {
    $placement: "center",
  },
});

/** A button that opens a dialog. */
export const dialogDisclosure = cv({
  extend: [button],
});

/** Button styles for a dialog dismiss control. */
export const dialogDismiss = popoverDismiss;

const CLOSE_PULL = "calc(var(--ak-frame-padding,0px)*-1)";

/**
 * A quiet icon button that closes a dialog, such as at the end of a
 * `DialogHeader`. Without a surface, it takes a negative margin as large as its
 * padding, so its layout box is one text row and its icon lines up with the
 * content of the dialog. Its hover surface then takes the room around it, and
 * in a corner, the surface is concentric with the corner of the dialog. A
 * button with a fill or a border keeps its margin.
 */
export const dialogClose = cv({
  extend: [dialogDismiss],
  class: "flex-none",
  defaultVariants: {
    $ink: 60,
    $m(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (hasSlotSurface(variants)) return defaultValue;
      return CLOSE_PULL;
    },
  },
  refine({ variants, addClass }) {
    if (variants.$m !== CLOSE_PULL) return;
    // The extra class beats the frame margin. Keep hover clear of the title
    // and, in top-aligned headers, the content below. Bars keep both block
    // margins for centering.
    addClass("[&.ak-frame]:ms-0 [.ui-dialog-header>&.ak-frame]:mbe-0");
  },
});

/**
 * A row at the top of a dialog for its title, its description, and a
 * `DialogClose` button. It lays out its parts like a slot frame without
 * padding: an icon in a `DialogHeaderSlot` starts at the content edge of the
 * dialog, and the slots and the close button line up with the first text row.
 * It doesn't open a frame of its own, so its parts take their corners from the
 * dialog.
 */
export const dialogHeader = cv({
  extend: [slotFrame],
  class: "ui-dialog-header items-start",
  variants: {
    /**
     * Sets the vertical gap between the title and the description in a
     * `DialogHeaderContent`. `auto`, the default, and `true` are half the gap
     * of the header, so a large title stays apart from the smaller description.
     * Other values work as in the slot frame `$gapY`.
     */
    $gapY(value?: GapValue) {
      // Replace the inherited gap variant instead of adding a competing
      // --gap-y.
      return getGapYClass(value, "[--gap-y:calc(var(--gap)/2)] gap-y-(--gap-y)");
    },
  },
  defaultVariants: {
    $p: "none",
    $gap: "xl",
    $frame: false,
  },
});

/**
 * An icon, avatar, or picture beside the title of a dialog. Set `$rowSpan` to
 * `2` to span the title and the first line of the description.
 */
export const dialogHeaderSlot = cv({
  extend: [slotFrameSlot],
  defaultVariants: {
    // The padded slot sits too far from the dialog corner to round
    // concentrically.
    $rounded: "lg",
  },
});

/**
 * The title and the description of a dialog header. It fills the free space in
 * the row, so a `DialogClose` after it sits at the end, and it spaces the title
 * and the description with the gaps of the `DialogHeader`.
 */
export const dialogHeaderContent = cv({
  extend: [slotFrameContent],
});

/**
 * A scrollable dialog region that keeps rounded corners. It covers the padding
 * of the dialog and fills the free height of a dialog with a flex column
 * layout, such as one with `$height` or a side sheet. In those dialogs, it is
 * also a size container, so a sticky shell sidebar inside it fits its height,
 * not the height of the window.
 */
export const dialogScroller = cv({
  extend: [popoverScroller],
  class: "ui-dialog-scroller",
});

/**
 * A semibold heading for a dialog. `$size` sets its font size, `lg` by default,
 * such as `md` for a compact header or `xl` for a large dialog.
 */
export const dialogHeading = cv({
  extend: [text],
  class: "font-semibold",
  defaultVariants: {
    $size: "lg",
    $leading: "tight",
  },
});

/**
 * Secondary text for a dialog description. `$size` sets its font size, `0.875`
 * of the dialog text by default, so it reads as secondary under the heading.
 */
export const dialogDescription = cv({
  extend: [popoverDescription, text],
  defaultVariants: {
    $size: 0.875,
  },
});

export interface DialogProviderProps extends ak.DialogProviderProps {}

/**
 * Shares open state between a dialog and its disclosure button.
 * @example
 * <DialogProvider>
 *   <DialogDisclosure>View details</DialogDisclosure>
 *   <Dialog aria-label="Project details">
 *     <p>The project is ready.</p>
 *     <DialogDismiss>Close</DialogDismiss>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogProvider(props: DialogProviderProps) {
  return <ak.DialogProvider {...props} />;
}

export interface DialogDisclosureProps
  extends ak.DialogDisclosureProps, VariantProps<typeof dialogDisclosure> {}

/**
 * Renders a button that opens or closes its dialog.
 * @example
 * <DialogProvider>
 *   <DialogDisclosure>View details</DialogDisclosure>
 *   <Dialog aria-label="Project details">
 *     <p>The project is ready.</p>
 *     <DialogDismiss>Close</DialogDismiss>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogDisclosure(props: DialogDisclosureProps) {
  const [variantProps, rest] = splitProps(props, dialogDisclosure);
  return <ak.DialogDisclosure {...dialogDisclosure.jsx(variantProps)} {...rest} />;
}

export interface DialogProps extends ak.DialogProps, VariantProps<typeof dialog> {}

/**
 * Renders a modal dialog with focus management. By default, it's in a portal
 * outside a `Shell`, so it doesn't take the text size of the shell. Set the
 * size on the dialog, such as with `className="text-sm"`. A closed dialog keeps
 * its elements in the page, so set `unmountOnHide` when it holds much content.
 * @example
 * <DialogProvider>
 *   <DialogDisclosure>View details</DialogDisclosure>
 *   <Dialog aria-label="Project details">
 *     <p>The project is ready.</p>
 *     <DialogDismiss>Close</DialogDismiss>
 *   </Dialog>
 * </DialogProvider>
 */
export function Dialog(props: DialogProps) {
  const [variantProps, rest] = splitProps(props, dialog);
  return <ak.Dialog {...dialog.jsx(variantProps)} {...rest} />;
}

export interface DialogHeadingProps
  extends ak.DialogHeadingProps, VariantProps<typeof dialogHeading> {}

/**
 * Renders a heading that gives its dialog an accessible name.
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog>
 *     <DialogHeading>Project details</DialogHeading>
 *     <p>The project is ready.</p>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogHeading(props: DialogHeadingProps) {
  const [variantProps, rest] = splitProps(props, dialogHeading);
  return <ak.DialogHeading {...dialogHeading.jsx(variantProps)} {...rest} />;
}

export interface DialogDescriptionProps
  extends ak.DialogDescriptionProps, VariantProps<typeof dialogDescription> {}

/**
 * Renders text that describes its dialog to assistive technology.
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog aria-label="Archive project">
 *     <DialogDescription>You can restore it later.</DialogDescription>
 *     <DialogDismiss>Cancel</DialogDismiss>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogDescription(props: DialogDescriptionProps) {
  const [variantProps, rest] = splitProps(props, dialogDescription);
  return <ak.DialogDescription {...dialogDescription.jsx(variantProps)} {...rest} />;
}

export interface DialogDismissProps
  extends ak.DialogDismissProps, VariantProps<typeof dialogDismiss> {}

/**
 * Renders a button that closes its dialog. Without children, it shows an icon
 * in a square button named "Dismiss popup".
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog aria-label="Project details">
 *     <DialogDismiss />
 *     <p>The project is ready.</p>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogDismiss({ children, ...props }: DialogDismissProps) {
  const [variantProps, rest] = splitProps(props, dialogDismiss);
  // For empty children, use a slot to keep the button square. The decorative
  // icon can't name the button, so provide a fallback label.
  const iconOnly = !hasContent(children);
  const fallbackLabel = iconOnly ? "Dismiss popup" : undefined;
  return (
    <ak.DialogDismiss
      {...dialogDismiss.jsx(variantProps)}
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
    </ak.DialogDismiss>
  );
}

export interface DialogCloseProps extends ak.DialogDismissProps, VariantProps<typeof dialogClose> {}

/**
 * Renders an icon button that closes its dialog, named "Dismiss popup". Without
 * a surface, its hover surface takes the room around the icon, so the icon
 * lines up with the content of the dialog. Put it at the end of a
 * `DialogHeader`.
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog>
 *     <DialogHeader>
 *       <DialogHeaderContent>
 *         <DialogHeading>Project details</DialogHeading>
 *       </DialogHeaderContent>
 *       <DialogClose />
 *     </DialogHeader>
 *     <p>The project is ready.</p>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogClose({ children, ...props }: DialogCloseProps) {
  const [variantProps, rest] = splitProps(props, dialogClose);
  // Empty children, such as an optional icon that is null, render the default
  // icon too, so the button keeps a name.
  const defaultIcon = !hasContent(children);
  const fallbackLabel = defaultIcon ? "Dismiss popup" : undefined;
  return (
    <ak.DialogDismiss
      {...dialogClose.jsx(variantProps)}
      {...rest}
      // Preserve the fallback when the caller passes undefined.
      aria-label={rest["aria-label"] ?? fallbackLabel}
    >
      <ButtonSlot>{defaultIcon ? <XIcon /> : children}</ButtonSlot>
    </ak.DialogDismiss>
  );
}

export interface DialogHeaderProps extends ak.RoleProps<"div">, VariantProps<typeof dialogHeader> {}

/**
 * Renders a row for the title, the description, and the close button of a
 * dialog. Put the heading and the description in a `DialogHeaderContent`, an
 * icon before it in a `DialogHeaderSlot`, and a `DialogClose` after it.
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog>
 *     <DialogHeader>
 *       <DialogHeaderContent>
 *         <DialogHeading>Project details</DialogHeading>
 *         <DialogDescription>The project is ready.</DialogDescription>
 *       </DialogHeaderContent>
 *       <DialogClose />
 *     </DialogHeader>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogHeader(props: DialogHeaderProps) {
  const [variantProps, rest] = splitProps(props, dialogHeader);
  return <ak.Role.div {...dialogHeader.jsx(variantProps)} {...rest} />;
}

export interface DialogHeaderSlotProps
  extends ak.RoleProps<"div">, VariantProps<typeof dialogHeaderSlot> {}

/**
 * Renders an icon, an avatar, or a picture beside the title of a dialog, in a
 * `DialogHeader`.
 * @example
 * <DialogHeader>
 *   <DialogHeaderSlot $layer="brand" $size="xl" $rowSpan={2}>
 *     <UserPlusIcon />
 *   </DialogHeaderSlot>
 *   <DialogHeaderContent>
 *     <DialogHeading>Invite people</DialogHeading>
 *     <DialogDescription>They can see every project.</DialogDescription>
 *   </DialogHeaderContent>
 * </DialogHeader>
 */
export function DialogHeaderSlot(props: DialogHeaderSlotProps) {
  const [variantProps, rest] = splitProps(props, dialogHeaderSlot);
  return <ak.Role.div {...dialogHeaderSlot.jsx(variantProps)} {...rest} />;
}

export interface DialogHeaderContentProps
  extends ak.RoleProps<"div">, VariantProps<typeof dialogHeaderContent> {}

/**
 * Renders the heading and the description of a dialog in a `DialogHeader`.
 * @example
 * <DialogHeader>
 *   <DialogHeaderContent>
 *     <DialogHeading>Project details</DialogHeading>
 *     <DialogDescription>The project is ready.</DialogDescription>
 *   </DialogHeaderContent>
 *   <DialogClose />
 * </DialogHeader>
 */
export function DialogHeaderContent(props: DialogHeaderContentProps) {
  const [variantProps, rest] = splitProps(props, dialogHeaderContent);
  return <ak.Role.div {...dialogHeaderContent.jsx(variantProps)} {...rest} />;
}

export interface DialogScrollerProps
  extends ComponentProps<"div">, VariantProps<typeof dialogScroller> {}

/**
 * Renders a scrollable viewport for long dialog content. Give the dialog a flex
 * column layout so the viewport can shrink within its maximum height.
 * @example
 * <DialogProvider defaultOpen>
 *   <Dialog aria-label="Terms" className="flex flex-col">
 *     <DialogScroller>
 *       <p>Read the terms before you continue.</p>
 *     </DialogScroller>
 *     <DialogDismiss>Close</DialogDismiss>
 *   </Dialog>
 * </DialogProvider>
 */
export function DialogScroller(props: DialogScrollerProps) {
  const [variantProps, rest] = splitProps(props, dialogScroller);
  return <div {...dialogScroller.jsx(variantProps)} {...rest} />;
}

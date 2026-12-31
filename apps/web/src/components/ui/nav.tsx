import * as ak from "@ariakit/react";
import { useHydrationEffect, useMergeRefs, useSafeLayoutEffect } from "@ariakit/react-utils";
import { getActiveElement, getDocument, getWindow, isNode } from "@ariakit/utils";
import type { VariantProps } from "clava";
import { cv, cx, splitProps } from "clava";
import * as React from "react";
import type { ButtonProps } from "./button.tsx";
import {
  Button,
  button,
  buttonContent,
  buttonDescription,
  buttonLabel,
  buttonSlot,
} from "./button.tsx";
import type { CarouselButtonRender } from "./carousel.tsx";
import { Carousel, CarouselScroller, carouselScrollerBase } from "./carousel.tsx";
import type { BarOffset } from "./control.ts";
import {
  controlBarBase,
  getBarOffset,
  getNamedBarOffsetClass,
  isNamedBarOffset,
} from "./control.ts";
import type {
  DisclosureButtonProps,
  DisclosureContentBodyProps,
  DisclosureContentProps,
  DisclosureProps,
} from "./disclosure.tsx";
import {
  Disclosure,
  disclosure,
  DisclosureButton,
  disclosureButton,
  DisclosureButtonLabel,
  DisclosureContent,
  DisclosureContentBody,
  disclosureContentBody,
  disclosureGroup,
} from "./disclosure.tsx";
import { hasEdgeColor } from "./edge.ts";
import type { FrameRoundedValue } from "./frame.tsx";
import { frame, frameBase, getFrameRoundedClass } from "./frame.tsx";
import {
  DescriptionContext,
  LandmarkContext,
  useDescription,
  useDescriptionRegistry,
  useNestedLandmarks,
} from "./hooks.ts";
import { getListGapStyle, list, listGuide, listItemMarker, listMarkerClasses } from "./list.tsx";
import { carouselFrameClass, segmentGroup } from "./segment.ts";
import type { SlotSize } from "./slot-frame.tsx";
import { slotSizeClasses } from "./slot-frame.tsx";
import { textFrame } from "./text-frame.tsx";
import { text } from "./text.tsx";
import type { GapValue } from "./ui.ts";
import {
  appendOptionalChild,
  createOptionalRender,
  createRender,
  getContextSpacingValue,
  getEmPaddingValue,
  getEmSpacingValue,
  getGapLength,
  getRenderProps,
  isAutoGap,
  isRenderable,
} from "./ui.ts";

/**
 * Checks the origin and path, ignoring trailing slashes. The destination's hash
 * and search must match only when specified.
 */
function isCurrentPage(currentUrl?: string | URL, href?: string | URL): boolean {
  if (!href) return false;
  if (!currentUrl) return false;
  // Anchor relative URLs to a reserved host that real destinations cannot
  // match. Destinations that target this sentinel host are unsupported.
  const base = new URL(currentUrl, "https://_.invalid");
  let dest: URL;
  try {
    dest = new URL(href, base);
  } catch {
    return false;
  }
  if (dest.origin !== base.origin) return false;
  const basePathname = base.pathname.replace(/\/$/, "");
  const destPathname = dest.pathname.replace(/\/$/, "");
  if (destPathname !== basePathname) return false;
  if (dest.hash && dest.hash !== base.hash) return false;
  base.searchParams.sort();
  dest.searchParams.sort();
  if (dest.search && dest.search !== base.search) return false;
  return true;
}

/**
 * Whether the element has a box. An element with `display: none`, or inside
 * one, has none.
 */
function isVisible(element: Element) {
  return element.getClientRects().length > 0;
}

/**
 * Whether the element can scroll its content up and down.
 */
function isScrollContainer(element: Element) {
  const { overflowY } = getWindow(element).getComputedStyle(element);
  if (!/auto|scroll|overlay/.test(overflowY)) return false;
  // A container that clips another axis also computes a scrollable value here,
  // but only one with overflowing content moves it.
  return element.scrollHeight > element.clientHeight + 1;
}

/**
 * Resolves percentage scroll padding against the container height and scales
 * fixed lengths by the element's zoom.
 */
function getScrollPadding(value: string, height: number, zoom = 1) {
  if (value.endsWith("%")) {
    return (Number.parseFloat(value) / 100) * height;
  }
  return (Number.parseFloat(value) || 0) * zoom;
}

/** Checks whether a value is a named slot size. */
function isSlotSize(value: unknown): value is SlotSize {
  if (typeof value !== "string") return false;
  return Object.hasOwn(slotSizeClasses, value);
}

/**
 * Resolves a named slot size so extenders can preserve named values when
 * replacing `$size`.
 */
function getSlotSizeClass(value: unknown) {
  if (!isSlotSize(value)) return;
  return slotSizeClasses[value];
}

function getNavBarWidthStyle(value?: number | (string & {})) {
  if (value == null) return;
  const width = typeof value === "number" ? `${value}px` : value;
  return { style: { "--bar-width": width } };
}

/**
 * The space between the rows of a navigation. A navigation always sets it,
 * because its rows have their own surfaces, so it derives none from a base gap.
 * Segments keep the same space between them as around them, as in a control
 * group.
 */
function getNavGap(variants: { $kind?: unknown; $p?: unknown }) {
  if (variants.$kind !== "segmented") return 1;
  // A navigation has no joined corners, so its cells can't touch.
  if (variants.$p === "none") return 1;
  return "var(--ak-frame-padding)";
}

/**
 * A navigation region: a list whose rows are links, with groups and current-row
 * bars. Like a list, `$itemPadding` sets the padding of its rows, `$gap` sets
 * the space between them, and `$layout` sets their direction. The pointer in
 * the space between two rows is on the row after it, and the pointer outside
 * the round corners of a row is on that row, so the hover state stays on from
 * one row to the next, and a click there reaches that row. A small default
 * padding keeps `edge` and `halfway` bars outside their rows. With `$cover`, it
 * takes the parent's padding instead, such as in a shell sidebar.
 *
 * The links can have the markers and the guide of a list. `$marker` sets the
 * marker of the top-level links: `counter` for numbers, which `$ordered` also
 * sets, `bullet` for dots, or `circle` for dots without fill, which the guide
 * reaches with no gap. It defaults to `none`. `$markerSize` sets the size of
 * the numbers, and `$bulletSize` the size of the dots. `$guide` joins the links
 * with a guide that bends into nested lists, and `$indent` sets how far the
 * links of a nested list move in, which is also the width of a bend. The indent
 * and the bends stop at the third level. The markers and the guide sit in a
 * gutter before the links, so the surface of a link doesn't cover them. They
 * need a vertical navigation, and they don't join the rows of a disclosure.
 *
 * With `$guide="tree"`, there is no gutter and there are no markers. The
 * surface of each link has the full width, and only its content moves in, after
 * one line for each level above it.
 *
 * With another guide, the default bar draws over the guide, and CSS shows it
 * along each current link. A style component can also measure the links and set
 * one range on all of them: `--nav-bar-start` and `--nav-bar-end` on each bar
 * and marker, in pixels from the top of this element. `Nav` covers the current
 * link in this way, so the bar glides along the guide to the next current link.
 * The table of contents covers the links of the sections on screen.
 */
export const nav = cv({
  extend: [list, frame, segmentGroup],
  class: [
    "ui-nav ui-nav-bar-size",
    // Keep system colors as classes so forced colors override caller styles for
    // the guide, surface and bar.
    "forced-colors:[--nav-guide-color:GrayText]",
    "forced-colors:[--nav-surface-color:Canvas]",
    "forced-colors:[--nav-bar-color:CanvasText]",
  ],
  variants: {
    /**
     * Sets the space between two rows, like the list `$gap`. Nested lists
     * inherit it. Numbers scale the spacing token.
     */
    // The frame `$gap` sets the gap of this element only. The rows of nested
    // lists and the hit areas read the list gap, so it stays the input.
    $gap(value?: GapValue) {
      return getListGapStyle(value);
    },
    /**
     * Sets the look of the guide along the links: `smooth` bends into nested
     * lists with curves, `diagonal` with slanted lines, `rail` keeps one
     * straight line for all levels, and `false` shows no guide. Defaults to
     * `false`.
     *
     * `tree` shows the links like the rows of a file tree. The surface of a
     * nested link has the full width, only its content moves in, and it has one
     * line for each level above it. Each line starts under the icon of the row
     * that holds the list, and takes the edge color of the navigation. There is
     * no room for markers, so `$marker` and `$ordered` draw none. Put an icon
     * or a number in a slot of the link instead. A bar stays straight, before
     * the links. With `tree`, set `$indent` to a number or a length. Lists and
     * links measure a percentage against different widths, so their edges don't
     * line up. Inside an inline-size container, a container unit, such as
     * `10cqi`, follows its width.
     */
    $guide(value?: "smooth" | "diagonal" | "rail" | "tree" | false) {
      // Navigation guides always have a shape. Pieces inherit flags for bending
      // between levels and for straight or curved bends. The list flag centers
      // dots.
      if (value === "smooth") {
        return "[--list-guide:1] [--nav-guide-bends:1] [--guide-curve:1]";
      }
      if (value === "diagonal") {
        return "[--list-guide:1] [--nav-guide-bends:1] [--guide-curve:0]";
      }
      if (value === "tree") {
        return "ui-nav--guide-tree [--list-guide:1] [--nav-guide-bends:0] [--guide-curve:1]";
      }
      if (value !== "rail") return "[--list-guide:0]";
      return cx(
        "[--list-guide:1] [--nav-guide-bends:0] [--guide-curve:1]",
        // Numbers of a nested list stay on the guide of the outermost list, so
        // that list needs the gutter of an ordered navigation.
        "[&:has(.ui-nav-list--marker-counter)]:[--nav-gutter:calc(var(--nav-guide-offset)+var(--nav-number-reach))]",
      );
    },
    /**
     * Arranges top-level links in a column (`vertical`) or one scrolling row
     * (`horizontal`). Groups and disclosures keep their own vertical layout. A
     * row hides its scrollbar, and as the viewport of a `carousel`, it fades
     * the links at each end while more links lie that way. Defaults to
     * `vertical`.
     */
    $layout: {
      vertical: "ui-vertical ui-nav--layout-vertical",
      horizontal: [
        "ui-nav--layout-horizontal",
        // This class overrides the `ui-segment-group` overflow so bars
        // outside the padding can't cause vertical scrolling.
        "overflow-y-hidden",
        carouselFrameClass,
      ],
    },
    /**
     * Fits a vertical navigation to the height of a flex column parent, such as
     * a `ShellSidebarBody`, and lets a child with its own `$fill`, such as a
     * `NavDisclosureGroup`, take the height left by the other rows.
     */
    $fill: "ui-nav--fill",
    /**
     * Draws a line in the edge color on the side that the same `$side` of a bar
     * names. `end`, which `true` also sets, draws it below a horizontal
     * navigation and after a vertical one, and `start` draws it above or before
     * it. `edge` bars on that side cover the line. The corners on that side
     * turn square, so the line stays straight to its ends, and the other
     * corners keep the radius that the links stay concentric with. A horizontal
     * navigation draws the line on the root of its carousel, so the line runs
     * under the scroll buttons and doesn't fade with the links. A shell header,
     * and a shell sidebar body that the navigation covers, already draw an edge
     * that `edge` bars cover, so leave the line off there. The line would lie
     * just inside that edge, so both would show, and the bars would cover the
     * line and not the edge. Use it instead of a border class, such as
     * `border-b`, which keeps the rounded corners and stops the bars above the
     * line.
     */
    $divider: {
      true: "ui-nav--divider-end",
      start: "ui-nav--divider-start",
      end: "ui-nav--divider-end",
    },
    /**
     * Sets the radius of the links directly in the navigation, from a named
     * step, CSS length, or expression. With `$innerRounded`, which is on by
     * default, the navigation adds its padding and border to it, so the links
     * keep it at any padding. With `$innerRounded={false}`, it is the radius of
     * the navigation itself. Defaults to `lg`, the radius of an option.
     */
    $rounded(value?: FrameRoundedValue | (string & {})) {
      return getFrameRoundedClass(value);
    },
    /** Sets the space between groups. Numbers scale the spacing token. */
    $groupGap(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--nav-group-gap": getEmSpacingValue(value) },
      };
    },
    /**
     * Sets navigation slot and disclosure icon sizes, except thumbnails and
     * text. Set this on the root or an ancestor: consumers read inherited
     * values and ancestor style queries. Numbers scale the spacing token.
     */
    $slotSize(value?: string | number) {
      if (value == null) return;
      return {
        style: { "--nav-slot-size": getEmSpacingValue(value) },
      };
    },
    // Links show only numbers or dots. Keep auto to resolve the list default.
    $marker: {
      icon: null,
      box: null,
      dash: null,
    },
    /**
     * Sets the thickness of the bars of the links, and of the rings that
     * `$markerHighlight` draws. Numbers are pixels; other values are CSS
     * lengths. High contrast adds 20%, and a bar on the guide rounds to whole
     * pixels. The `$width` of a bar replaces it for that bar. Defaults to 2px,
     * or 3px on a light layer.
     */
    $barWidth: getNavBarWidthStyle,
    /**
     * Sets how a marker shows that the bar on the guide covers it. `fill` fills
     * the marker with the bar color. `ring` draws a ring in the bar color
     * outside the marker, so the bar runs through it. A circle has no gap
     * around it, so its ring covers its edge and grows out of it. `false`
     * leaves it as it is. Needs markers, a guide, and a bar. Defaults to
     * `fill`.
     */
    $markerHighlight: {
      fill: "ui-nav--marker-highlight-fill",
      ring: "ui-nav--marker-highlight-ring",
      false: "",
    },
  },
  defaultVariants: {
    $layer: "transparent",
    // The links directly in the navigation keep the lg radius of an option: the
    // navigation adds its padding and border to it.
    $rounded: "lg",
    $innerRounded: true,
    $markerHighlight: "fill",
    $marker(defaultValue) {
      // Links draw no marker. Replace only the automatic marker of a list, and
      // keep the numbers that `$ordered` picks.
      if (defaultValue !== "auto") return defaultValue;
      return "none";
    },
    $itemPadding: 2,
    // Use a function to override the list's computed guide default.
    $guide: () => false as const,
    $p(defaultValue, variants) {
      // A covering frame takes its padding from the parent.
      if (variants.$cover) return defaultValue;
      // Wider than the default bar, so edge and halfway bars stay outside their
      // rows.
      return defaultValue ?? 1;
    },
    $gap(defaultValue, variants) {
      return defaultValue ?? getNavGap(variants);
    },
  },
  refine({ variants, addClass, setVariants }) {
    // The rows and lines of a tree need a vertical navigation.
    if (variants.$guide === "tree" && variants.$layout === "horizontal") {
      setVariants({ $guide: false });
    }
    // A caller's auto gap is the gap that the navigation sets by default.
    if (isAutoGap(variants.$gap)) {
      setVariants({ $gap: getNavGap(variants) });
    }
    // Keep segmented rows inside the edge so the selected shadow doesn't cover
    // it.
    if (variants.$kind === "segmented") {
      addClass("[--nav-edge-start:0px]! [--nav-edge-end:0px]!");
    }
    const numbered = variants.$marker === "counter";
    const plain = variants.$guide === false && !numbered;
    if (plain || variants.$guide === "tree") {
      // Always set both, so a navigation in another one starts without a
      // gutter.
      addClass("[--nav-guide-offset:0px] [--nav-gutter:0px]");
      return;
    }
    // Widen the top-level gutter to fit numbers. They overlap the row start to
    // keep marker spacing constant with or without a guide.
    if (numbered) {
      addClass("ui-nav--numbers ui-nav-numbers-gutter");
      return;
    }
    addClass([
      "[--nav-guide-offset:calc(var(--spacing-em)*2)] [--nav-gutter:calc(var(--nav-guide-offset)+var(--spacing-em))]",
      // One guide runs along all groups, so an outermost list with numbers
      // widens the gutter of every list.
      "[&:has(>.ui-nav-list--marker-counter,>.ui-nav-group>.ui-nav-list--marker-counter)]:[--nav-gutter:calc(var(--nav-guide-offset)+var(--nav-number-reach))]",
    ]);
  },
});

/**
 * The grid that holds the rows of a part of a navigation, such as a group or a
 * nested list, with the gap of the navigation between them. A shrinkable track
 * lets long rows truncate or wrap instead of widening the grid.
 */
const navRowsClass = cx(
  "ui-nav-rows",
  // As a class, grid overrides the display from `proseColumn`.
  "grid",
);

/**
 * A list whose rows participate directly in the navigation layout. In a
 * `navItem`, it is a nested list, which indents its rows. The indent and the
 * bends of the guide stop at the third level, so deeper rows line up with it.
 */
export const navList = cv({
  class: "ui-nav-list",
  variants: {
    /**
     * Gives the outermost list its own box with room for the guide and the
     * markers before its rows. The style component sets it in a navigation with
     * a guide or markers, and on an outermost list with numbers. A nested list
     * keeps its indent.
     */
    $gutter: {
      true: [navRowsClass, "ps-(--nav-gutter,0px)"],
      false: "contents",
    },
    /**
     * Sets the marker on the guide at the rows of a nested list, with the names
     * of the list markers. The list flags inherit to the marker of each link,
     * so only the rows of this list show one, and a list inside it sets its
     * own. `counter` numbers the rows, and the `ordered` prop of the style
     * component also sets it and renders an ordered list. The rows stay in
     * place, so a number overlaps the start of the surface of a current row.
     * Without a guide, a nested list also makes room for its numbers. `bullet`
     * draws a dot, which needs a guide. `circle` draws a dot without fill,
     * which the guide and the bar reach with no gap. Defaults to `none`, which
     * shows no marker in a nested list and keeps the marker of the navigation
     * in the outermost list.
     */
    $marker: {
      counter: ["ui-nav-list--marker-counter", listMarkerClasses.counter],
      bullet: listMarkerClasses.bullet,
      circle: listMarkerClasses.circle,
      // A navigation with a marker shows it only at the rows of its outermost
      // list.
      none: "ui-nav-list--marker-none",
    },
  },
  defaultVariants: {
    $marker: "none",
  },
  refine({ variants, addClass }) {
    // Reserve the number gutter even when only a group's outer list is
    // numbered.
    if (!variants.$gutter) return;
    if (variants.$marker !== "counter") return;
    addClass("ui-nav-numbers-gutter");
  },
});

/** A list item that holds a link and the nested list of its rows. */
export const navItem = cv({
  class: ["ui-nav-item", navRowsClass],
  variants: {
    /**
     * Marks an item whose nested list ends with another item that holds a
     * nested list. The guide of the row after this item then bends out from two
     * levels instead of one.
     */
    $deepEnd: "ui-nav-item--deep-end",
  },
});

/**
 * A navigation group with extra space before it, after other groups or rows, at
 * the top level of the navigation or in the body of a disclosure.
 */
export const navGroup = cv({
  class: ["ui-nav-group", navRowsClass],
  variants: {
    /**
     * Draws a line in the middle of the space before the group. A group that
     * starts the navigation has no line. The line spans the navigation's
     * padding, so a `Nav` with `$cover` draws it to its container's edges. In
     * the body of a disclosure, the line spans the body padding and reaches the
     * body edges.
     */
    $divider: "ui-nav-group--divider",
    /** Sets the line style of the `$divider` line. */
    $dividerLine: {
      solid: "border-solid",
      dashed: "border-dashed",
      dotted: "border-dotted",
    },
    /**
     * Keeps the `$divider` line within the rows, so it starts and ends with the
     * row backgrounds instead of reaching the container edges.
     */
    $dividerInset: "ui-nav-group--divider-inset",
  },
});

/**
 * A group label aligned with navigation row content despite its smaller text.
 */
export const navGroupLabel = cv({
  extend: [textFrame, text],
  class: [
    // Match row padding to keep spacing below the label consistent. Smaller
    // text and the group gap above distinguish the heading.
    "ui-nav-group-label",
    "font-medium",
  ],
  variants: {
    /**
     * Shows the label in small uppercase letters with wider spacing, which sets
     * it apart from the rows more than its size and color alone.
     */
    $uppercase: {
      true: "uppercase tracking-wider text-[0.75em]",
      false: "text-[0.8125em]",
    },
    /** Disables the inherited variant; `$uppercase` sets the label size. */
    $size: null,
  },
  defaultVariants: {
    // Use lengths resolved by the navigation root, not the smaller label font.
    $p: "var(--nav-py)",
    $px: "var(--nav-px)",
    $rounded: "md",
    $ink: 60,
  },
});

/** Shared slot sizing and margins for navigation icons and boxes. */
const navSlotBase = cv({
  extend: [buttonSlot],
  variants: {
    /**
     * Sets the slot size. `auto` follows the navigation `$slotSize`, or the
     * text size; without `$slotSize`, a box after the label takes the line
     * height instead. Numbers scale the spacing token; other lengths apply
     * directly. `xl` and larger add label spacing, except for thumbnails and
     * text.
     */
    $size(value?: SlotSize | "auto" | number | (string & {})) {
      if (value == null) return;
      if (value === "auto") return "[--size:var(--nav-slot-size,1em)]";
      const named = getSlotSizeClass(value);
      if (named != null) return named;
      return { style: { "--size": getEmSpacingValue(value) } };
    },
    /**
     * Sets horizontal slot margins. `auto` keeps the row gap before trailing
     * slots and the row padding after them; leading slots use the control
     * margin.
     */
    $mx: {
      auto: [
        "ui-nav-slot-base--mx-auto",
        // This class extends the `slotFrameSlot` margin to make room at round
        // ends.
        "[*+&]:me-[calc(var(--mx)+var(--round-end-room-end))]",
      ],
    },
  },
  defaultVariants: {
    $size: "auto",
  },
});

/**
 * An icon, box, or text slot aligned with navigation labels. A box can hold a
 * badge, an avatar, or a keyboard key.
 */
export const navSlot = cv({
  extend: [navSlotBase],
  defaultVariants: {
    $size(defaultValue, variants) {
      if (defaultValue !== "auto") return defaultValue;
      // A picture keeps a line of height instead of the icon size.
      if (variants.$kind === "thumbnail") return "xl";
      if (variants.$kind === "text") return "xl";
      return defaultValue;
    },
    $mx(defaultValue, variants) {
      // Custom sizes need the auto margin; the inherited default would copy the
      // size into the margin.
      if (variants.$size == null) return defaultValue;
      if (variants.$size === "auto") return defaultValue;
      if (isSlotSize(variants.$size)) return defaultValue;
      if (defaultValue != null && defaultValue !== variants.$size) {
        return defaultValue;
      }
      return "auto";
    },
  },
  refine({ variants, addClass }) {
    if (variants.$kind !== "box") return;
    // A floating box sits on another slot, so it keeps the icon size.
    if (variants.$floating) return;
    // Before the label, boxes use the icon column size. After it, a later
    // variant class overrides the base size with $slotSize or one line height.
    if (variants.$size === "auto") {
      addClass("[*+&]:[--size:var(--nav-slot-size,1lh)]");
    }
  },
});

/** A navigation link with wrapping text and a distinct current-page state. */
export const navLink = cv({
  extend: [button],
  class: [
    "ui-nav-link ui-nav-tree-row",
    // Disable the inherited gap and use a class that sorts after `slotFrame`.
    // Optical padding aligns icon rows with disclosures.
    "gap-[calc(var(--nav-row-gap,--spacing(3))+var(--px)-var(--py))]",
  ],
  variants: {
    /**
     * Sets the width of the inset bar and reserves room for it. When using the
     * style recipes directly, set the width here or on `nav` so both the link
     * and `navLinkBar` can read it.
     */
    $barWidth: getNavBarWidthStyle,
    /**
     * Sets the radius from a named step, CSS length, or expression. The link
     * stays concentric with its parent frame unless `$forceRounded` is set, and
     * moves to this radius farther from the parent edge. `auto` is `lg`, like
     * an option, except in the body of a navigation section, where the link
     * takes the radius of the section rows at any body padding.
     */
    $rounded(value?: FrameRoundedValue | "auto" | (string & {})) {
      if (value !== "auto") {
        return getFrameRoundedClass(value);
      }
      return "ui-nav-link--rounded-auto ak-frame-lg";
    },
  },
  defaultVariants: {
    $rounded: "auto",
    $lightnessOffset: false,
    $selectedPush: true,
    // Idle links dim their text, which inherits into slots. Hover and the
    // current link restore full ink. Segments set their own strength.
    $ink(defaultValue) {
      return defaultValue ?? 80;
    },
    $selectedInk: 100,
    $gap: "unset",
    // The item padding of the navigation, like a list row, or the padding of a
    // control outside a navigation.
    $p: `var(--list-item-padding, ${getEmPaddingValue(2)})`,
  },
  refine({ variants, addClass }) {
    // Segments take their weight from the segmented kind, like the segments of
    // other components.
    if (variants.$kind === "segmented") return;
    addClass([
      "not-ui-selected:font-normal",
      // Heavier text shifts adjacent horizontal links. Mark the current link
      // with its surface or bar unless navLinkLabel reserves the width with
      // data-text.
      "[.ui-nav.ui-nav--layout-horizontal>&,.ui-nav.ui-nav--layout-horizontal>.ui-nav-list>li>&]:font-normal",
    ]);
  },
});

/** A navigation link label and description with shared control spacing. */
export const navLinkContent = cv({
  extend: [buttonContent],
  class: "ui-nav-link-content",
});

/**
 * A navigation link label that wraps instead of truncating and fills the row,
 * so trailing slots sit at its end. Beside a description, it keeps the ink and
 * weight of a current link, so it stands out from the description.
 *
 * Set `data-text` to the label text to keep the heavier weight of a current
 * link in a horizontal navigation, where rows otherwise use the normal weight.
 * There, the label keeps the width of that heavier text and centers its text
 * instead of filling the row.
 */
export const navLinkLabel = cv({
  extend: [buttonLabel],
  class: "ui-nav-link-label",
  defaultVariants: {
    $truncate: false,
    $grow: true,
  },
});

/** A navigation link description that wraps instead of truncating. */
export const navLinkDescription = cv({
  extend: [buttonDescription],
  defaultVariants: {
    $truncate: false,
  },
});

/**
 * A full-width navigation action that also works outside a navigation region.
 */
export const navButton = cv({
  extend: [button],
  class: [
    "ui-nav-button ui-nav-tree-row",
    // As on links, override `slotFrame` with a later gap class that includes
    // optical padding and disable the inherited gap.
    "gap-[calc(var(--nav-row-gap,--spacing(3))+var(--px)-var(--py))]",
  ],
  variants: {
    /**
     * Sets the radius from a named step, CSS length, or expression. The button
     * stays concentric with its parent frame unless `$forceRounded` is set, and
     * moves to this radius farther from the parent edge. `auto` is `lg`, except
     * in the body of a navigation section, where the button takes the radius of
     * the section rows at any body padding.
     */
    $rounded(value?: FrameRoundedValue | "auto" | (string & {})) {
      if (value !== "auto") {
        return getFrameRoundedClass(value);
      }
      return "ui-nav-button--rounded-auto ak-frame-lg";
    },
  },
  defaultVariants: {
    $rounded: "auto",
    $lightnessOffset: false,
    $gap: "unset",
    // Fall back to control padding outside navigation.
    $p: `var(--list-item-padding, ${getEmPaddingValue(2)})`,
  },
});

/** A navigation button content box that clips overflowing content. */
export const navButtonContent = cv({
  class: "ui-nav-button-content",
});

/**
 * A thin bar inside a navigation link that marks it while current. Render it as
 * the link's last child. Vertical navigations draw it at the row's inline start
 * by default, and horizontal ones below the row. When the current link changes
 * without a page load, the `Nav` style component moves a copy of the bar from
 * the old link to the new one, which the navigation draws. In a navigation with
 * a guide other than `tree`, `navLinkGuideBar` draws `edge` and `halfway` bars
 * on the guide at the start of the row.
 */
export const navLinkBar = cv({
  extend: [controlBarBase],
  class: "ui-nav-link-bar",
  variants: {
    /**
     * Places the bar at the row's start or end. In a horizontal navigation,
     * `start` draws it above the row and `end` below it. Defaults to the start
     * side in vertical navigations and the bottom in horizontal ones.
     */
    $side: {
      start: "ui-nav-link-bar--side-start",
      end: "ui-nav-link-bar--side-end",
    },
    /**
     * Sets the gap from the row to the bar. `edge` puts the bar on the
     * navigation padding edge, and `halfway` centers it between the row and
     * that edge. `inset` puts the bar inside the row, off the guide. Numbers
     * scale the spacing token, so `0` puts the bar against the row. Other
     * strings are CSS lengths. Defaults to `edge`.
     *
     * With `inset` at the start of a vertical navigation link, the content
     * slides toward the inline end to make room for the bar. With the default
     * `$length="auto"`, the bar has the same inset on three sides.
     *
     * A bar outside the row contrasts with the surface around it. With `inset`,
     * a negative number, or a length that starts with `-`, such as `-0.5` or
     * `-3px`, the bar contrasts with the row itself. Other offsets keep the
     * outside contrast even when they put the bar over the row, which can hide
     * the bar in high contrast mode. This includes `edge` and `halfway` with
     * navigation padding thinner than the bar, such as with `$p="none"`, and
     * `calc()` or `var()` values that resolve to a negative length. Use a
     * negative number or a length that starts with `-` there.
     *
     * The start bar of a nested row measures to the edge of its disclosure
     * content, and the end bar measures from the navigation padding, so it
     * follows a row that a padded body insets. In disclosure content with a
     * guide line, `edge` and `halfway` at the start put the bar on the guide.
     * This includes the guide of a list along its markers, in list disclosure
     * content. In a vertical navigation, `edge` bars cover its border and its
     * `$divider` line. A horizontal navigation scrolls, so it clips a bar
     * outside its padding. It reaches over the border and the `$divider` line
     * of its carousel root, so `edge` bars cover them. A vertical navigation
     * that covers a shell sidebar body, and a horizontal one in a shell header,
     * reach over their border and the facing edge of the shell, so `edge` bars
     * cover that edge. A `$divider` line there lies just inside that edge, so
     * both show, and the bars cover the line and not the edge. In both layouts,
     * `halfway` bars stay centered inside these edges, and a ring lies outside
     * the border, so `edge` bars stop inside it. The rows of a horizontal
     * navigation measure from their own height, so an `edge` bar under a row
     * shorter than the others stops short of the edge.
     */
    $offset(value?: BarOffset | "inset") {
      if (value === "inset") {
        return "ui-nav-link-bar--offset-inset ui-bar--over";
      }
      if (!isNamedBarOffset(value)) return getBarOffset(value);
      return [getNamedBarOffsetClass(value), "ui-nav-link-bar--guide"];
    },
  },
  defaultVariants: {
    $offset: "edge",
  },
});

/**
 * Navigation sections in a shared frame with dividers between them. The frame
 * spans the navigation's padding, so the dividers reach its edges.
 */
export const navDisclosureGroup = cv({
  extend: [disclosureGroup],
  class: [
    "ui-nav-disclosure-group",
    // A group that starts the navigation meets its edge, which needs no line.
    "first:border-t-0",
  ],
  variants: {
    /**
     * Fills the parent frame's content box, collapses shared borders, and
     * matches its corners. The parent's `$orientation` controls rounding. Use
     * `$frameStart` and `$frameEnd` when DOM order does not identify the outer
     * corners.
     */
    $cover: [
      "ui-nav-disclosure-group--cover",
      // Keep the radius reset as a class so it sorts with the children's own
      // utilities.
      "*:rounded-none!",
    ],
  },
  defaultVariants: {
    $cover: true,
  },
});

/**
 * A collapsible navigation section with aligned icons, labels, and nested rows.
 */
export const navDisclosure = cv({
  extend: [disclosure],
  class: "ui-nav-disclosure",
  variants: {
    /**
     * Separates the button and content with a border and content padding.
     * `false` clears inherited split state.
     */
    $split: {
      true: "ui-nav-disclosure--split-true",
      // Reset the values for nested sections; a split one sets its own.
      false: "ui-nav-disclosure--split-false",
    },
    /**
     * Sets icon and nested slot sizes for this section, including its content
     * indent. Overrides `$iconSize`. Numbers scale the spacing token.
     */
    $slotSize(value?: string | number) {
      if (value == null) return;
      // Resolve icon size on the section so the button and body indent agree.
      // Nested rows resolve slots against their own font.
      return {
        style: {
          "--disclosure-icon-size": getContextSpacingValue(value),
          "--nav-slot-size": getEmSpacingValue(value),
        },
      };
    },
    /**
     * Sets the radius from a named step, CSS length, or expression. The section
     * stays concentric with its parent frame unless `$forceRounded` is set, and
     * moves to this radius farther from the parent edge. `auto` is `lg`, except
     * in the body of another navigation section, where the section takes the
     * radius of the rows around it at any body padding.
     */
    $rounded(value?: FrameRoundedValue | "auto" | (string & {})) {
      if (value !== "auto") {
        return getFrameRoundedClass(value);
      }
      return "ui-nav-disclosure--rounded-auto ak-frame-lg";
    },
  },
  defaultVariants: {
    // Separate row and content spacing removes the need for a hover ramp.
    $contentPadding: true,
    $rounded: "auto",
    $p: "var(--list-item-padding)",
    // Keep the navigation surface visible through the disclosure root.
    $layer: "transparent",
    $slotGap: "var(--nav-row-gap, calc(var(--spacing) * 3))",
    $bodyOffset(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // The split body's own padding already separates its rows.
      if (variants.$split) return 0;
      return "var(--list-gap, calc(var(--spacing) * 1))";
    },
  },
});

/** A disclosure button whose label aligns with other navigation rows. */
export const navDisclosureButton = cv({
  extend: [disclosureButton],
  class: "whitespace-normal",
});

/**
 * A transparent disclosure body with aligned, evenly spaced navigation rows.
 */
export const navDisclosureContentBody = cv({
  // Add frame geometry; the disclosure body already supplies edge and layer
  // colors.
  extend: [disclosureContentBody, frameBase],
  class: ["ui-nav-disclosure-content-body", navRowsClass, listMarkerClasses.none],
  variants: {
    /**
     * Sets the space between the rows of the section, like the nav `$gap`.
     * Nested lists inherit it. By default, and with `auto` or `true`, the rows
     * keep the space of the nav.
     */
    // The rows read the list gap, so the frame `$gap` can't set it. Nested
    // lists start from the root value.
    $gap(value?: GapValue) {
      const length = getGapLength(value, getEmSpacingValue);
      if (length == null) return;
      return { style: { "--list-gap-root": length, "--list-gap": length } };
    },
  },
  // Without a split, leave the body unpadded so row ends and bars align with
  // top-level rows. Caller padding preserves the start indent.
  defaultVariants: {
    $layer: "transparent",
    $forceRounded: true,
    $rounded: "var(--nav-body-radius)",
    $p: "var(--nav-body-inset, 0px)",
  },
});

/**
 * Shared geometry of the pieces that draw along the guide of a link, such as
 * the guide itself. Each piece draws the bend from the previous row and the
 * line along its own row, so the pieces of all rows join into one guide. List
 * selectors decide the bends, so the guide renders before any script runs.
 */
export const navLinkPiece = cv({
  extend: [listGuide],
  class: "ui-nav-link-piece",
  defaultVariants: {
    // Inherit the navigation's guide color, including system colors, without an
    // extra layer.
    $layer: false,
    // The navigation sets the shape of the bends for all pieces.
    $bend: false,
  },
});

/**
 * A hidden piece of a link that draws its part of the guide. The edge variants
 * give it a color of its own, `$line` sets the line style, and `$radius` sets
 * the radius of the curves.
 */
export const navLinkGuide = cv({
  extend: [navLinkPiece],
  class: "ui-nav-link-guide",
  defaultVariants: {
    // An edge color resolves on the piece, against the surface around it.
    $layer(defaultValue, variants) {
      if (!hasEdgeColor(variants.$edge)) return defaultValue;
      return "transparent";
    },
  },
  refine({ variants, addClass }) {
    // Skip the inherited navigation color when the piece supplies one. A class
    // can't clear it.
    if (hasEdgeColor(variants.$edge)) return;
    addClass("[--guide-color:var(--nav-guide-color)]");
  },
});

/**
 * The bar of a link in a navigation with a guide: a hidden piece that draws its
 * part of the bar over the guide, with the bends of the guide. Every piece
 * shows only its part between `--nav-bar-start` and `--nav-bar-end`, measured
 * from `--nav-bar-top`, its own top relative to the same origin, so the pieces
 * of adjacent links join into one bar.
 *
 * By default, CSS sets these values in a current link, so the bar covers the
 * line along that link, or stops at its marker. A style component can measure
 * the pieces and set one range on every piece instead, as `Nav` and the table
 * of contents do, and `$glide` animates that range. `$radius` sets the radius
 * of the curves, which must match the guide piece of the link.
 */
export const navLinkGuideBar = cv({
  extend: [navLinkPiece],
  class: [
    // A bar on the guide is a bar of its control too.
    "ui-bar",
    "ui-nav-link-guide-bar ui-nav-bar-size",
  ],
  variants: {
    /**
     * Sets the bar thickness. Numbers are pixels; other values are CSS lengths.
     * High contrast adds 20%, and the result rounds to whole pixels. Defaults
     * to the `$barWidth` of the navigation.
     */
    $width: getNavBarWidthStyle,
    /**
     * Animates the range when it changes, for a range that a style component
     * measures and sets on every piece. Each piece animates the range itself,
     * which restyles only that piece in each frame. The pieces get the same
     * range at the same time, so they glide as one bar through the bends.
     * Without it, the range comes from CSS and changes at once, because a glide
     * from the empty range of another link would show the bend for a moment.
     */
    $glide: {
      true: [
        "ui-nav-glide-timing ui-nav-link-guide-bar--glide-true",
        // Keep reduced motion as a class so caller transitions can't restore
        // the glide.
        "motion-reduce:transition-none",
      ],
      false: "",
    },
  },
  defaultVariants: {
    $glide: false,
  },
});

/**
 * A hidden marker on the guide at a link. It is the marker of a list, so the
 * list flags of the navigation and of each `navList` pick a number, a dot, or a
 * circle, `$markerSize` on the navigation sets the size of the numbers, and
 * `$bulletSize` sets the size of the dots and the circles. Unlike in a list
 * row, it sits on the guide before the link, and the guide and the bar stop one
 * gap before it, or run into the edge of a circle. A dot or a circle needs a
 * guide. With `$markerHighlight` on the navigation, the marker fills with the
 * bar color where a bar on the guide passes, or a ring lights up in the gap, or
 * over the edge of a circle.
 */
export const navLinkMarker = cv({
  extend: [listItemMarker],
  class: [
    "ui-nav-link-marker ui-nav-glide-timing",
    // The marker sits outside the link, on the surface around the rows.
    "[.ak-layer>&]:ak-outset",
    // First and last item selectors skip the floating marker.
    "ui-slot-frame-floating",
  ],
  variants: {
    /**
     * Animates the highlight of `$markerHighlight` with the range, for a range
     * that a style component measures and sets on every piece, like `$glide` on
     * the bar of the link. The highlight animates the range with the timing of
     * the bar, so a fill grows as the bar arrives and shrinks as the bar
     * leaves, and a ring lights up while the bar passes. A marker without a
     * highlight doesn't animate. Without it, the highlight changes at once.
     */
    $glide: {
      true: [
        // Keep ring and fill transitions as classes so Tailwind applies
        // inherited timing and reduced motion after the transition defaults.
        "[.ui-nav--marker-highlight-ring_&]:ui-list-guide:after:transition-[--nav-bar-start,--nav-bar-end]",
        "[.ui-nav--marker-highlight-ring_&]:ui-list-guide:after:duration-[inherit]",
        "[.ui-nav--marker-highlight-ring_&]:ui-list-guide:after:ease-[inherit]",
        "motion-reduce:[.ui-nav--marker-highlight-ring_&]:ui-list-guide:after:transition-none",
        "[.ui-nav--marker-highlight-fill_&]:ui-list-guide:after:transition-[--nav-bar-start,--nav-bar-end]",
        "[.ui-nav--marker-highlight-fill_&]:ui-list-guide:after:duration-[inherit]",
        "[.ui-nav--marker-highlight-fill_&]:ui-list-guide:after:ease-[inherit]",
        "motion-reduce:[.ui-nav--marker-highlight-fill_&]:ui-list-guide:after:transition-none",
      ],
      false: "",
    },
  },
  defaultVariants: {
    // A number keeps full ink, like the counter of a list. A link dims its text
    // while it is not current.
    $ink: 100,
    $glide: false,
  },
});

/**
 * The elements of a link that the bar range measures. Refs, not elements, so
 * pieces that remount without registering again stay current.
 */
interface NavBarRangeEntry {
  link: React.RefObject<HTMLElement | null>;
  /** The bar piece on the guide of the link. */
  bar: React.RefObject<HTMLElement | null>;
  /** The marker of the link, which CSS can hide. */
  marker: React.RefObject<HTMLElement | null>;
}

/** The links that the bar covers, by the ids they registered with. */
interface NavBarRange {
  first: string;
  last: string;
}

interface NavBarRangeStore {
  /** Registers the pieces of a link, and returns a function that removes it. */
  register: (id: string, entry: NavBarRangeEntry) => () => void;
  /**
   * Covers the links from `first` to `last`. With `null`, the empty range waits
   * at the first link.
   */
  setRange: (range: NavBarRange | null) => void;
  /**
   * Removes the measured range, so CSS draws the bar of each current link
   * again, as before the first range. The next range appears at once.
   */
  clearRange: () => void;
}

interface NavBarRow {
  top: number;
  bottom: number;
}

interface NavBarShownRange {
  start: string;
  end: string;
}

interface NavBarMarkerRow extends NavBarRow {
  element: HTMLElement;
}

/**
 * Whether an animation end event comes from a visibility transition, which
 * doesn't move or resize anything. A shell sidebar column ends one with its
 * width, so a navigation in it would measure its pieces again for nothing.
 */
function isVisibilityTransition(event: Event) {
  return "propertyName" in event && event.propertyName === "visibility";
}

/**
 * Whether an animation end event comes from a pseudo-element of a view
 * transition. The browser fires these on the root element, around every
 * navigation, but they move pictures of the page, not the page. A transition
 * that moves many pictures ends many animations at once, so a navigation would
 * measure its pieces again for each of them.
 */
function isViewTransitionAnimation(event: Event) {
  if (!("pseudoElement" in event)) return false;
  const { pseudoElement } = event;
  if (typeof pseudoElement !== "string") return false;
  return pseudoElement.startsWith("::view-transition");
}

// A piece with this inline duration takes a new range at once.
const INSTANT_DURATION = "0s";

/**
 * Reads the bar's current range from a visible piece that glides. During a
 * glide, the bar can still be on its way to the target range.
 */
function updateShownRange(
  entries: Map<string, NavBarRangeEntry>,
  shownRangeRef: React.RefObject<NavBarShownRange | null>,
) {
  if (!shownRangeRef.current) return;
  for (const [, entry] of entries) {
    const bar = entry.bar.current;
    if (!bar?.isConnected) continue;
    if (bar.style.transitionDuration === INSTANT_DURATION) continue;
    // Newly registered pieces without a measured range still rely on their
    // local CSS range.
    if (!bar.style.getPropertyValue("--nav-bar-start")) continue;
    if (!isVisible(bar)) continue;
    const style = getWindow(bar).getComputedStyle(bar);
    const start = style.getPropertyValue("--nav-bar-start");
    const end = style.getPropertyValue("--nav-bar-end");
    if (!start) continue;
    if (!end) continue;
    shownRangeRef.current = { start, end };
    return;
  }
}

/** Returns the link's marker, or `null` if it has none or CSS hides it. */
function getVisibleMarker(entry: NavBarRangeEntry) {
  const marker = entry.marker.current;
  if (!marker) return null;
  if (!isVisible(marker)) return null;
  return marker;
}

interface UseNavBarRangeParams {
  /** The navigation element, which is the origin of the range. */
  rootRef: React.RefObject<HTMLElement | null>;
  /**
   * Grows the first range from no length at its start, so the bar doesn't show
   * at once. Use it when nothing draws a bar before the first range, as in a
   * table of contents, whose range comes from a script. Defaults to `false`.
   */
  growFirstRange?: boolean;
}

/**
 * Measures the bar pieces on the guide of a navigation, so its style component
 * can cover a range of links with one bar. It keeps the range in the inline
 * styles of the pieces and of the markers, so a new range re-renders nothing.
 * Provide the returned store with `NavBarRangeContext`, so the links register
 * their pieces, and set the range with `setRange`. Until the first range, and
 * after `clearRange`, CSS draws the bar of each current link. The first range
 * shows at once, or grows from its start with `growFirstRange`. When the pieces
 * change, such as with the links of another page, the bar glides from its last
 * range to the range of the new pieces.
 * @example
 * const barRange = useNavBarRange({ rootRef });
 * barRange.setRange({ first, last });
 * <NavBarRangeContext.Provider value={barRange}>
 *   <nav ref={rootRef} />
 * </NavBarRangeContext.Provider>
 */
function useNavBarRange({ rootRef, growFirstRange = false }: UseNavBarRangeParams) {
  const entriesRef = React.useRef(new Map<string, NavBarRangeEntry>());
  const firstRangeRef = React.useRef<"waiting" | "collapsed" | "shown">("waiting");
  // No range is known before the owner sets the first one, or after it clears
  // the range.
  const rangeRef = React.useRef<NavBarRange | null | undefined>(undefined);
  // The range that the pieces show, which outlives the pieces.
  const shownRangeRef = React.useRef<NavBarShownRange | null>(null);
  const applyRef = React.useRef<(() => void) | null>(null);
  const [version, setVersion] = React.useState(0);

  const store = React.useMemo<NavBarRangeStore>(
    () => ({
      register: (id, entry) => {
        // Let new pieces join a glide at its current position.
        updateShownRange(entriesRef.current, shownRangeRef);
        entriesRef.current.set(id, entry);
        setVersion((value) => value + 1);
        return () => {
          // The pieces are still in the document here.
          updateShownRange(entriesRef.current, shownRangeRef);
          entriesRef.current.delete(id);
          setVersion((value) => value + 1);
        };
      },
      setRange: (range) => {
        rangeRef.current = range;
        applyRef.current?.();
      },
      clearRange: () => {
        rangeRef.current = undefined;
        // The next range shows at once, even when no pieces apply this clear.
        shownRangeRef.current = null;
        applyRef.current?.();
      },
    }),
    [],
  );

  useSafeLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const doc = getDocument(root);
    const win = getWindow(root);
    const entries = [...entriesRef.current];
    if (!entries.length) return;
    let rows = new Map<string, NavBarRow>();
    let markers: NavBarMarkerRow[] = [];
    // Keep each piece's top with its range because the CSS fallback uses local
    // coordinates.
    let barTops = new Map<HTMLElement, number>();
    // The space that the pieces of each link can draw in.
    let extents = new Map<string, NavBarRow>();
    let firstRow: NavBarRow | null = null;
    let ready = false;
    let lastRange = shownRangeRef.current;
    let glideFrame = 0;
    // Whether the links changed during a glide, which every piece then
    // finishes, so the new pieces show the same range as the others.
    let resumesGlide = false;

    // Measure from the root's content origin so page and root scrolling don't
    // change positions.
    const measure = () => {
      // Rects include the CSS zoom of the root, unlike the lengths the pieces
      // compare in CSS.
      const zoom = root.currentCSSZoom || 1;
      const rootRect = root.getBoundingClientRect();
      const originTop = rootRect.top + (root.clientTop - root.scrollTop) * zoom;
      const getOffset = (y: number) => (y - originTop) / zoom;
      rows = new Map();
      markers = [];
      barTops = new Map();
      extents = new Map();
      firstRow = null;
      for (const [id, entry] of entries) {
        const link = entry.link.current;
        const bar = entry.bar.current;
        const marker = getVisibleMarker(entry);
        const markerRect = marker?.getBoundingClientRect();
        const markerRow = markerRect && {
          top: getOffset(markerRect.top),
          bottom: getOffset(markerRect.bottom),
        };
        if (marker && markerRow) {
          markers.push({ ...markerRow, element: marker });
          // The bar also passes the marker of a link with its bar off the
          // guide.
          extents.set(id, markerRow);
        }
        if (!link) continue;
        if (!bar) continue;
        if (!isVisible(bar)) continue;
        const linkRect = link.getBoundingClientRect();
        const barRect = bar.getBoundingClientRect();
        barTops.set(bar, getOffset(barRect.top));
        extents.set(id, {
          top: getOffset(Math.min(linkRect.top, barRect.top)),
          bottom: getOffset(Math.max(linkRect.bottom, barRect.bottom)),
        });
        // Use the same inset at both ends of a row to cover the line along the
        // links and the bends between them.
        const joint = linkRect.bottom - barRect.bottom;
        // Stop at a marker so the bar doesn't show past the shorter gap around
        // a dot.
        const row = markerRow ?? {
          top: getOffset(linkRect.top + joint),
          bottom: getOffset(barRect.bottom),
        };
        rows.set(id, row);
        if (!firstRow || row.top < firstRow.top) {
          firstRow = row;
        }
      }
    };

    const getRange = () => {
      const range = rangeRef.current;
      if (range === undefined) return null;
      if (!firstRow) return null;
      // With no link to cover, the empty range waits at the first row.
      if (!range) return { start: firstRow.top, end: firstRow.top };
      const start = rows.get(range.first)?.top ?? firstRow.top;
      const end = rows.get(range.last)?.bottom ?? start;
      return { start, end };
    };

    const getPieces = () => {
      const bars = entries.map(([, entry]) => entry.bar.current);
      const elements = markers.map((marker) => marker.element);
      return [...bars, ...elements].filter((piece) => piece != null);
    };

    // Applies the range of pieces without a transition. The marker highlight
    // inherits duration but animates on its own pseudo-element, which needs a
    // separate read.
    const flushRange = (pieces: HTMLElement[]) => {
      for (const piece of pieces) {
        win.getComputedStyle(piece).getPropertyValue("--nav-bar-start");
        const highlight = win.getComputedStyle(piece, "::after");
        highlight.getPropertyValue("--nav-bar-start");
      }
    };

    // Lets only the pieces that the bar passes on its way to the next range
    // animate, because each frame of a glide restyles every piece that does.
    const prepareGlide = (next: NavBarShownRange) => {
      const last = shownRangeRef.current;
      if (!last) return;
      if (last.start === next.start && last.end === next.end) return;
      updateShownRange(entriesRef.current, shownRangeRef);
      const current = shownRangeRef.current ?? last;
      const values = [current.start, current.end, next.start, next.end];
      const positions = values.map((value) => Number.parseFloat(value));
      const top = Math.min(...positions);
      const bottom = Math.max(...positions);
      const moving = current.start !== last.start || current.end !== last.end;
      const joining: HTMLElement[] = [];
      for (const [id, entry] of entries) {
        const extent = extents.get(id);
        const passes = !!extent && extent.bottom > top && extent.top < bottom;
        for (const piece of [entry.bar.current, entry.marker.current]) {
          if (!piece) continue;
          if (!passes) {
            piece.style.transitionDuration = INSTANT_DURATION;
            continue;
          }
          if (piece.style.transitionDuration !== INSTANT_DURATION) continue;
          if (moving) {
            piece.style.setProperty("--nav-bar-start", current.start);
            piece.style.setProperty("--nav-bar-end", current.end);
          }
          joining.push(piece);
        }
      }
      if (moving) {
        flushRange(joining);
      }
      for (const piece of joining) {
        piece.style.transitionDuration = "";
      }
    };

    // Revert to each piece's local CSS range. Disable transitions until the
    // next measurement so bends don't flash between unrelated ranges.
    const clear = () => {
      lastRange = null;
      shownRangeRef.current = null;
      for (const piece of getPieces()) {
        piece.style.transitionDuration = INSTANT_DURATION;
        piece.style.removeProperty("--nav-bar-start");
        piece.style.removeProperty("--nav-bar-end");
        piece.style.removeProperty("--nav-bar-top");
      }
    };

    const apply = () => {
      if (rangeRef.current === undefined) {
        clear();
        ready = false;
        return;
      }
      const range = getRange();
      // A hidden navigation has no range. When it shows again, its range
      // appears at once.
      if (!range) {
        ready = false;
        lastRange = null;
        shownRangeRef.current = null;
        return;
      }
      // Keep the first range collapsed through every update in this frame so
      // growth starts on the next one.
      if (growFirstRange && firstRangeRef.current === "waiting") {
        firstRangeRef.current = "collapsed";
        win.requestAnimationFrame(() => {
          firstRangeRef.current = "shown";
          applyRef.current?.();
        });
      }
      const collapsed = growFirstRange && firstRangeRef.current === "collapsed";
      const start = `${range.start}px`;
      const end = collapsed ? start : `${range.end}px`;
      // Set range and top only on the pieces that animate to avoid restyling
      // every row.
      const pieces = getPieces();
      const setRange = ({ start, end }: NavBarShownRange) => {
        shownRangeRef.current = { start, end };
        for (const [, entry] of entries) {
          const bar = entry.bar.current;
          if (!bar) continue;
          bar.style.setProperty("--nav-bar-start", start);
          bar.style.setProperty("--nav-bar-end", end);
          const top = barTops.get(bar);
          if (top == null) continue;
          bar.style.setProperty("--nav-bar-top", `${top}px`);
        }
        // The highlight of a marker reads the whole range, so it follows the
        // bar as the range glides.
        for (const { element, top } of markers) {
          element.style.setProperty("--nav-bar-start", start);
          element.style.setProperty("--nav-bar-end", end);
          element.style.setProperty("--nav-bar-top", `${top}px`);
        }
      };
      if (ready) {
        // The bar waits at the last range until its glide starts.
        if (glideFrame) return;
        if (!resumesGlide) {
          prepareGlide({ start, end });
        }
        resumesGlide = false;
        setRange({ start, end });
        return;
      }
      ready = true;
      // Flush the range before restoring transitions.
      for (const piece of pieces) {
        piece.style.transitionDuration = INSTANT_DURATION;
      }
      // Start new pieces at the last visible range.
      const startRange = lastRange;
      lastRange = null;
      setRange(startRange ?? { start, end });
      flushRange(pieces);
      for (const piece of pieces) {
        piece.style.transitionDuration = "";
      }
      if (!startRange) return;
      resumesGlide = startRange.start !== start || startRange.end !== end;
      // Paint the starting position before moving so a slow first frame doesn't
      // consume the start of the glide.
      glideFrame = win.requestAnimationFrame(() => {
        glideFrame = win.requestAnimationFrame(() => {
          glideFrame = 0;
          applyRef.current?.();
        });
      });
    };

    const refresh = () => {
      measure();
      apply();
    };

    refresh();
    applyRef.current = apply;

    const observer = new win.ResizeObserver(refresh);
    observer.observe(root);
    const lists = new Set<Element>();
    for (const [, entry] of entries) {
      // CSS can show a marker without resizing its row.
      const marker = entry.marker.current;
      if (marker) {
        observer.observe(marker);
      }
      const link = entry.link.current;
      if (!link) continue;
      observer.observe(link);
      const list = link.parentElement?.parentElement;
      if (list) {
        lists.add(list);
      }
    }
    for (const list of lists) {
      observer.observe(list);
    }

    // A dialog or popover can scale the navigation with a transform without
    // firing a resize event. Remeasure when the ancestor animation ends.
    const onAnimationEnd = (event: Event) => {
      const { target } = event;
      if (target === root) return;
      if (isVisibilityTransition(event)) return;
      if (isViewTransitionAnimation(event)) return;
      // Event targets can come from another realm, which this check allows.
      if (!isNode(target)) return;
      if (!target.contains(root)) return;
      ready = false;
      refresh();
    };

    doc.addEventListener("transitionend", onAnimationEnd, true);
    doc.addEventListener("animationend", onAnimationEnd, true);
    // Late fonts can rewrap labels without resizing the list.
    void doc.fonts.ready.then(() => {
      if (!root.isConnected) return;
      if (applyRef.current !== apply) return;
      refresh();
    });

    return () => {
      applyRef.current = null;
      win.cancelAnimationFrame(glideFrame);
      observer.disconnect();
      doc.removeEventListener("transitionend", onAnimationEnd, true);
      doc.removeEventListener("animationend", onAnimationEnd, true);
    };
  }, [rootRef, growFirstRange, version]);

  return store;
}

type NavBarRef = React.RefObject<HTMLElement | null>;

interface NavBarTravelStore {
  /**
   * Makes a bar the bar of a current link, and returns a function that undoes
   * it.
   */
  addCurrent: (bar: NavBarRef) => () => void;
}

/**
 * The bar travel of the navigation around a link, when its style component has
 * one. The bars of current links register in it.
 */
const NavBarTravelContext = React.createContext<NavBarTravelStore | null>(null);

// In these modes, the bar of the new current link shows at once.
const offQuery = "(forced-colors: active), (prefers-reduced-motion: reduce)";

interface NavBarPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isSamePlace(a: NavBarPlace, b: NavBarPlace) {
  if (a.x !== b.x) return false;
  if (a.y !== b.y) return false;
  if (a.width !== b.width) return false;
  return a.height === b.height;
}

/**
 * Measures the bar from the origin of the root's scrollable content so
 * scrolling doesn't move the target. Returns `null` for a bar without a box.
 */
function getPlace(root: HTMLElement, bar: HTMLElement): NavBarPlace | null {
  if (!bar.getClientRects().length) return null;
  // Rects include the CSS zoom of the root, unlike the lengths that place the
  // bar that travels in CSS.
  const zoom = root.currentCSSZoom || 1;
  const rootRect = root.getBoundingClientRect();
  const rect = bar.getBoundingClientRect();
  return {
    x: (rect.left - rootRect.left) / zoom - root.clientLeft + root.scrollLeft,
    y: (rect.top - rootRect.top) / zoom - root.clientTop + root.scrollTop,
    width: rect.width / zoom,
    height: rect.height / zoom,
  };
}

/**
 * Counts only `auto` and `scroll` so the bar can travel through the temporary
 * clipping of an opening disclosure.
 */
function isScrollOverflow(value: string) {
  return value === "auto" || value === "scroll";
}

function isScrollArea(view: Window, element: HTMLElement) {
  const { overflowX, overflowY } = view.getComputedStyle(element);
  if (isScrollOverflow(overflowY)) {
    if (element.scrollHeight > element.clientHeight) return true;
  }
  if (!isScrollOverflow(overflowX)) return false;
  return element.scrollWidth > element.clientWidth;
}

/**
 * Checks whether a scroll area inside the root clips the target. The root can
 * clip the traveling bar itself, but a nested scroll area can't.
 */
function isClipped(root: HTMLElement, bar: HTMLElement) {
  const view = getWindow(root);
  const rect = bar.getBoundingClientRect();
  let element = bar.parentElement;
  while (element && element !== root) {
    if (isScrollArea(view, element)) {
      const area = element.getBoundingClientRect();
      // Half a pixel absorbs the rounding of fractional layouts.
      if (rect.top < area.top - 0.5) return true;
      if (rect.bottom > area.bottom + 0.5) return true;
      if (rect.left < area.left - 0.5) return true;
      if (rect.right > area.right + 0.5) return true;
    }
    element = element.parentElement;
  }
  return false;
}

/**
 * Temporarily shows an inactive bar to measure it and restores its display
 * before paint. Returns `null` for a clipped target.
 */
function getHiddenPlace(root: HTMLElement, bar: HTMLElement) {
  const { display } = bar.style;
  bar.style.display = "block";
  const place = isClipped(root, bar) ? null : getPlace(root, bar);
  bar.style.display = display;
  return place;
}

// The traveling bar is the navigation's ::after pseudo-element.
const travelerProperties = [
  "--glider-x",
  "--glider-y",
  "--glider-width",
  "--glider-height",
  "--nav-bar-traveler-color",
  "--nav-bar-traveler-radius",
];

/**
 * Checks the root's `::after` animations. The subtree includes transitions on
 * this pseudo-element.
 */
function isTraveling(root: HTMLElement) {
  return root.getAnimations({ subtree: true }).some((animation) => {
    const { effect } = animation;
    if (!effect) return false;
    // Only a keyframe effect has a target. The check also takes an effect from
    // another realm.
    if (!("target" in effect)) return false;
    if (!("pseudoElement" in effect)) return false;
    if (effect.target !== root) return false;
    return effect.pseudoElement === "::after";
  });
}

interface UseNavBarTravelParams {
  /**
   * The navigation element, with the `nav` style recipe. Its `::after`
   * pseudo-element is the bar that travels.
   */
  rootRef: React.RefObject<HTMLElement | null>;
}

function createNavBarTravel({ rootRef }: UseNavBarTravelParams) {
  const currents = new Set<NavBarRef>();
  let previous: HTMLElement | null = null;
  // Keep the destination hidden until the transition ends.
  let target: HTMLElement | null = null;
  let place: NavBarPlace | null = null;
  let cancelFrame: (() => void) | null = null;
  let removeEndListener: (() => void) | null = null;
  let scheduled = false;

  // Skip unchanged positions to avoid restyling the navigation every frame.
  const moveTo = (root: HTMLElement, next: NavBarPlace) => {
    if (place && isSamePlace(place, next)) return;
    place = next;
    root.style.setProperty("--glider-x", `${next.x}px`);
    root.style.setProperty("--glider-y", `${next.y}px`);
    root.style.setProperty("--glider-width", `${next.width}px`);
    root.style.setProperty("--glider-height", `${next.height}px`);
  };

  const finish = () => {
    cancelFrame?.();
    cancelFrame = null;
    removeEndListener?.();
    removeEndListener = null;
    target?.style.removeProperty("visibility");
    target = null;
    place = null;
    const root = rootRef.current;
    if (!root) return;
    root.removeAttribute("data-bar-traveling");
    for (const property of travelerProperties) {
      root.style.removeProperty(property);
    }
  };

  // Retarget each frame if layout moves the destination, as when a disclosure
  // opens. Return whether travel continues.
  const turn = () => {
    const root = rootRef.current;
    if (!root) return false;
    if (!target) return false;
    // Scrolling can clip the destination mid-transition. Stop and show the
    // actual bar inside its scroll area.
    if (isClipped(root, target)) return false;
    const next = getPlace(root, target);
    if (!next) return false;
    moveTo(root, next);
    // Reading the animations applies the new place first, so a transition that
    // it starts is in the list.
    return isTraveling(root);
  };

  const follow = (view: Window) => {
    const id = view.requestAnimationFrame(() => {
      cancelFrame = null;
      if (!turn()) {
        finish();
        return;
      }
      follow(view);
    });
    cancelFrame = () => view.cancelAnimationFrame(id);
  };

  // Finish before the final frame paints. A frame later Safari would flash the
  // bar at its starting position.
  const listenToEnd = (root: HTMLElement) => {
    if (removeEndListener) return;
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target !== root) return;
      if (event.pseudoElement !== "::after") return;
      if (turn()) return;
      finish();
    };
    root.addEventListener("transitionend", onTransitionEnd);
    removeEndListener = () => {
      root.removeEventListener("transitionend", onTransitionEnd);
    };
  };

  const getTravel = (bar?: HTMLElement | null) => {
    const root = rootRef.current;
    if (!bar) return null;
    if (!root) return null;
    const view = getWindow(root);
    if (view.matchMedia(offQuery).matches) return null;
    if (isClipped(root, bar)) return null;
    const to = getPlace(root, bar);
    if (!to) return null;
    return { root, view, to };
  };

  const update = () => {
    scheduled = false;
    const [current] = currents;
    const bar = currents.size === 1 ? current?.current : null;
    const from = previous;
    previous = bar ?? null;
    if (bar && bar === target) return;
    // Check for a distinct, connected starting bar before measuring. Initial
    // and returning links appear immediately unless redirecting an active
    // transition.
    if (bar && !target) {
      if (!from?.isConnected) return;
      if (from === bar) return;
    }
    const travel = getTravel(bar);
    if (!bar || !travel) {
      finish();
      return;
    }
    const { root, view, to } = travel;
    const { backgroundColor, borderRadius } = view.getComputedStyle(bar);
    if (target) {
      // Redirect from the current position. CSS now hides the previous target
      // because its link is no longer current.
      target.style.removeProperty("visibility");
      cancelFrame?.();
    } else {
      if (!from) return;
      const start = getHiddenPlace(root, from);
      if (!start) return;
      root.setAttribute("data-bar-instant", "");
      moveTo(root, start);
      root.setAttribute("data-bar-traveling", "");
      // Reading a style applies the place before the transition comes back.
      view.getComputedStyle(root, "::after").getPropertyValue("--glider-x");
      root.removeAttribute("data-bar-instant");
    }
    root.style.setProperty("--nav-bar-traveler-color", backgroundColor);
    root.style.setProperty("--nav-bar-traveler-radius", borderRadius);
    // A hidden bar keeps its box, which each frame of the travel measures.
    bar.style.visibility = "hidden";
    const turning = !!target;
    target = bar;
    listenToEnd(root);
    if (turning) {
      moveTo(root, to);
      follow(view);
      return;
    }
    // Paint the starting position before moving so a slow first frame doesn't
    // consume the start of the transition.
    const id = view.requestAnimationFrame(() => follow(view));
    cancelFrame = () => view.cancelAnimationFrame(id);
  };

  // Wait for both the old link to unregister and the new one to register in the
  // same update.
  const scheduleUpdate = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(update);
  };

  const store: NavBarTravelStore = {
    addCurrent: (bar) => {
      currents.add(bar);
      scheduleUpdate();
      return () => {
        currents.delete(bar);
        scheduleUpdate();
      };
    },
  };
  return store;
}

/**
 * Moves a copy of the bar from the last current link of a navigation to the new
 * one, for bars that each link draws by itself. The copy is the `::after`
 * pseudo-element of the navigation, which the `nav` style recipe styles, so the
 * navigation gets no extra child. It shows only during the travel: the bar of
 * the new current link stays hidden until the copy arrives, and then shows in
 * its place. With forced colors or reduced motion, the bars change at once.
 * They also change at once when a scroll area in the navigation hides the old
 * or the new bar. Provide the returned store with `NavBarTravelContext`, so the
 * bars of the current links register in it.
 * @example
 * const barTravel = useNavBarTravel({ rootRef });
 * <NavBarTravelContext.Provider value={barTravel}>
 *   <nav ref={rootRef} {...nav.jsx()} />
 * </NavBarTravelContext.Provider>
 */
function useNavBarTravel({ rootRef }: UseNavBarTravelParams) {
  return React.useMemo(() => createNavBarTravel({ rootRef }), [rootRef]);
}

// Matches the values that `ui-selected` takes. Router links set the attribute
// themselves, so the DOM is the only place that has all current links.
const CURRENT_SELECTOR = "[aria-current]:not([aria-current=''], [aria-current='false'])";

const MAIN_SELECTOR = "main, [role='main']";

// Browsers run the transitions of these properties outside the main thread, and
// they can jump there when their time changes. They don't change the layout.
const COMPOSITED_PROPERTIES = [
  "backdrop-filter",
  "filter",
  "opacity",
  "rotate",
  "scale",
  "transform",
  "translate",
];

function getCurrentLinks(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(CURRENT_SELECTOR)];
}

/**
 * Returns the nearest scroll container around the link. One that holds the main
 * content scrolls the page, so it doesn't count.
 */
function getScrollBox(link: HTMLElement) {
  const doc = getDocument(link);
  let box = link.parentElement;
  while (box && box !== doc.body && box !== doc.documentElement) {
    if (box.matches(MAIN_SELECTOR)) return null;
    if (box.querySelector(MAIN_SELECTOR)) return null;
    if (isScrollContainer(box)) return box;
    box = box.parentElement;
  }
  return null;
}

/**
 * Returns how far the box scrolls to put the link in the middle, or `0` when
 * the middle of the link is in view, such as after a click on it.
 */
function getDistance(box: HTMLElement, link: HTMLElement) {
  const style = getWindow(box).getComputedStyle(box);
  const height = box.clientHeight;
  const boxRect = box.getBoundingClientRect();
  const linkRect = link.getBoundingClientRect();
  // Rects include the CSS zoom of the box and a transform, such as that of an
  // opening dialog, unlike the lengths of the box. The length of the box is
  // rounded, so a smaller difference is no scale.
  const isScaled = Math.abs(boxRect.height - box.offsetHeight) >= 1;
  const scale = isScaled ? boxRect.height / box.offsetHeight : 1;
  const linkMiddle = (linkRect.top + linkRect.bottom) / 2;
  const middle = (linkMiddle - boxRect.top) / scale - box.clientTop;
  const start = getScrollPadding(style.scrollPaddingTop, height);
  const end = height - getScrollPadding(style.scrollPaddingBottom, height);
  if (middle > start && middle < end) return 0;
  return middle - (start + end) / 2;
}

/**
 * Whether two links are for the same page, such as one in a list of favorites
 * and one in the full list. Rows that change the view of an app can all have
 * the same address, or none, so their text counts too.
 */
function isSamePage(link: HTMLElement, other: HTMLElement) {
  if (link.getAttribute("href") !== other.getAttribute("href")) return false;
  return link.textContent === other.textContent;
}

/**
 * Whether the navigation has another link to the same page in view.
 */
function hasTwinInView(root: HTMLElement, link: HTMLElement) {
  return getCurrentLinks(root).some((twin) => {
    if (twin === link) return false;
    if (!isSamePage(twin, link)) return false;
    if (!isVisible(twin)) return false;
    const box = getScrollBox(twin);
    return !!box && !getDistance(box, twin);
  });
}

/**
 * Whether the focus is on the button of the section that holds the link, such
 * as when the person has just opened it.
 */
function isSectionButtonFocused(link: HTMLElement, box: HTMLElement) {
  const button = getActiveElement(link)?.closest("[aria-controls]");
  if (!button) return false;
  if (!box.contains(button)) return false;
  const sectionId = button.getAttribute("aria-controls") ?? "";
  const section = getDocument(link).getElementById(sectionId);
  return !!section?.contains(link);
}

function isTransition(animation: Animation): animation is CSSTransition {
  return "transitionProperty" in animation;
}

// Only a keyframe effect has a target. The check also takes an effect from
// another realm.
function isKeyframeEffect(effect: AnimationEffect | null): effect is KeyframeEffect {
  return !!effect && "target" in effect;
}

/**
 * Returns the running transitions that can move the link, such as those of an
 * opening section. A decoration out of the flow, such as a glider, moves none,
 * so its travel goes on untouched.
 */
function getLayoutTransitions(root: HTMLElement, link: HTMLElement) {
  const win = getWindow(root);
  const transitions = root.getAnimations({ subtree: true }).filter(isTransition);
  return transitions.filter(({ transitionProperty, effect }) => {
    if (COMPOSITED_PROPERTIES.includes(transitionProperty)) return false;
    if (!isKeyframeEffect(effect)) return false;
    const { target, pseudoElement } = effect;
    if (!target) return false;
    // The navigation itself can be out of the flow, such as a fixed menu.
    if (!pseudoElement && target.contains(link)) return true;
    const { position } = win.getComputedStyle(target, pseudoElement);
    return position !== "absolute" && position !== "fixed";
  });
}

/**
 * Returns what the function returns when it measures the page as it is after
 * the transitions, such as those of an opening disclosure, which then go on.
 */
function measureFinalLayout<T>(transitions: Animation[], measure: () => T) {
  const times = transitions.map((transition) => transition.currentTime);
  for (const transition of transitions) {
    const endTime = Number(transition.effect?.getComputedTiming().endTime ?? 0);
    // At its end, Safari finishes the transition and starts another one from
    // the current size, which `scrollToTop` wouldn't wait for.
    transition.currentTime = Math.max(endTime - 0.01, 0);
  }
  const result = measure();
  transitions.forEach((transition, index) => {
    transition.currentTime = times[index] ?? 0;
  });
  return result;
}

interface ScrollToTopParams {
  box: HTMLElement;
  top: number;
  transitions: Animation[];
}

/**
 * Scrolls the box to a position, and keeps it there until the transitions end.
 * An opening disclosure in the box limits how far it can scroll, and one that
 * closes moves the links. The person can take over with a scroll of their own.
 * Returns a function that stops it.
 */
function scrollToTop({ box, top, transitions }: ScrollToTopParams) {
  const win = getWindow(box);
  const controller = new win.AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  const scroll = () => {
    if (signal.aborted) return;
    const running = transitions.some(({ playState }) => playState === "running");
    box.scrollTo({ top, behavior: "instant" });
    if (running) {
      win.requestAnimationFrame(scroll);
    } else {
      stop();
    }
  };
  for (const type of ["wheel", "touchmove", "pointerdown", "keydown"]) {
    box.addEventListener(type, stop, { signal, passive: true });
  }
  scroll();
  return stop;
}

interface UseScrollToCurrentParams {
  /** The navigation element, which holds the links. */
  rootRef: React.RefObject<HTMLElement | null>;
  /** Whether the navigation scrolls to its current link. */
  enabled: boolean;
}

/**
 * Scrolls the list around the current link of a navigation to bring it into
 * view when the navigation first shows and when the current link changes. The
 * page never scrolls.
 * @example
 * useScrollToCurrent({ rootRef, enabled: true });
 */
function useScrollToCurrent({ rootRef, enabled }: UseScrollToCurrentParams) {
  // Whether the navigation hydrated and didn't scroll to a link yet.
  const hydratedRef = React.useRef(false);

  useHydrationEffect(() => {
    hydratedRef.current = true;
  });

  useSafeLayoutEffect(() => {
    if (!enabled) return;
    const root = rootRef.current;
    if (!root) return;
    const win = getWindow(root);
    let link: HTMLElement | null = null;
    // A link without a box, such as in a closed section or a hidden sidebar,
    // comes into view once it has one.
    let pending = false;
    // Whether the navigation was on the screen in the last frame.
    let shown = false;
    let stopScroll: (() => void) | null = null;

    // `mayFollowOpening` is whether a section that opens can be what gave the
    // link its box, and not the navigation or the page that just showed.
    const reveal = (mayFollowOpening: boolean) => {
      if (!pending) return;
      if (!link) return;
      if (!isVisible(link)) return;
      const target = link;
      const hydrated = hydratedRef.current;
      pending = false;
      hydratedRef.current = false;
      stopScroll?.();
      const transitions = getLayoutTransitions(root, target);
      const params = measureFinalLayout(transitions, () => {
        const box = getScrollBox(target);
        if (!box) return null;
        const distance = hasTwinInView(root, target) ? 0 : getDistance(box, target);
        const top = box.scrollTop + distance;
        const maxTop = box.scrollHeight - box.clientHeight;
        return { box, top: Math.min(Math.max(top, 0), maxTop), transitions };
      });
      if (!params) return;
      // Before the navigation hydrates, the person can scroll the list, or the
      // browser can restore its position.
      if (hydrated && params.box.scrollTop) return;
      // The person can open a section only to look at its links, so its button
      // stays in place.
      if (mayFollowOpening && isSectionButtonFocused(target, params.box)) {
        return;
      }
      stopScroll = scrollToTop(params);
    };

    // Reports the link before the first paint, without an extra layout, and
    // when it gets or loses its box.
    const resizeObserver = new win.ResizeObserver(() => {
      if (link && !isVisible(link)) {
        pending = true;
        return;
      }
      reveal(shown);
    });

    // A dialog can focus the button of an open section when the navigation
    // shows in it. Reports after the resize observer in the same frame. A
    // resize observer on the navigation would run on each frame of an opening
    // section, which makes Firefox report a resize loop error.
    const intersectionObserver = new win.IntersectionObserver((entries) => {
      shown = entries.at(-1)?.isIntersecting ?? false;
    });
    intersectionObserver.observe(root);

    const update = () => {
      // A current section comes before the current page in it.
      const current = getCurrentLinks(root).at(-1) ?? null;
      if (current === link) return;
      if (link) {
        resizeObserver.unobserve(link);
      }
      link = current;
      pending = true;
      // An earlier scroll must not hold the list for a link that is no longer
      // current.
      stopScroll?.();
      if (link) {
        resizeObserver.observe(link);
      }
    };

    update();

    // Runs before the next frame, so an animation that starts there finds the
    // link in its final place.
    const mutationObserver = new win.MutationObserver((records) => {
      const previous = link;
      update();
      if (link === previous) return;
      hydratedRef.current = false;
      // When a section closes and removes its links, its button can become the
      // current one. The page is the same, so the list stays in place.
      if (
        shown &&
        previous &&
        !previous.isConnected &&
        link?.getAttribute("aria-expanded") === "false"
      ) {
        pending = false;
        return;
      }
      // A section that opens can add its links. A link that was already in the
      // list is current because the page changed.
      const added = records.some(({ addedNodes }) =>
        Array.from(addedNodes).some((node) => node.contains(link)),
      );
      reveal(shown && added);
    });
    mutationObserver.observe(root, {
      subtree: true,
      childList: true,
      attributeFilter: ["aria-current"],
    });

    return () => {
      stopScroll?.();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [rootRef, enabled]);
}

// Keep ancestors outermost first so current links can open every parent.
const NavDisclosureContext = React.createContext<readonly ak.DisclosureStore[]>([]);

/** A bar element, `NavLinkBar` props, or `true` for the default bar. */
export type NavLinkBarValue = boolean | React.ReactElement | NavLinkBarProps;

// Lets links inherit the navigation's default bar.
const NavBarContext = React.createContext<NavLinkBarValue | undefined>(undefined);

interface NavGuideBar {
  /** Registers the pieces of a link, and returns a function that removes it. */
  register: NavBarRangeStore["register"];
  /** Makes a link current, and returns a function that undoes it. */
  addCurrent: (id: string) => () => void;
}

/**
 * Covers the current link with a bar range so the bar on the guide glides to
 * the next current link.
 */
function createNavGuideBar(barRange: NavBarRangeStore): NavGuideBar {
  const entries = new Map<string, NavBarRangeEntry>();
  const ids = new Set<string>();
  let scheduled = false;
  const sync = () => {
    scheduled = false;
    const [id] = ids;
    // One range can't cover several current links, so CSS draws their bars.
    if (id == null || ids.size > 1) {
      barRange.clearRange();
      return;
    }
    // Bars away from the guide have no measurable piece. Show them immediately.
    if (!entries.get(id)?.bar.current) {
      barRange.clearRange();
      return;
    }
    barRange.setRange({ first: id, last: id });
  };
  // Wait for both links to register the change so the range travels directly
  // from the old link to the new one.
  const scheduleSync = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(sync);
  };
  return {
    register: (id, entry) => {
      entries.set(id, entry);
      const unregister = barRange.register(id, entry);
      return () => {
        entries.delete(id);
        unregister();
      };
    },
    addCurrent: (id) => {
      ids.add(id);
      scheduleSync();
      return () => {
        ids.delete(id);
        scheduleSync();
      };
    },
  };
}

function useNavGuideBar(params: UseNavBarRangeParams) {
  const barRange = useNavBarRange(params);
  return React.useMemo(() => createNavGuideBar(barRange), [barRange]);
}

interface NavPiecesContextValue {
  /**
   * Whether the links render their guide piece, and their marker where
   * `markers` asks for it or the marker is an element of another component.
   */
  pieces: boolean;
  /**
   * Whether the navigation, a list around the links, or a custom list of the
   * navigation can set a marker. Without one, CSS hides the marker of a link,
   * so the links skip it.
   */
  markers: boolean;
  /** Whether the navigation has a guide that holds the bars of the links. */
  guided: boolean;
  /** The guide of the links that don't set their own. */
  guide?: NavLinkProps["guide"];
  /** The marker of the links that don't set their own. */
  marker?: NavLinkProps["marker"];
  /** The bar on the guide, which covers the current link. */
  guideBar?: NavGuideBar;
}

// What a navigation passes to its links. A list with a marker turns the pieces
// on for its own links.
const defaultPieces: NavPiecesContextValue = {
  pieces: false,
  markers: false,
  guided: false,
};

const NavPiecesContext = React.createContext<NavPiecesContextValue>(defaultPieces);

interface NavLinkPartsContextValue {
  /** Whether the bar of the link draws on the guide. */
  guided: boolean;
  /** The radius of the curves of the guide piece, which the bar follows. */
  radius?: NavLinkGuideProps["$radius"];
  /** Whether the navigation measures the pieces, so their range glides. */
  glide: boolean;
  /** Whether the link is current, so its bar shows. */
  current: boolean;
  /** Takes the bar on the guide, which the navigation measures. */
  barRef: React.RefObject<HTMLElement | null>;
  /** Takes the marker, which the navigation measures. */
  markerRef: React.RefObject<HTMLElement | null>;
}

// What a link passes to its bar and to its pieces.
const NavLinkPartsContext = React.createContext<NavLinkPartsContextValue | null>(null);

// Whether a `NavItem` already renders the list item around the link, and
// whether a `NavList` is nested in one.
const NavItemContext = React.createContext(false);

export interface NavProps
  extends
    ak.RoleProps<"nav">,
    // Map ordered to $ordered. The guide bends at every level, with $gap
    // between single-line rows and markers on each link's first line.
    Omit<
      VariantProps<typeof nav>,
      "$ordered" | "$branch" | "$itemGap" | "$baseGap" | "$markerSpan"
    > {
  /**
   * The list that holds the rows, as an element or `NavList` props. Defaults to
   * a `NavList` containing the children. Set `false` for groups that supply
   * their own lists. Links with default items need a `NavList` or another `ul`,
   * `ol`, or `menu`; use `item={false}` for standalone links.
   */
  list?: React.ReactElement | NavListProps | false;
  /**
   * Default bar for the current link, including links in groups and
   * disclosures. Set `true` for the default `NavLinkBar`, or supply an element
   * or props. A link's own `bar` prop overrides it. Omitted by default. With
   * `$guide`, the default bar draws on the guide, except with `tree`. Set
   * `bar={{ $offset: "inset" }}` to draw it inside the current link. If a
   * custom component renders the inset bar, set `$barWidth` on `Nav` so the
   * link and the bar share the width. The link can't read a `$width` set inside
   * the component.
   */
  bar?: NavLinkBarValue;
  /**
   * Renders the default list as an `ol` and numbers its top-level links with
   * markers before them, unless `$marker` sets another marker. Nested lists
   * stay unnumbered, unless a `NavList` sets its own marker with `ordered` or
   * `$marker`.
   */
  ordered?: boolean;
  /**
   * Custom guide element or `NavLinkGuide` props, such as an edge color, a line
   * style, or the radius of the curves, for the guide pieces of all links. A
   * link can set its own `guide`. `$guide` sets the shape of the bends and
   * whether the guide shows. The lines of `$guide="tree"` have no pieces.
   */
  guide?: React.ReactElement | NavLinkGuideProps;
  /**
   * Custom marker element or `NavLinkMarker` props, such as color variants, for
   * all links. A link can set its own `marker`. `$marker` sets which marker
   * shows.
   */
  marker?: React.ReactElement | NavLinkMarkerProps;
  /**
   * Whether the navigation renders a `nav` landmark. When omitted, it does
   * unless an ancestor `Nav` or a `ShellSidebar` with `landmark="nav"` already
   * renders one, in which case it renders a `div`. A name from `aria-label` or
   * `aria-labelledby` keeps the landmark. Set `false` where that ancestor is
   * outside this React tree, such as in an Astro island, or for rows that are
   * not navigation. A `Nav` set to `false` doesn't count as an ancestor
   * landmark, so a nested `Nav` without a name needs `false` too.
   */
  landmark?: boolean;
  /**
   * Whether a vertical navigation brings its current link into view when it
   * first shows and when the current link changes. It scrolls the nearest
   * scroll container around the link, such as a sidebar or the open section of
   * a filled `NavDisclosureGroup`, but never the page or a container with the
   * main content. A link that is already in view stays where it is. Set `false`
   * for a list that renders only the rows in view, where the link can appear
   * while the person scrolls. Defaults to `true`.
   */
  scrollToCurrent?: boolean;
  /**
   * Renders scroll buttons before and after a horizontal navigation, outside
   * the landmark. They show with a fine pointer while the navigation can scroll
   * toward their side. Defaults to `true`.
   */
  buttons?: boolean;
  /**
   * The button before a horizontal navigation, as `true`, an element, or
   * `CarouselButton` props. `false` omits it. Defaults to a button named
   * "Scroll backward".
   */
  previousButton?: CarouselButtonRender;
  /**
   * The button after a horizontal navigation, as `true`, an element, or
   * `CarouselButton` props. `false` omits it. Defaults to a button named
   * "Scroll forward".
   */
  nextButton?: CarouselButtonRender;
}

/**
 * A navigation landmark that wraps its rows in a `NavList` by default. Inside a
 * `Nav` landmark or a `ShellSidebar` with `landmark="nav"`, it renders the rows
 * without a second landmark unless it has a name. With `$layout="horizontal"`,
 * the rows scroll sideways without a scrollbar when they don't fit, fade at
 * each end while more rows lie that way, and "Scroll backward" and "Scroll
 * forward" buttons scroll them with a fine pointer. A wrapper holds the
 * navigation and the buttons, which sit outside the landmark, so the reading
 * and Tab order of the rows stay the same. The wrapper paints the surface of
 * the navigation and takes `className` and `style`.
 * @example
 * <Nav aria-label="Main" bar>
 *   <NavLink href="/" currentUrl="/">Home</NavLink>
 *   <NavLink href="/docs">Docs</NavLink>
 * </Nav>
 * @example
 * // The bar of the current link covers the line under the navigation.
 * <Nav aria-label="Settings" $layout="horizontal" $divider bar>
 *   <NavLink href="#members" currentUrl="#members" text="Members" />
 *   <NavLink href="#billing" currentUrl="#members" text="Billing" />
 * </Nav>
 * @example
 * <Nav aria-label="Docs" list={false}>
 *   <NavGroup>
 *     <NavGroupLabel>Getting started</NavGroupLabel>
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavGroup>
 * </Nav>
 * @example
 * <Nav aria-label="Steps" ordered $guide="smooth">
 *   <NavLink href="/install">Install</NavLink>
 *   <NavItem>
 *     <NavLink href="/configure">Configure</NavLink>
 *     <NavList>
 *       <NavLink href="/theme">Theme</NavLink>
 *     </NavList>
 *   </NavItem>
 * </Nav>
 * @example
 * // The surface of each link has the full width, and its content moves in.
 * <Nav aria-label="Files" $guide="tree">
 *   <NavItem>
 *     <NavLink href="/src">src</NavLink>
 *     <NavList>
 *       <NavLink href="/src/index.ts">index.ts</NavLink>
 *     </NavList>
 *   </NavItem>
 * </Nav>
 */
export function Nav({
  list,
  bar,
  ordered,
  guide,
  marker,
  landmark,
  scrollToCurrent = true,
  ref,
  buttons,
  previousButton,
  nextButton,
  children,
  ...props
}: NavProps) {
  const [variantProps, rest] = splitProps(props, nav);
  const landmarks = React.useContext(LandmarkContext);
  const named = rest["aria-label"] != null || rest["aria-labelledby"] != null;
  const isLandmark = landmark ?? (!landmarks.navigation || named);
  const nestedLandmarks = useNestedLandmarks(landmarks, {
    navigation: isLandmark,
  });
  const rows =
    list === false
      ? children
      : createRender(NavList, list, {
          children,
          render: ordered ? <ol /> : undefined,
        });
  const variants = nav.getVariants({ ...variantProps, $ordered: !!ordered });
  // The lists of a tree draw its lines, and its links have no markers, so the
  // links need no pieces, and their bars stay off the guide.
  const tree = variants.$guide === "tree";
  const hasGuide = variants.$guide !== false && !tree;
  // The guide needs a vertical navigation.
  const guided = hasGuide && variants.$layout !== "horizontal";
  const active = hasGuide || (variants.$marker !== "none" && !tree);
  // Custom lists can set markers outside this context, even with list={false}.
  // Render the markers and let CSS decide visibility.
  const customList = list === false || (React.isValidElement(list) && list.type !== NavList);
  const markers = variants.$marker !== "none" || customList;
  const rootRef = React.useRef<HTMLElement>(null);
  const navRef = useMergeRefs(rootRef, ref);
  // The markers read the whole range, so their highlight follows the bar as it
  // glides.
  const guideBar = useNavGuideBar({ rootRef });
  const pieces = React.useMemo<NavPiecesContextValue>(
    () => ({ pieces: active, markers, guided, guide, marker, guideBar }),
    [active, markers, guided, guide, marker, guideBar],
  );
  // A bar that is not on the guide travels from the last current link to the
  // new one.
  const barTravel = useNavBarTravel({ rootRef });
  useScrollToCurrent({
    rootRef,
    enabled: scrollToCurrent && variants.$layout !== "horizontal",
  });
  const navigation = () => {
    // A render prop from the caller still decides the element.
    const element = isLandmark ? undefined : <div />;
    if (variants.$layout !== "horizontal") {
      return (
        <ak.Role.nav
          ref={navRef}
          render={element}
          {...nav.jsx({ ...variantProps, $ordered: !!ordered })}
          {...rest}
        >
          {rows}
        </ak.Role.nav>
      );
    }
    // Paint the frame on the carousel so the fades affect only the links. Keep
    // the buttons outside the navigation landmark and apply the gap between
    // links.
    const [surfaceProps] = splitProps({ ...variants, $gap: undefined }, frame);
    const { className, style, ...navProps } = variantProps;
    return (
      <Carousel
        $kind="row"
        {...surfaceProps}
        $bleed="var(--ak-frame-padding)"
        buttons={buttons}
        previousButton={previousButton}
        nextButton={nextButton}
        // The buttons sit at the start and the end of the navigation, and hide
        // with it.
        dir={rest.dir}
        hidden={rest.hidden}
        className={cx(variants.$kind === "segmented" && "ui-base:w-fit", className)}
        style={style}
      >
        <CarouselScroller
          recipe={carouselScrollerBase}
          $fade
          {...nav.jsx({ ...navProps, $ordered: !!ordered })}
          render={<ak.Role.nav ref={navRef} render={element} {...rest} />}
        >
          {rows}
        </CarouselScroller>
      </Carousel>
    );
  };
  return (
    <LandmarkContext.Provider value={nestedLandmarks}>
      <NavBarContext.Provider value={bar}>
        <NavPiecesContext.Provider value={pieces}>
          <NavBarTravelContext.Provider value={barTravel}>
            {navigation()}
          </NavBarTravelContext.Provider>
        </NavPiecesContext.Provider>
      </NavBarContext.Provider>
    </LandmarkContext.Provider>
  );
}

export interface NavListProps
  extends
    ak.RoleProps<"ul">,
    // The list sets `$gutter` in a navigation with a guide or markers.
    Omit<VariantProps<typeof navList>, "$gutter"> {
  /**
   * Renders the list as an `ol` and numbers its links with markers before them,
   * unless `$marker` sets another marker. The numbers start at one in each
   * list. An outermost list, such as the list of a `NavGroup`, makes room for
   * its numbers, and the group label lines up with the links. For the default
   * list of a `Nav`, set `ordered` on the `Nav` instead.
   */
  ordered?: boolean;
}

/**
 * A semantic list for navigation rows. `Nav` creates one by default; use
 * additional lists inside groups and disclosures. In a `NavItem`, it holds the
 * nested links of the item.
 * @example
 * <Nav aria-label="Main" list={<NavList />}>
 *   <NavLink href="/">Home</NavLink>
 * </Nav>
 * @example
 * <Nav aria-label="Docs" $guide="smooth">
 *   <NavItem>
 *     <NavLink href="/examples">Examples</NavLink>
 *     <NavList $marker="bullet">
 *       <NavLink href="/examples/basic">Basic</NavLink>
 *     </NavList>
 *   </NavItem>
 * </Nav>
 */
export function NavList({ ordered, ...props }: NavListProps) {
  const [variantProps, rest] = splitProps(props, navList);
  const context = React.useContext(NavPiecesContext);
  const nested = React.useContext(NavItemContext);
  const $marker = variantProps.$marker ?? (ordered ? "counter" : "none");
  // A marker enables pieces for this list's links. CSS can still hide markers
  // in nested lists.
  const active = context.pieces || $marker !== "none";
  const markers = context.markers || $marker !== "none";
  const { guided, guide, marker, guideBar } = context;
  const pieces = React.useMemo<NavPiecesContextValue>(
    () => ({ pieces: active, markers, guided, guide, marker, guideBar }),
    [active, markers, guided, guide, marker, guideBar],
  );
  return (
    <NavPiecesContext.Provider value={pieces}>
      {/* Links in a new level render their own list items again. */}
      <NavItemContext.Provider value={false}>
        <ak.Role.ul
          render={ordered ? <ol /> : undefined}
          {...navList.jsx({
            ...variantProps,
            $marker,
            // An outermost list with numbers makes room for them, also in a
            // navigation without markers.
            $gutter: (context.pieces || $marker === "counter") && !nested,
          })}
          {...rest}
        />
      </NavItemContext.Provider>
    </NavPiecesContext.Provider>
  );
}

export interface NavItemProps extends ak.RoleProps<"li">, VariantProps<typeof navItem> {}

/**
 * A list item that holds a `NavLink` and the `NavList` of its nested links,
 * which always show. The link inside renders without its own list item. Use a
 * `NavDisclosure` for nested links that collapse. With a guide, the link after
 * the item bends out of its nested list, so render the item with its `NavList`.
 * Set `$deepEnd` when the nested list ends with another `NavItem`.
 * @example
 * <Nav aria-label="Docs" $guide="smooth">
 *   <NavItem>
 *     <NavLink href="/usage">Usage</NavLink>
 *     <NavList>
 *       <NavLink href="/usage/basic">Basic example</NavLink>
 *     </NavList>
 *   </NavItem>
 * </Nav>
 */
export function NavItem(props: NavItemProps) {
  const [variantProps, rest] = splitProps(props, navItem);
  return (
    <NavItemContext.Provider value={true}>
      <ak.Role.li {...navItem.jsx(variantProps)} {...rest} />
    </NavItemContext.Provider>
  );
}

export interface NavLinkGuideProps
  extends
    React.ComponentProps<"span">,
    // The `$guide` variant of the navigation sets the shape of the bends.
    Omit<VariantProps<typeof navLinkGuide>, "$bend"> {}

/**
 * Guide piece created by `NavLink` in a `Nav` with `$guide`. It draws the bend
 * from the previous link and the line along its own link, and stays hidden from
 * assistive technology. The `guide` prop of `Nav` and `NavLink` passes props to
 * it.
 * @example
 * <Nav aria-label="Docs" $guide="smooth" guide={<NavLinkGuide $line="dashed" />}>
 *   <NavLink href="/install">Install</NavLink>
 * </Nav>
 */
export function NavLinkGuide(props: NavLinkGuideProps) {
  const [variantProps, rest] = splitProps(props, navLinkGuide);
  return <span aria-hidden {...navLinkGuide.jsx(variantProps)} {...rest} />;
}

export interface NavLinkMarkerProps
  extends React.ComponentProps<"span">, VariantProps<typeof navLinkMarker> {}

/**
 * Marker created by `NavLink` in a `Nav` or a `NavList` with a marker: a number
 * or a dot before the link, hidden from assistive technology. The `marker` prop
 * of `Nav` and `NavLink` passes props to it.
 * @example
 * <Nav aria-label="Steps" ordered marker={<NavLinkMarker $layer="brand" />}>
 *   <NavLink href="/install">Install</NavLink>
 * </Nav>
 */
export function NavLinkMarker(props: NavLinkMarkerProps) {
  const [variantProps, rest] = splitProps(props, navLinkMarker);
  const parts = React.useContext(NavLinkPartsContext);
  const ref = useMergeRefs(parts?.markerRef, rest.ref);
  return (
    <span
      aria-hidden
      {...navLinkMarker.jsx({ $glide: parts?.glide, ...variantProps })}
      {...rest}
      ref={ref}
    />
  );
}

export interface NavLinkBarProps extends ak.RoleProps<"span">, VariantProps<typeof navLinkBar> {}

/**
 * Checks whether a bar follows the guide. Only `edge` and `halfway` bars at the
 * start of the row do.
 */
function isGuideBar(variants: VariantProps<typeof navLinkBar>) {
  if (variants.$side === "end") return false;
  if (variants.$offset == null) return true;
  return isNamedBarOffset(variants.$offset);
}

/**
 * A thin bar that marks the current link. Pass it, or its props, to the `bar`
 * prop of `Nav` or `NavLink` so it renders as the link's last child. When the
 * current link of a `Nav` changes without a page load, the bar travels from the
 * old link to the new one. It changes at once with reduced motion or forced
 * colors, and when a scroll area in the `Nav` hides the old or the new bar,
 * such as the open section of a filled `NavDisclosureGroup`. In a `Nav` with
 * `$guide`, the bar draws on the guide, follows its bends, and glides along the
 * guide instead. There, only `$width` applies. Set `$side="end"` or use
 * `"inset"`, a number, or a length as `$offset` to keep the bar off the guide.
 * With `$guide="tree"`, every bar stays off the guide.
 * @example
 * <Nav aria-label="Main" bar={<NavLinkBar $offset="halfway" />}>
 *   <NavLink href="/" currentUrl="/">Home</NavLink>
 *   <NavLink href="/docs">Docs</NavLink>
 * </Nav>
 * @example
 * <Nav aria-label="Docs" $guide="smooth" bar>
 *   <NavLink href="/install" currentUrl="/install">Install</NavLink>
 *   <NavLink href="/usage">Usage</NavLink>
 * </Nav>
 */
export function NavLinkBar(props: NavLinkBarProps) {
  const [variantProps, rest] = splitProps(props, navLinkBar);
  const parts = React.useContext(NavLinkPartsContext);
  const onGuide = !!parts?.guided && isGuideBar(variantProps);
  const barTravel = React.useContext(NavBarTravelContext);
  const plainBarRef = React.useRef<HTMLElement>(null);
  // The navigation measures a bar on the guide to set its range, and travels
  // between the other bars.
  const ref = useMergeRefs(onGuide ? parts?.barRef : plainBarRef, rest.ref);
  const current = !onGuide && !!parts?.current;

  // The bar of the last current link travels to this bar.
  useSafeLayoutEffect(() => {
    if (!barTravel) return;
    if (!current) return;
    return barTravel.addCurrent(plainBarRef);
  }, [barTravel, current]);

  if (parts && onGuide) {
    const { $width, className, style } = variantProps;
    return (
      <ak.Role.span
        aria-hidden
        // The bar covers the guide, so its curves take the same radius.
        {...navLinkGuideBar.jsx({
          $width,
          $radius: parts.radius,
          $glide: parts.glide,
          className,
          style,
        })}
        {...rest}
        ref={ref}
      />
    );
  }
  return <ak.Role.span aria-hidden {...navLinkBar.jsx(variantProps)} {...rest} ref={ref} />;
}

export interface NavLinkProps
  extends
    ak.RoleProps<"a">,
    // The inset bar's `$width` overrides the `$barWidth` inherited from `Nav`.
    Omit<VariantProps<typeof navLink>, "$barWidth"> {
  /**
   * Current page URL, compared with `href` to set `aria-current="page"` and
   * open ancestor disclosures. Matches the origin and path, ignoring trailing
   * slashes. A hash or query in `href` must also match. No match is computed
   * when omitted.
   */
  currentUrl?: string | URL;
  /**
   * Custom list item element or props around the link. Defaults to an `li`,
   * unless the link is in a `NavItem`, which renders the list item itself. Set
   * `false` for a standalone link or an existing item wrapper. All other props,
   * including `ref` and `render`, belong to the anchor. The default item needs
   * a `NavList` or another `ul`, `ol`, or `menu` parent.
   */
  item?: React.ReactElement | ak.RoleProps<"li"> | false;
  /**
   * Custom guide element or `NavLinkGuide` props, such as an edge color or a
   * line style, for the guide piece of this link. Defaults to the `guide` of
   * the `Nav`.
   */
  guide?: React.ReactElement | NavLinkGuideProps;
  /**
   * Custom marker element or `NavLinkMarker` props, such as color variants, for
   * the marker of this link. Defaults to the `marker` of the `Nav`.
   */
  marker?: React.ReactElement | NavLinkMarkerProps;
  /**
   * A bar that marks the link while current, as `true`, an element, or
   * `NavLinkBar` props. Rendered after the children. Defaults to the `bar` prop
   * of the parent `Nav`; set `false` to omit it. Children of a `render` element
   * replace it, so pass them to the link instead.
   */
  bar?: NavLinkBarValue;
  /**
   * The link text, rendered in a `NavLinkLabel` with the same `text` when
   * `children` is omitted, so a current link in a horizontal navigation turns
   * heavier without moving the links after it. Ignored when `children` is set;
   * pass `text` to the `NavLinkLabel` among the children instead.
   */
  text?: string;
}

/**
 * A navigation link with a list item wrapper. Pass `currentUrl` to mark the
 * current page and open its ancestor disclosures.
 * @example
 * <Nav aria-label="Main">
 *   <NavLink href="/docs" currentUrl="/docs">Docs</NavLink>
 * </Nav>
 * @example
 * <Nav aria-label="Main" list={false}>
 *   <NavLink href="/docs" item={false}>Docs</NavLink>
 * </Nav>
 * @example
 * <Nav aria-label="Main" $layout="horizontal">
 *   <NavLink href="/docs" aria-current="page" text="Docs" />
 * </Nav>
 */
export function NavLink({ currentUrl, item, bar, text, guide, marker, ...props }: NavLinkProps) {
  const [variantProps, rest] = splitProps(props, navLink);
  const piecesContext = React.useContext(NavPiecesContext);
  const { pieces, markers, guided } = piecesContext;
  const inItem = React.useContext(NavItemContext);
  const guideValue = guide ?? piecesContext.guide;
  const radius = getRenderProps<NavLinkGuideProps>(guideValue)?.$radius;
  const id = React.useId();
  const linkRef = React.useRef<HTMLAnchorElement>(null);
  const barRef = React.useRef<HTMLElement>(null);
  const markerRef = React.useRef<HTMLElement>(null);
  const ref = useMergeRefs(linkRef, rest.ref);
  // Only a link on the guide has pieces for the navigation to measure.
  const guideBar = pieces && guided ? piecesContext.guideBar : undefined;
  const glide = !!guideBar;
  const isCurrent = isCurrentPage(currentUrl, rest.href);
  // Caller aria-current wins. Match ui-selected by treating empty strings and
  // "false" as inactive. Spread props can supply an empty string despite the
  // declared type.
  const ariaCurrent: unknown = Object.hasOwn(rest, "aria-current")
    ? rest["aria-current"]
    : isCurrent;
  const current =
    ariaCurrent != null && ariaCurrent !== false && ariaCurrent !== "" && ariaCurrent !== "false";
  const parts = React.useMemo<NavLinkPartsContextValue>(
    () => ({ guided, radius, glide, current, barRef, markerRef }),
    [guided, radius, glide, current],
  );
  const defaultBar = React.useContext(NavBarContext);
  const barValue = bar ?? defaultBar;
  const barElement = createOptionalRender(NavLinkBar, barValue === true ? {} : barValue);
  const barProps = barElement?.props;
  const markerValue = marker ?? piecesContext.marker;
  // Skip unused markers to avoid restyling hidden elements. Still render custom
  // replacements that the CSS may not hide.
  const replacesMarker = React.isValidElement(markerValue) && markerValue.type !== NavLinkMarker;
  const hasMarker = markers || replacesMarker;
  // Append pieces so earlier-sibling slot selectors still work. Paint the bar
  // over the guide and the marker over both.
  const extras = pieces ? (
    <NavLinkPartsContext.Provider value={parts}>
      {createRender(NavLinkGuide, guideValue)}
      {barElement}
      {hasMarker && createRender(NavLinkMarker, markerValue)}
    </NavLinkPartsContext.Provider>
  ) : (
    barElement && (
      <NavLinkPartsContext.Provider value={parts}>{barElement}</NavLinkPartsContext.Provider>
    )
  );
  const children = rest.children ?? (text == null ? undefined : <NavLinkLabel text={text} />);
  const disclosures = React.useContext(NavDisclosureContext);
  const { descriptionId, context } = useDescriptionRegistry();
  // A caller description replaces the automatic one, so the description text
  // must stay in the link's name.
  const describes = rest["aria-describedby"] == null;

  React.useEffect(() => {
    if (!isCurrent) return;
    for (const disclosure of disclosures) {
      disclosure.show();
    }
  }, [isCurrent, disclosures]);

  // Registration starts observing the marker, so register again when it appears
  // or disappears.
  useSafeLayoutEffect(() => {
    if (!guideBar) return;
    return guideBar.register(id, {
      link: linkRef,
      bar: barRef,
      marker: markerRef,
    });
  }, [guideBar, id, hasMarker]);

  // The bar on the guide covers the current link.
  useSafeLayoutEffect(() => {
    if (!guideBar) return;
    if (!current) return;
    return guideBar.addCurrent(id);
  }, [guideBar, id, current]);

  const link = (
    <DescriptionContext.Provider value={describes ? context : null}>
      <ak.Role.a
        aria-current={isCurrent ? "page" : undefined}
        {...navLink.jsx({
          // The link needs the width override to make room for its child.
          $barWidth: barProps?.$offset === "inset" ? barProps.$width : undefined,
          // The guide and marker pieces sit inside the link, so press scaling
          // would pull them out of line with the pieces of the other links.
          $active: pieces ? false : undefined,
          ...variantProps,
        })}
        {...rest}
        ref={ref}
        // An explicit undefined from the caller must not drop the description.
        aria-describedby={rest["aria-describedby"] ?? descriptionId}
      >
        {appendOptionalChild(children, extras)}
      </ak.Role.a>
    </DescriptionContext.Provider>
  );
  if (item === false) return link;
  if (item == null && inItem) return link;
  return createRender(ak.Role.li, item, { children: link });
}

export interface NavSlotProps extends ak.RoleProps<"span">, VariantProps<typeof navSlot> {}

/**
 * Renders an icon, badge, avatar, shortcut, thumbnail, or short text in a nav
 * row. All except thumbnails and text inherit the nav's `$slotSize`. A `box`
 * slot after the label takes the line height and the width of what fills it,
 * such as a `Badge`; use `$round` on the badge to keep a count of one or two
 * digits round. A `box` slot before the label keeps the icon size. Put keyboard
 * keys in a `Kbd`: plain keys in a `text` slot, and flat keys or keycaps in a
 * `box` slot.
 * @example
 * <Nav aria-label="Main">
 *   <NavLink href="/updates">
 *     <NavLinkLabel>Updates</NavLinkLabel>
 *     <NavSlot $kind="box">
 *       <Badge $kind="solid" $round>3</Badge>
 *     </NavSlot>
 *   </NavLink>
 * </Nav>
 */
export function NavSlot(props: NavSlotProps) {
  const [variantProps, rest] = splitProps(props, navSlot);
  return <ak.Role.span {...navSlot.jsx(variantProps)} {...rest} />;
}

export interface NavLinkContentProps
  extends ak.RoleProps<"span">, VariantProps<typeof navLinkContent> {}

/**
 * Wraps the `NavLinkLabel` and `NavLinkDescription` of a `NavLink` and fills
 * the row, so a slot after it sits at the end.
 * @example
 * <Nav aria-label="Main">
 *   <NavLink href="/docs">
 *     <NavLinkContent>
 *       <NavLinkLabel>Docs</NavLinkLabel>
 *       <NavLinkDescription>Guides and examples</NavLinkDescription>
 *     </NavLinkContent>
 *   </NavLink>
 * </Nav>
 */
export function NavLinkContent(props: NavLinkContentProps) {
  const [variantProps, rest] = splitProps(props, navLinkContent);
  return <ak.Role.span {...navLinkContent.jsx(variantProps)} {...rest} />;
}

export interface NavLinkLabelProps extends ak.RoleProps<"span">, VariantProps<typeof navLinkLabel> {
  /**
   * The label text, rendered when `children` is omitted. A horizontal
   * navigation shows the label of a current link in a heavier weight only when
   * this is set, because the text reserves the heavier width in advance and
   * keeps the row size. Keep it equal to the visible text of custom `children`.
   */
  text?: string;
}

/**
 * Wraps a link's label so adjacent slots can set its margins. Required when a
 * slot follows the text or uses a named `$size`, such as `xl`.
 * @example
 * <Nav aria-label="Main">
 *   <NavLink href="/updates">
 *     <NavLinkLabel>Updates</NavLinkLabel>
 *     <NavSlot $kind="box">
 *       <Badge $kind="solid" $round>3</Badge>
 *     </NavSlot>
 *   </NavLink>
 * </Nav>
 * @example
 * <Nav aria-label="Repository" $layout="horizontal">
 *   <NavLink href="/issues" aria-current="page">
 *     <NavLinkLabel text="Issues" />
 *   </NavLink>
 * </Nav>
 */
export function NavLinkLabel({ text, children = text, ...props }: NavLinkLabelProps) {
  const [variantProps, rest] = splitProps(props, navLinkLabel);
  return (
    <ak.Role.span data-text={text} {...navLinkLabel.jsx(variantProps)} {...rest}>
      {children}
    </ak.Role.span>
  );
}

export interface NavLinkDescriptionProps
  extends ak.RoleProps<"span">, VariantProps<typeof navLinkDescription> {}

/**
 * Renders secondary text under the `NavLinkLabel` of a `NavLink`. The link
 * takes it as its accessible description, so the rest of the link's content,
 * such as the label and a badge, forms its name. A link takes one description;
 * put more secondary text in the same description. A description with its own
 * `id` describes the link only after hydration. Pass `aria-describedby` to the
 * link to describe it with other text; the description then stays in the name.
 * @example
 * <Nav aria-label="Main">
 *   <NavLink href="/docs">
 *     <NavLinkContent>
 *       <NavLinkLabel>Docs</NavLinkLabel>
 *       <NavLinkDescription>Guides and examples</NavLinkDescription>
 *     </NavLinkContent>
 *   </NavLink>
 * </Nav>
 */
export function NavLinkDescription(props: NavLinkDescriptionProps) {
  const [variantProps, rest] = splitProps(props, navLinkDescription);
  const { id, describes } = useDescription(rest.id);
  // A hidden element still describes the link that references it. Hiding it
  // keeps the text out of the link's name, which comes from its content.
  return (
    <ak.Role.span
      aria-hidden={describes || undefined}
      {...navLinkDescription.jsx(variantProps)}
      {...rest}
      id={id}
    />
  );
}

export interface NavGroupProps extends ak.GroupProps, VariantProps<typeof navGroup> {}

/**
 * Groups related navigation rows under an optional `NavGroupLabel`. Put its
 * links in a `NavList`.
 * @example
 * <Nav aria-label="Docs" list={false}>
 *   <NavGroup>
 *     <NavGroupLabel>Getting started</NavGroupLabel>
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavGroup>
 * </Nav>
 */
export function NavGroup(props: NavGroupProps) {
  const [variantProps, rest] = splitProps(props, navGroup);
  return <ak.Group {...navGroup.jsx(variantProps)} {...rest} />;
}

export interface NavGroupLabelProps
  extends ak.GroupLabelProps, VariantProps<typeof navGroupLabel> {}

/**
 * Renders the label of a nav group, padded like a row and with its text
 * starting where the rows' content starts.
 * @example
 * <Nav aria-label="Docs" list={false}>
 *   <NavGroup>
 *     <NavGroupLabel>Getting started</NavGroupLabel>
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavGroup>
 * </Nav>
 */
export function NavGroupLabel(props: NavGroupLabelProps) {
  const [variantProps, rest] = splitProps(props, navGroupLabel);
  return <ak.GroupLabel {...navGroupLabel.jsx(variantProps)} {...rest} />;
}

export interface NavDisclosureGroupProps
  extends ak.RoleProps<"ul">, VariantProps<typeof navDisclosureGroup> {}

/**
 * A list of `NavDisclosure` sections in a shared frame with dividers between
 * them. It spans the nav's padding. Set `$fill` on it and on the `Nav` to grow
 * the open section into the height of a sidebar.
 * @example
 * <Nav aria-label="Docs" list={false}>
 *   <NavDisclosureGroup>
 *     <NavDisclosure button="Guides">
 *       <NavList><NavLink href="/install">Install</NavLink></NavList>
 *     </NavDisclosure>
 *     <NavDisclosure button="Components">
 *       <NavList><NavLink href="/button">Button</NavLink></NavList>
 *     </NavDisclosure>
 *   </NavDisclosureGroup>
 * </Nav>
 */
export function NavDisclosureGroup(props: NavDisclosureGroupProps) {
  const [variantProps, rest] = splitProps(props, navDisclosureGroup);
  return <ak.Role.ul {...navDisclosureGroup.jsx(variantProps)} {...rest} />;
}

// $slotSize sizes both the disclosure icon and its nested nav slots.
export interface NavDisclosureProps extends Omit<
  DisclosureProps<typeof navDisclosure>,
  "recipe" | "$iconSize"
> {
  /**
   * Button content, a custom element, or `NavDisclosureButton` props. When
   * omitted, children must include the button and content components.
   */
  button?: React.ReactNode | NavDisclosureButtonProps;
  /**
   * Custom content element or `NavDisclosureContent` props. Used when `button`
   * is set; defaults to content containing the children.
   */
  content?: React.ReactElement | NavDisclosureContentProps;
}

function NavDisclosureRoot(props: ak.RoleProps<"li">) {
  // Capture the store before nested providers replace the shared context.
  const disclosure = ak.useDisclosureContext();
  const ancestors = React.useContext(NavDisclosureContext);
  const disclosures = React.useMemo(() => {
    if (!disclosure) return ancestors;
    return [...ancestors, disclosure];
  }, [ancestors, disclosure]);
  return (
    <NavDisclosureContext.Provider value={disclosures}>
      <ak.Role.li {...props} />
    </NavDisclosureContext.Provider>
  );
}

/**
 * Discloses nested nav rows. The transparent root keeps the nav surface
 * visible.
 * @example
 * <Nav aria-label="Docs">
 *   <NavDisclosure button="Getting started">
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavDisclosure>
 * </Nav>
 * @example
 * <Nav aria-label="Docs">
 *   <NavDisclosure>
 *     <NavDisclosureButton>Getting started</NavDisclosureButton>
 *     <NavDisclosureContent>
 *       <NavList><NavLink href="/install">Install</NavLink></NavList>
 *     </NavDisclosureContent>
 *   </NavDisclosure>
 * </Nav>
 */
export function NavDisclosure({ button, content, ...props }: NavDisclosureProps) {
  return (
    <Disclosure
      recipe={navDisclosure}
      {...props}
      button={createOptionalRender(NavDisclosureButton, button)}
      content={createRender(NavDisclosureContent, content)}
      render={<NavDisclosureRoot render={props.render} />}
    />
  );
}

// The button content box clips, so a bar inside it could never show. Nav rows
// stack vertically, where control separators don't show.
export interface NavButtonProps extends Omit<
  ButtonProps<typeof navButton>,
  "recipe" | "bar" | "separator"
> {}

/**
 * Renders a standalone nav row. Use `NavSlot` for its icon, badge, avatar, or
 * shortcut, `NavButtonContent` for its label, and the `render` prop for a row
 * that should be an anchor.
 * @example
 * <NavButton render={<a href="/docs" />}>
 *   <NavButtonContent>Docs</NavButtonContent>
 * </NavButton>
 */
export function NavButton(props: NavButtonProps) {
  return <Button recipe={navButton} {...props} />;
}

export interface NavButtonContentProps extends ak.RoleProps<"span"> {}

/**
 * The label of a nav row.
 * @example
 * <NavButton render={<a href="/updates" />}>
 *   <NavButtonContent>Updates</NavButtonContent>
 *   <NavSlot $kind="box">
 *     <Badge $kind="solid" $round>3</Badge>
 *   </NavSlot>
 * </NavButton>
 */
export function NavButtonContent(props: NavButtonContentProps) {
  const [variantProps, rest] = splitProps(props, navButtonContent);
  return <ak.Role.span {...navButtonContent.jsx(variantProps)} {...rest} />;
}

export interface NavDisclosureButtonProps extends Omit<
  DisclosureButtonProps<typeof navDisclosureButton>,
  "recipe"
> {}

/**
 * Renders the button of a `NavDisclosure`. Its `icon` leads the label on the
 * nav's icon column. With an explicit `label`, children follow it, such as a
 * `NavSlot` with a count. The indicator defaults to `chevron-right-end` with an
 * icon and `chevron-right-start` without one.
 * @example
 * <Nav aria-label="Docs">
 *   <NavDisclosure
 *     button={
 *       <NavDisclosureButton label="Guides">
 *         <NavSlot $kind="box">
 *           <Badge $kind="solid" $round>3</Badge>
 *         </NavSlot>
 *       </NavDisclosureButton>
 *     }
 *   >
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavDisclosure>
 * </Nav>
 */
export function NavDisclosureButton({
  label,
  icon,
  indicator = isRenderable(icon) ? "chevron-right-end" : "chevron-right-start",
  ...props
}: NavDisclosureButtonProps) {
  const labelProps =
    label === undefined && isRenderable(props.children) ? { children: props.children } : label;
  const labelEl = createOptionalRender(DisclosureButtonLabel, labelProps);
  return (
    <DisclosureButton
      recipe={navDisclosureButton}
      icon={icon}
      indicator={indicator}
      {...props}
      label={
        labelEl
          ? React.cloneElement(labelEl, {
              children: <NavButtonContent>{labelEl.props.children}</NavButtonContent>,
            })
          : null
      }
    >
      {label !== undefined && props.children}
    </DisclosureButton>
  );
}

export interface NavDisclosureContentProps extends DisclosureContentProps {
  /**
   * Custom body element or `NavDisclosureContentBody` props. Defaults to a
   * `NavDisclosureContentBody` containing the content children.
   */
  body?: React.ReactElement | NavDisclosureContentBodyProps;
}

/**
 * Collapsible navigation rows with a vertical guide enabled by default. Wrap
 * links in a `NavList` inside the content.
 * @example
 * <Nav aria-label="Docs">
 *   <NavDisclosure
 *     button="Getting started"
 *     content={<NavDisclosureContent guide={false} />}
 *   >
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavDisclosure>
 * </Nav>
 */
export function NavDisclosureContent(props: NavDisclosureContentProps) {
  const body = createRender(NavDisclosureContentBody, props.body);
  return (
    // The guide and the markers of the navigation don't join the rows of a
    // disclosure, so its links keep their plain bars.
    <NavPiecesContext.Provider value={defaultPieces}>
      <DisclosureContent guide {...props} body={body} />
    </NavPiecesContext.Provider>
  );
}

export interface NavDisclosureContentBodyProps extends Omit<
  DisclosureContentBodyProps<typeof navDisclosureContentBody>,
  "recipe"
> {}

/**
 * Aligns nested navigation rows and applies their spacing. Created by
 * `NavDisclosureContent` unless its `body` prop supplies a replacement.
 * @example
 * <Nav aria-label="Docs">
 *   <NavDisclosure
 *     button="Getting started"
 *     content={{ body: <NavDisclosureContentBody /> }}
 *   >
 *     <NavList><NavLink href="/install">Install</NavLink></NavList>
 *   </NavDisclosure>
 * </Nav>
 */
export function NavDisclosureContentBody(props: NavDisclosureContentBodyProps) {
  return <DisclosureContentBody recipe={navDisclosureContentBody} {...props} />;
}

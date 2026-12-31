import * as ak from "@ariakit/react";
import type { VariantProps } from "clava";
import { cv, cx, splitProps } from "clava";
import * as React from "react";
import type { FramePaddingValue } from "./frame.tsx";
import { frame, frameBase, getFramePaddingClass } from "./frame.tsx";
import { LandmarkContext, useNestedLandmarks } from "./hooks.ts";
import { layer } from "./layer.tsx";
import { scroller } from "./scroller.tsx";
import type { GapValue } from "./ui.ts";
import { getGapLength, getPaddingValue, getSpacingValue } from "./ui.ts";

type ShellWidth = string | number;

/**
 * A page layout with a header, main content, footer, and up to two sidebars per
 * side. Closed or absent sidebars take no space.
 */
export const shell = cv({
  extend: [frame],
  class: [
    "ui-shell",
    // Keep motion and print overrides as classes so they sort after caller
    // styles.
    "motion-reduce:[--shell-motion:0]",
    "print:h-auto print:min-h-0",
  ],
  variants: {
    /**
     * Sets the base text size. Bar heights, sidebar rows, and spacing follow
     * it; `Prose` stays at 1rem unless `ShellMain` sets `$size`. `auto` uses
     * `sm`, so a top-level shell doesn't need `sm`. A nested shell takes the
     * text size around it, or the outer shell's size inside a sized
     * `ShellMain`, and keeps the bar heights of the outer shell. Use another
     * value to change a nested shell's size. Defaults to `auto`.
     */
    // Use rem for bar steps. Firefox resolves registered em lengths against the
    // parent font when the shell changes size. The leading restores shell line
    // height inside a resized main.
    $size: {
      auto: "ui-shell--size-auto",
      sm: "ui-shell--size-sm text-sm",
      md: "ui-shell--size-md text-base",
      lg: "ui-shell--size-lg text-lg",
    },
    /**
     * Sets what the content of this shell is centered on while main has free
     * space. `shell` counts the sidebars of this shell. `outer` also counts the
     * open sidebars of the outer shell, so a shell in a panel of the outer
     * main, such as a chat with its own settings sidebar in a tab panel, keeps
     * its content on the center of the outer shell. The outer shell is the
     * shell around this one when this shell is directly inside it, or else the
     * shell whose `ShellMain` holds it, through any wrappers. A shell with
     * `outer` centers on that shell only, not on shells further out. Keep the
     * same space between that main and this shell at both sides. The content
     * column of `ShellMainBody` is already centered on the outer shell, so use
     * `outer` for a shell that spans main, such as one in a panel or in
     * `ShellFull`. In that main, the folds of this shell take the timing of the
     * outer shell unless `$duration` sets its own. Defaults to `shell`.
     */
    $center: {
      shell: "",
      outer: "ui-shell-center-outer",
    },
    /**
     * Sets the duration of sidebar folds and content compensation. Numbers are
     * milliseconds. Zero and reduced motion disable these animations.
     */
    $duration(value?: string | number) {
      if (value == null) return;
      const duration = typeof value === "number" ? `${value}ms` : value;
      return { style: { "--shell-duration": duration } };
    },
    /**
     * Sets the default maximum width of the content areas in this shell's
     * header and footer, of a `ShellMain` in this shell, and of a `Shell`
     * directly inside it, where it is the box that holds that shell's sidebars
     * and main. The shell, its bars, and its own sidebars keep the full width.
     * Next to that inner shell, the areas in the bars take this width less the
     * bar's padding on each side, so they start where parts at the bar's edges
     * do, inside the box. With the default space of the bars, that is on the
     * rows of its sidebars. A `$maxWidth` on a bar or on `ShellMain` replaces
     * the default for that part. On the inner `Shell`, it sets the defaults for
     * that shell's parts, and the box keeps this width. `$show` on the inner
     * shell's sidebars measures that shell's full width, so keep it at or below
     * this width. Numbers count quarters of the shell's text size, like the
     * default spacing token. Other values must be CSS lengths, not percentages.
     */
    $maxWidth(value?: ShellWidth) {
      if (value == null) return;
      const width =
        typeof value === "number" ? `calc(var(--shell-header-step) * (${value}))` : value;
      return {
        class: "ui-shell--paged",
        style: { "--shell-max-width": width, "--shell-main-max-width": width },
      };
    },
  },
  defaultVariants: {
    $size: "auto",
    $center: "shell",
    $layer: "transparent",
    // Square page corners leave nested frames their own radius except along
    // edges. Inside a frame like a dialog the shell rounds concentrically.
    $rounded: "none",
    $p: "none",
  },
});

/**
 * A surface with one facing edge that preserves the nested frame border
 * channel.
 */
const seam = cv({
  extend: [frame],
  class: "rounded-none! ak-frame-border-0",
  variants: {
    /**
     * Sets the facing edge width in pixels. `true` means 1px; `false` means
     * zero. `inherit` uses the inherited edge color.
     */
    $border(value?: "inherit" | boolean | number) {
      if (value == null) return;
      if (value === "inherit") return "ak-edge-inherit";
      const width = typeof value === "boolean" ? Number(value) : value;
      return { style: { "--border-width": `${width}px` } };
    },
    /**
     * Draws the facing edge as a solid or a dashed border. To draw no edge, set
     * `$border` to `false`, like on other frames.
     */
    $borderType(value?: "border" | "dashed") {
      if (value === "border") {
        return ["ui-shell-facing-border", "[--shell-facing-border:var(--border-width)]"];
      }
      if (value === "dashed") {
        return cx(
          "ui-shell-facing-border",
          "border-dashed [--shell-facing-border:var(--border-width)]",
        );
      }
      // Another border type of a frame doesn't draw a one-sided edge.
      return "[--shell-facing-border:0px]";
    },
  },
  defaultVariants: {
    // Paint the layer so scrolling content does not show through bars and
    // sidebars.
    $layer: true,
    $border: true,
    $borderType(defaultValue) {
      // Frame's adaptive and inherited defaults do not draw one-sided edges.
      switch (defaultValue) {
        case "border":
        case "dashed":
          return defaultValue;
        default:
          return "border";
      }
    },
  },
});

/**
 * Default padding at the sides of a bar: the space above and below a default
 * control. Each bar reads it from its own space, so a bar that takes its space
 * from the shell header gets that header's space. The space rounds to a whole
 * pixel like the space in the bar's height, so the sides match the space above
 * and below a default control. The default three steps round like the main
 * gutter and the sidebar body's padding, so they all keep one edge.
 */
const barInsetDefault = "var(--shell-bar-inset)";

// Unrounded, like the spacing of the bar parts.
const barGapDefault = "calc(var(--spacing) * 2)";

/** The padding at the sides of a bar, apart from the space that `$p` sets. */
const barPaddingVariants = {
  /**
   * Sets the padding at the sides apart from `$p`, which still sets the height.
   * Numbers scale the spacing token and round to a whole pixel; strings pass
   * through as CSS lengths or expressions. `none` removes the padding. Defaults
   * to the space that `$p` sets.
   */
  $px(value?: FramePaddingValue) {
    return getFramePaddingClass(value);
  },
};

/**
 * Three columns keep the center aligned until a side needs more room. Content
 * minimums come from `1fr`; physical safe-area insets set the minimum side
 * padding. Without a center part, each side track fits its part, so a side part
 * can take the room that the other side part leaves before its content wraps.
 * Other content in the middle track needs a center part to stay centered. A
 * side part with `$grow` keeps its half. With a content area, the columns aim
 * the middle one at main's column instead. Every bar reads the sidebars,
 * because a selector can't let only the bars with an area through the shell's
 * reset without restyling what they hold on each toggle.
 */
const bar = cx(
  "ui-shell-bar ui-shell-slot-state",
  // As a class, this reset yields to safe-area padding from `shellFooter`.
  "py-0!",
);

/**
 * The 80% surface keeps text contrast above 7:1. Use an opaque fallback when
 * backdrop filters are unsupported or transparency is reduced. Backdrop filters
 * create stacking and fixed-position contexts; nested filters do not compose.
 */
const blur = cx(
  "backdrop-blur-md",
  // This class overrides the opaque background from `layer`.
  "bg-[color-mix(in_oklab,var(--ak-layer)_80%,transparent)]",
  "supports-[not(backdrop-filter:blur(1px))]:bg-(--ak-layer)",
  "[@media(prefers-reduced-transparency:reduce)]:bg-(--ak-layer)",
);

/** The settings of main that a content area in a bar needs to match. */
const barAreaVariants = {
  /**
   * Sets the main gutter that a content area in this bar uses to find main's
   * column. Set it to the same value as `$p` on `ShellMain`. The padding at the
   * bar's sides stays the smallest space at its edge. Numbers scale the spacing
   * token and round to a whole pixel, and they follow the element's text. So
   * when `ShellMain` sets `$size`, set a CSS length on both. Defaults to the
   * default main gutter.
   */
  $gutter(value?: "none" | (string & {}) | number) {
    if (value == null) return;
    return {
      style: {
        "--shell-gutter": getPaddingValue(value === "none" ? 0 : value),
      },
    };
  },
  /**
   * Sets the width of main's column that a content area in this bar aims for.
   * Set it to the same value as `$maxWidth` on `ShellMain`. Numbers scale the
   * spacing token, and they follow the element's text. So when `ShellMain` sets
   * `$size`, set a CSS length on both. Defaults to `$maxWidth` on the shell,
   * less the bar's padding on each side next to a shell directly inside it, or
   * to the shell's column, which follows `$size` on `ShellMain`.
   */
  $maxWidth(value?: ShellWidth) {
    if (value == null) return;
    return { style: { "--shell-main-max-width": getSpacingValue(value) } };
  },
};

/**
 * A shell header with three aligned sections and optional sticky positioning.
 */
export const shellHeader = cv({
  extend: [seam],
  class: [bar, "ui-shell-header"],
  variants: {
    ...barAreaVariants,
    ...barPaddingVariants,
    /**
     * Sets the space around the content, in whole steps of the spacing token
     * from 0 to 6. It pads the sides, and it makes the header as tall as a
     * default control plus this space above and below it. The facing edge adds
     * to that height. A taller part takes its extra height from the space. The
     * shell reads the height from this value to place sticky parts, so a CSS
     * length goes to `$px`, which sets only the sides. Defaults to 3.
     */
    $p: {
      0: "ui-shell-header--p-0",
      1: "ui-shell-header--p-1",
      2: "ui-shell-header--p-2",
      3: "ui-shell-header--p-3",
      4: "ui-shell-header--p-4",
      5: "ui-shell-header--p-5",
      6: "ui-shell-header--p-6",
    },
    /**
     * Draws the facing edge. `true` draws 1px; `false` draws none. `inherit`
     * uses the inherited edge color and width. The edge adds to the height that
     * `$p` sets. The shell reads that sum to place sticky parts, so each width
     * has its own rule. To add a width, add a value here, and copy the rule of
     * the `true` value in shell.css with that width.
     */
    $border: {
      true: "ui-shell-header--border-true",
      false: "ui-shell-header--border-false",
      inherit: "ui-shell-header--border-inherit ak-edge-inherit",
    },
    /**
     * Keeps the header in view within its row and reserves its space. Sticky
     * sidebars and anchors use its height as an offset. Defaults to `true`.
     */
    $sticky: "ui-shell-header--sticky",
    /**
     * Blurs the page behind a translucent surface. Uses an opaque surface when
     * backdrop filters are unsupported or transparency is reduced.
     */
    $blur: blur,
    /**
     * Moves the center section to a full-width second row below 40rem. The
     * header grows by that row, but the shell still reads the height that `$p`
     * sets. So parts that stick below a sticky header keep the offset of one
     * row. A center section in a content area keeps its row even when CSS hides
     * it, so render it only where it shows.
     */
    $stackCenter: "ui-shell-header--stack-center",
  },
  defaultVariants: {
    $sticky: true,
    $p: 3,
    $px: barInsetDefault,
    $gap: barGapDefault,
  },
});

/**
 * A header or footer section that preserves its content width by default. Next
 * to a content area, tracks have no gaps, so an empty side track doesn't move
 * the area off the column. Each part keeps the space itself.
 */
export const shellBarPart = cv({
  class: "ui-shell-bar-part",
  variants: {
    /**
     * Lets the section shrink below its content width. Use `truncate` on text
     * and `min-w-0` or an explicit width on controls. WebKit clips focus rings
     * at the section edge. Use an overflow menu for controls that must remain
     * reachable.
     */
    $shrink: {
      true: "ui-shell-bar-part--shrink-true",
      false: "ui-shell-bar-part--shrink-false",
    },
    /** Fills the section's track instead of using its resting alignment. */
    $grow: {
      true: "ui-shell-bar-part--grow-true justify-self-stretch",
    },
  },
});

/**
 * A side part alone in a bar spans the bar, not only its side track. So its
 * content wraps only when the bar has no more room.
 */
const loneSidePart = cx(
  // Use a class so `shellStart` and `shellEnd` can override the full span.
  "[.ui-shell-bar>&:only-child]:col-span-full",
);

/** The start section of a shell header, footer, or main header. */
export const shellStart = cv({
  extend: [shellBarPart],
  class: [
    "ui-shell-start",
    // This class overrides `loneSidePart` to reserve the start column.
    "[.ui-shell-main-header:has(>.ui-shell-bar-part)>&]:col-1 [.ui-shell-bar>.ui-shell-main-band>&]:col-1",
    loneSidePart,
  ],
  variants: {
    // The track also holds the part's margin, so the cap leaves room for it.
    $shrink: {
      true: "ui-shell-start--shrink-true",
    },
    /** Fills the part's track instead of resting at the bar's start edge. */
    $grow: { false: "justify-self-start" },
  },
});

/** The center section of a shell header, footer, or main header. */
export const shellCenter = cv({
  extend: [shellBarPart],
  class: "ui-shell-center",
  variants: {
    /**
     * Gives the center twice the free width. It stays centered while both sides
     * fit within one quarter. Set `$shrink` on both sides for exact centering.
     * Avoid `$shrink` on this section: it fixes the columns at a 1:2:1 ratio.
     */
    $grow: { false: "justify-self-center" },
  },
});

/** The end section of a shell header, footer, or main header. */
export const shellEnd = cv({
  extend: [shellBarPart],
  class: [
    "ui-shell-end",
    // This class overrides `loneSidePart` to reserve the end column.
    "[.ui-shell-main-header:has(>.ui-shell-bar-part)>&]:col-3 [.ui-shell-bar>.ui-shell-main-band>&]:col-3",
    loneSidePart,
  ],
  variants: {
    // The track also holds the part's margin, so the cap leaves room for it.
    $shrink: {
      true: "ui-shell-end--shrink-true",
    },
    /** Fills the part's track instead of resting at the bar's end edge. */
    $grow: { false: "justify-self-end" },
  },
});

/**
 * A shell footer with three aligned sections and device-safe bottom spacing.
 */
export const shellFooter = cv({
  extend: [seam],
  class: [
    bar,
    "ui-shell-footer",
    // These classes override `bar` padding to preserve the bottom safe area.
    "pbs-0! pbe-[env(safe-area-inset-bottom)]!",
  ],
  variants: {
    ...barAreaVariants,
    ...barPaddingVariants,
    /**
     * Sets the space around the content, in whole steps of the spacing token
     * from 0 to 6. It pads the sides, and it makes the footer as tall as a
     * default control plus this space above and below it. The facing edge adds
     * to that height. A taller part takes its extra height from the space. The
     * shell reads the height from this value to place parts above a sticky
     * footer, so a CSS length goes to `$px`, which sets only the sides.
     * Defaults to 3.
     */
    // Only sticky footers need to reserve space for parts above them.
    $p: {
      0: "ui-shell-footer--p-0",
      1: "ui-shell-footer--p-1",
      2: "ui-shell-footer--p-2",
      3: "ui-shell-footer--p-3",
      4: "ui-shell-footer--p-4",
      5: "ui-shell-footer--p-5",
      6: "ui-shell-footer--p-6",
    },
    /**
     * Draws the facing edge. `true` draws 1px; `false` draws none. `inherit`
     * uses the inherited edge color and width. The edge adds to the height that
     * `$p` sets. The shell reads that sum to place parts above a sticky footer,
     * so each width has its own rule. To add a width, add a value here, and
     * copy the rule of the `true` value in shell.css with that width.
     */
    $border: {
      true: "ui-shell-footer--border-true",
      false: "ui-shell-footer--border-false",
      inherit: "ui-shell-footer--border-inherit ak-edge-inherit",
    },
    /**
     * Keeps the footer in view at the bottom of the scroll area. Sticky
     * sidebars stop above it, and main content scrolls focused elements above
     * it. Defaults to `false`.
     */
    $sticky: "ui-shell-footer--sticky",
    /**
     * Blurs the page behind a translucent surface. Uses an opaque surface when
     * backdrop filters are unsupported or transparency is reduced.
     */
    $blur: blur,
  },
  defaultVariants: {
    $p: 3,
    $px: barInsetDefault,
    $gap: barGapDefault,
  },
});

/**
 * A sidebar column that folds to zero width while its panel keeps its full
 * width. Reopening animates without an entrance animation on first render.
 * Mirror the panel's `data-open` on the column so it renders in place while the
 * panel is still streaming in.
 */
export const shellSidebar = cv({
  class: "ui-shell-sidebar ui-shell-slot-state flex-col",
  variants: {
    /**
     * Chooses the side. Up to two columns per side follow their DOM order: the
     * first start column is outermost and the first end column is innermost.
     */
    $side: {
      start: "ui-shell-sidebar--side-start",
      end: "ui-shell-sidebar--side-end",
    },
    /**
     * Sets this sidebar's width and publishes it to the shell. `3xs` fits a
     * rail of square icon buttons in a vertical button group at any shell size.
     * Defaults to `md` (16rem), which fits the navigation of an app.
     */
    $width: {
      "3xs": "ui-shell-sidebar--width-3xs",
      xs: "ui-shell-sidebar--width-xs",
      sm: "ui-shell-sidebar--width-sm",
      md: "ui-shell-sidebar--width-md",
      lg: "ui-shell-sidebar--width-lg",
      xl: "ui-shell-sidebar--width-xl",
    },
    /**
     * Shows an open sidebar at or above a named shell-container width: `md`,
     * `3xl`, `4xl`, `5xl`, or `6xl`. Prefix the name with `max-` to show it
     * only below that width. `true` allows every width; `false` hides it at
     * every width. Defaults to `3xl` (48rem). To add a size, add its value here
     * and its rules in shell.css, where `--shell-breakpoint` lists the sizes.
     */
    $show: {
      // The extra class outranks the column width, so the column folds outside
      // its range whatever its panel state.
      true: "",
      false: "ui-shell-sidebar--show-false",
      md: "ui-shell-sidebar--show-md",
      "3xl": "ui-shell-sidebar--show-3xl",
      "4xl": "ui-shell-sidebar--show-4xl",
      "5xl": "ui-shell-sidebar--show-5xl",
      "6xl": "ui-shell-sidebar--show-6xl",
      "max-md": "ui-shell-sidebar--show-max-md",
      "max-3xl": "ui-shell-sidebar--show-max-3xl",
      "max-4xl": "ui-shell-sidebar--show-max-4xl",
      "max-5xl": "ui-shell-sidebar--show-max-5xl",
      "max-6xl": "ui-shell-sidebar--show-max-6xl",
    },
    /**
     * Keeps the panel in place while the column folds, so main uncovers the
     * panel when the sidebar opens and covers it when the sidebar closes. Main
     * also covers the edge of the panel that faces it until the column is fully
     * open, so that edge shows only at rest. A sidebar that main uncovers
     * usually has no edge: set `$border` to `false` on its panel. `zoom` also
     * brings the panel forward: it fades in and grows from 95% to its full
     * size, from its top corner at the outer side of the shell. The panel keeps
     * a scale when it is open, so it is the containing block of fixed elements
     * inside it. Without `$reveal`, the panel moves with the edge that faces
     * main. Defaults to `false`.
     */
    $reveal: {
      true: "ui-shell-sidebar--reveal-place",
      zoom: "ui-shell-sidebar--reveal-place ui-shell-sidebar--reveal-zoom",
    },
    /** Selects the first row the sidebar spans. Defaults to `main`. */
    $from: {
      main: "ui-shell-sidebar--from-main row-[main-start/body-end]",
      intro: "ui-shell-sidebar--from-intro row-[intro-start/body-end]",
      body: "ui-shell-sidebar--from-body row-[body]",
    },
    /** Keeps the panel below the sticky headers that span its column. */
    $sticky: "ui-shell-sidebar--sticky",
  },
  defaultVariants: {
    $side: "start",
    $width: "md",
    $show: "3xl",
    $from: "main",
    $sticky: true,
  },
});

/** A sidebar panel that keeps its full width while its column folds. */
export const shellSidebarPanel = cv({
  extend: [seam],
  class: "ui-shell-sidebar-panel flex-col",
  defaultVariants: { $p: "none" },
});

/** A fixed header above the scrollable sidebar body. */
export const shellSidebarHeader = cv({
  extend: [seam],
  class: "ui-shell-sidebar-header",
  variants: {
    ...barPaddingVariants,
    /**
     * Sets the space around the content, in whole steps of the spacing token
     * from 0 to 6. It pads the sides, and it makes the header as tall as a
     * default control plus this space above and below it. The facing edge adds
     * to that height. A taller part takes its extra height from the space.
     * Defaults to the space of the shell header, or to 3 without one. At the
     * default 3, the sides match the default padding of the sidebar body. At
     * another space, set the same `$p` on the sidebar body to keep header and
     * body content on one edge.
     */
    $p: {
      0: "ui-shell-sidebar-header--p-0",
      1: "ui-shell-sidebar-header--p-1",
      2: "ui-shell-sidebar-header--p-2",
      3: "ui-shell-sidebar-header--p-3",
      4: "ui-shell-sidebar-header--p-4",
      5: "ui-shell-sidebar-header--p-5",
      6: "ui-shell-sidebar-header--p-6",
    },
  },
  defaultVariants: {
    $px: barInsetDefault,
    // The body scrolls between the bars, so they can show the sidebar surface
    // without repainting it. Use $layer to opt into a fill.
    $layer: "transparent",
  },
});

/**
 * The scrollable center of a sidebar panel. A direct vertical `Nav` with
 * `$cover` spans the body's padding, so edge bars cover the facing edge of the
 * sidebar while the body touches it, and a direct `Nav` with `$fill` takes the
 * body's height.
 */
export const shellSidebarBody = cv({
  extend: [frameBase, scroller],
  class: "ui-shell-sidebar-body",
  defaultVariants: { $p: 3 },
});

/** A fixed footer below the scrollable sidebar body. */
export const shellSidebarFooter = cv({
  extend: [seam],
  class: "ui-shell-sidebar-footer flex-none",
  defaultVariants: { $p: 3, $layer: "transparent" },
});

/**
 * A content grid with named columns. Children occupy `content`; use `Prose` for
 * text because grid-item margins do not collapse. A `Prose` child that holds
 * main bands lays out on the same columns, so its text stays in `content` and
 * each band takes its own columns. A main header with side parts has no named
 * columns, so a `Prose` in it stays a column. Unequal gutters keep content
 * centered in the shell; compensation decreases before the content narrows.
 */
const content = cx(
  "ui-shell-content-grid",
  // A cover child must reach the edge, so this uses the track gutter when the
  // part has one. The bracket form sorts after ak-frame-p-0, so an
  // ak-frame-p-0 class doesn't remove this padding.
  // oxlint-disable-next-line tailwindcss/enforce-canonical -- ak-frame-p-(...) sorts before ak-frame-p-0
  "ak-frame-p-[var(--shell-track-gutter,var(--shell-gutter))]",
  // Use a class so print styles override caller clipping.
  "print:overflow-visible",
  // Keep these as classes to sort with child utilities. Bands and side parts
  // set their own minimum widths. :where() keeps specificity at one class.
  "*:col-[content] *:not-[:where(.ui-shell-main-band,.ui-shell-bar-part)]:min-w-0",
);

const contentVariants = {
  /**
   * Sets the vertical space between children. Numbers scale the spacing token.
   * By default, and with `auto` or `true`, it is 6. `false` and `0` remove it,
   * and `unset` leaves it to the CSS.
   */
  $gap(value?: GapValue) {
    const length = getGapLength(value, getSpacingValue);
    if (length == null) return;
    return { style: { "--shell-content-gap": length } };
  },
  /**
   * Sets the maximum width of a centered content column. Numbers scale the
   * spacing token. Defaults to `$maxWidth` on the shell, or to 42rem, or 42em
   * when `ShellMain` sets `$size`.
   */
  $maxWidth(value?: ShellWidth) {
    if (value == null) return;
    return { style: { "--shell-main-max-width": getSpacingValue(value) } };
  },
  /**
   * Sets the minimum content gutter. Unless main sets `$py`, it also sets the
   * space above and below the body without an intro, and below the body after
   * an intro that sets `$py`. After an intro, the body starts three bar steps
   * below it, and the intro sets its own space with `$py`. Numbers scale the
   * spacing token and round to a whole pixel. Inherits from main by default.
   * `none` removes the space; `unset` leaves the CSS gutter unchanged.
   */
  $p(value?: "unset" | "none" | (string & {}) | number) {
    if (value == null) return;
    if (value === "unset") return;
    return {
      style: {
        "--shell-gutter": getPaddingValue(value === "none" ? 0 : value),
      },
    };
  },
};

/**
 * The main landmark, sharing the shell columns and rows without containment.
 * It's a style container named `shell-main`, which a shell inside it with
 * `$center="outer"` queries. A container name of your own replaces that name,
 * so keep `shell-main` in the list, such as `[container-name:shell-main_list]`.
 */
export const shellMain = cv({
  class: "ui-shell-main ui-shell-slot-state",
  variants: {
    /**
     * Sets the text size of main and a column of 42em, and `Prose` inside main
     * follows that text. Bars and sidebars keep the shell's size. `auto` leaves
     * the shell's text and the shell's column, and `Prose` stays at 1rem. `lg`
     * uses `$minSize` when the shell is narrower than 40rem. A shell inside a
     * sized main doesn't pass the size on. Defaults to `md`, the size of
     * reading pages, such as docs and articles. Use `auto` for an app screen
     * that keeps the text of the shell.
     */
    $size: {
      auto: "",
      sm: "ui-shell-main--sized-main ui-shell-main--size-sm text-sm",
      md: "ui-shell-main--sized-main ui-shell-main--size-md text-base",
      lg: "ui-shell-main--sized-main ui-shell-main--size-lg text-lg",
    },
    /**
     * Sets the text size of a `$size="lg"` main when the shell is narrower than
     * 40rem. Use `lg` to keep the large text there. Other sizes don't change.
     * In a directly nested shell, this measures the outer shell. Defaults to
     * `md`.
     */
    $minSize: {
      md: "",
      lg: "",
    },
    /**
     * Sets the shared main gutter. Numbers scale the spacing token, so they
     * follow the text of main, and round to a whole pixel. A CSS length can use
     * container queries on the nearest shell. Defaults to 3, measured at the
     * shell's text size. Use `$py` to set the space above and below the parts
     * apart from it.
     */
    $p(value?: "unset" | "none" | (string & {}) | number) {
      return contentVariants.$p(value);
    },
    /**
     * Sets the space above the intro, or above the body without an intro, and
     * below the body. Numbers scale the spacing token; other values must be CSS
     * lengths, not percentages. Defaults to `gutter`: without an intro, the
     * body uses its gutter on both edges. With an intro, the intro uses its own
     * `$py`. When that is `auto`, the body ends with the space above the intro,
     * so the page ends with the space it starts with. Otherwise, the body ends
     * with its gutter. Any value other than `gutter` sets the space below the
     * body, with or without an intro. `none` removes the space.
     */
    $py(value?: "gutter" | "none" | (string & {}) | number) {
      if (value == null) return;
      if (value === "gutter") return;
      // The registered length resolves relative units at main.
      return {
        style: {
          "--shell-main-py-length": getSpacingValue(value === "none" ? 0 : value),
          "--shell-main-py": "var(--shell-main-py-length)",
        },
      };
    },
    /**
     * Sets the shared maximum content width. Numbers scale the spacing token.
     * Parts can override it with `$maxWidth`. Prefer lengths for alignment:
     * percentages resolve against each part, and header or intro widths can
     * include sidebars. Defaults to `$maxWidth` on the shell, or to 42rem, or
     * 42em with `$size`.
     */
    $maxWidth(value?: ShellWidth) {
      return contentVariants.$maxWidth(value);
    },
  },
  defaultVariants: {
    $size: "md",
    $minSize: "md",
    $py: "gutter",
    // Match the bar inset of three steps at a quarter of the shell font size
    // each, even when main overrides that size.
    $p(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (variants.$size === "auto") return 3;
      return "round(calc(var(--shell-header-step)*3),1px)";
    },
  },
  refine({ variants, addClass }) {
    if (variants.$size !== "lg") return;
    if (variants.$minSize !== "md") return;
    // A small shell can't hold 42em at this text either, so main and the bars
    // stay on the same edges.
    addClass("@max-[40rem]/shell:text-base");
  },
});

/**
 * A main header that spans adjacent unoccupied end columns and can stay in
 * view.
 */
export const shellMainHeader = cv({
  extend: [seam],
  class: [content, "ui-shell-main-header"],
  variants: {
    ...contentVariants,
    /**
     * Sets the space above and below the content, in whole steps of the spacing
     * token from 0 to 6. It makes the header as tall as a default control plus
     * this space above and below it. The facing edge adds to that height. A
     * taller part takes its extra height from the space. At the sides, the
     * smallest space at the edge grows or shrinks by the difference from the
     * default 3, and the content keeps the main gutter. The shell reads the
     * height from this value to place sticky parts, so a CSS length goes to
     * `$px`, which sets only the gutter. Defaults to the space of the shell
     * header, or to 3 without one.
     */
    // Publish spacing and edge only for sticky headers that need clearance
    // below. Changing inherited values on the shell restyles every part.
    $p: {
      0: "ui-shell-main-header--p-0",
      1: "ui-shell-main-header--p-1",
      2: "ui-shell-main-header--p-2",
      3: "ui-shell-main-header--p-3",
      4: "ui-shell-main-header--p-4",
      5: "ui-shell-main-header--p-5",
      6: "ui-shell-main-header--p-6",
    },
    /**
     * Draws the facing edge. `true` draws 1px; `false` draws none. `inherit`
     * uses the inherited edge color and width. The edge adds to the height that
     * `$p` sets. The shell reads that sum to place sticky parts, so each width
     * has its own rule. To add a width, add a value here, and copy the rule of
     * the `true` value in shell.css with that width.
     */
    $border: {
      true: "ui-shell-main-header--border-true",
      false: "ui-shell-main-header--border-false",
      inherit: "ui-shell-main-header--border-inherit ak-edge-inherit",
    },
    /**
     * Sets the minimum content gutter apart from `$p`, which still sets the
     * height. Numbers scale the spacing token and round to a whole pixel.
     * Defaults to the main gutter, with the smallest space at the edge adjusted
     * for the space that `$p` sets. `none` removes the gutter; `unset` keeps
     * the default.
     */
    $px(value?: FramePaddingValue) {
      if (value == null) return;
      if (value === "unset") return;
      const gutter = getPaddingValue(value === "none" ? 0 : value);
      return {
        style: { "--shell-gutter": gutter, "--shell-track-gutter": gutter },
      };
    },
    /**
     * Keeps the main header below the shell's sticky headers. With a non-sticky
     * `ShellHeader`, the main header takes the top once the header scrolls
     * away. Defaults to true.
     */
    $sticky: "ui-shell-main-header--sticky",
    /**
     * Shows the header at or above a named shell-container width: `md`, `3xl`,
     * `4xl`, `5xl`, or `6xl`. Prefix the name with `max-` to show it only below
     * that width. `true` keeps it at every width; `false` hides it at every
     * width. A hidden header takes no space and has no sticky offset. Defaults
     * to `true`. To add a size, add its value here and its rules in shell.css,
     * like a size of `$show` on `ShellSidebar`.
     */
    $show: {
      true: "",
      false: "ui-shell-main-header--show-false hidden",
      md: "ui-shell-main-header--show-md",
      "3xl": "ui-shell-main-header--show-3xl",
      "4xl": "ui-shell-main-header--show-4xl",
      "5xl": "ui-shell-main-header--show-5xl",
      "6xl": "ui-shell-main-header--show-6xl",
      "max-md": "ui-shell-main-header--show-max-md",
      "max-3xl": "ui-shell-main-header--show-max-3xl",
      "max-4xl": "ui-shell-main-header--show-max-4xl",
      "max-5xl": "ui-shell-main-header--show-max-5xl",
      "max-6xl": "ui-shell-main-header--show-max-6xl",
    },
    /** Blurs the page behind the header through a translucent surface. */
    $blur: blur,
  },
  defaultVariants: { $sticky: true, $show: true },
});

/** The introduction inside the main landmark, above its body. */
export const shellMainIntro = cv({
  extend: [frameBase],
  class: [content, "ui-shell-main-intro"],
  variants: {
    ...contentVariants,
    /**
     * Sets the space above and below the intro. Before a body, which always
     * starts three bar steps lower, the intro ends that much earlier, so the
     * space below the intro is the same up to the body's content. A space
     * smaller than three bar steps leaves those three steps. Numbers scale the
     * spacing token; other values must be CSS lengths, not percentages.
     * Defaults to `auto`, the same space on both edges, which grows with the
     * width of the intro: open sidebars beside it reduce the space, and
     * adjacent end sidebars that start at the body don't. With `auto`, the body
     * ends with the same space, `$py` on main replaces the space above the
     * intro and below the body when set, and fragment targets in the intro
     * otherwise clear the largest space. Other values don't reach the body,
     * which then ends with `$py` on main, or with its gutter, so set the same
     * value on `ShellMain`. `gutter` uses the gutter on both edges. `none`
     * removes the space, so `py-*`, `pt-*`, and `pb-*` can set it. The body
     * still adds its three bar steps below `pb-*`. These classes don't reach
     * the body or move fragment targets, so set `pb-*` on the body to match the
     * space above, and use a value when the intro has targets.
     */
    $py(value?: "auto" | "gutter" | "none" | (string & {}) | number) {
      if (value == null) return;
      if (value === "auto") return;
      const space =
        value === "gutter" ? "var(--shell-gutter)" : getSpacingValue(value === "none" ? 0 : value);
      return {
        // The body after this intro can't read the value, so it keeps its own
        // end instead of the fluid space.
        class: "ui-shell-main-intro--py",
        style: {
          // The registered length resolves relative units at the intro, and it
          // replaces the space above that main sets.
          "--shell-main-py-length": space,
          "--shell-main-py": "var(--shell-main-py-length)",
          "--shell-main-intro-space": "var(--shell-main-py-length)",
        },
      };
    },
  },
  defaultVariants: { $p: "unset", $py: "auto" },
});

/** The main content grid, excluding the end sidebar columns. */
export const shellMainBody = cv({
  extend: [frameBase],
  class: [content, "ui-shell-main-body"],
  variants: {
    ...contentVariants,
    /**
     * Sets what the content column is centered on while the body has free
     * space. `shell` counts the sidebars of the shell when the body is directly
     * inside `ShellMain`. Behind a wrapper in `ShellMain`, such as in a tab
     * panel, the body can't read the sidebars, so it centers the column on the
     * wrapper. `outer` makes that body ask the nearest `ShellMain` for its open
     * sidebars, so the column stays on the center of the shell. Keep the same
     * space between that main and the body at both sides. It has no effect on a
     * body directly inside `ShellMain`. Defaults to `shell`.
     */
    $center: {
      shell: "",
      outer: "ui-shell-main-body--center-outer",
    },
  },
  defaultVariants: { $p: "unset", $center: "shell" },
});

/**
 * A band across named main columns. Children fill its width. Limit nesting to
 * two levels to avoid WebKit hangs. A `Prose` that holds bands in a main
 * header, intro, or body counts as a level. Query containers, auto margins, and
 * inline padding break column alignment. In a bar, or a main header with side
 * parts, the band is a content area in the middle track, which has no named
 * columns, so it can't hold other bands. Its width doesn't depend on its
 * content, so a side part can take room from it. A `min-w-*` class stops it.
 * https://bugs.webkit.org/show_bug.cgi?id=268595
 *
 * A band is a layer, not a frame. Its children sit in grid columns, not inside
 * frame padding, so a frame in a band takes its corners from the frame around
 * the band, such as the main body. A `$cover` frame would cover that frame too,
 * past the columns of the band, so put it in a frame inside the band.
 */
const mainBand = cv({
  extend: [layer],
  class: [
    "ui-shell-main-band",
    // Keep these as classes to sort with child utilities. Bar parts keep their
    // content minimum unless $shrink is set.
    "*:col-span-full *:not-[:where(.ui-shell-bar-part)]:min-w-0",
  ],
  variants: {
    /**
     * Sets the padding above and below the band. Numbers scale the spacing
     * token and round to a whole pixel; strings pass through as raw lengths or
     * expressions. The band has no inline padding, which would move its
     * columns.
     */
    $py(value?: string | number) {
      if (value == null) return;
      return {
        class: "py-(--shell-band-py)",
        style: { "--shell-band-py": getPaddingValue(value) },
      };
    },
  },
  // Open a color context without painting over the parent surface.
  defaultVariants: { $layer: "transparent" },
});

/** The centered content column, including inside a wider main band. */
export const shellContent = cv({
  extend: [mainBand],
  class: "ui-shell-content",
});

/** Extends one step beyond the centered content column. */
export const shellPopout = cv({
  extend: [mainBand],
  class: "ui-shell-popout",
});

/** Extends beyond the popout column while leaving the outer gutters. */
export const shellFeature = cv({
  extend: [mainBand],
  class: "ui-shell-feature",
});

/**
 * Extends beyond the feature column to the widest span centered on the content
 * column. Sidebar compensation stays outside it, so it matches the full band
 * when no sidebar offsets the content.
 */
export const shellWide = cv({
  extend: [mainBand],
  class: "ui-shell-wide",
});

/** Fills the main section width, including its outer gutters. */
export const shellFull = cv({
  extend: [mainBand],
  class: "ui-shell-full",
});

export interface ShellProps extends ak.RoleProps<"div">, VariantProps<typeof shell> {}

/**
 * Assembles a header, up to two sidebars per side, a main area and a footer
 * from optional parts, in one CSS grid. Each sidebar declares its width and the
 * header declares its height. Parts must be direct children and place
 * themselves by kind and side, so DOM order is free for reading order. A nested
 * shell takes the main cell of the shell around it. `$maxWidth` holds the
 * sidebars and main of a directly nested shell in a centered box, while the
 * bars keep the full width and line up their content areas with the box. A
 * nested shell with `$center="outer"` keeps its content on the center of the
 * outer shell, also when it's in a panel inside the outer `ShellMain`. A
 * directly nested shell isn't a size container, so an outer sidebar fold
 * doesn't restyle it on each frame. Its parts take its size from the outer
 * shell without the outer sidebars that show. Inside it, `@3xl/shell:` classes
 * measure the outer shell, so use `ui-shell-3xl:` and `ui-shell-max-3xl:` in
 * its header and footer.
 * @example
 * <Shell>
 *   <ShellHeader>
 *     <ShellStart>Docs</ShellStart>
 *   </ShellHeader>
 *   <ShellMain>
 *     <ShellMainBody><h1>Getting started</h1></ShellMainBody>
 *   </ShellMain>
 *   <ShellFooter>
 *     <ShellCenter>Ariakit</ShellCenter>
 *   </ShellFooter>
 * </Shell>
 */
export function Shell(props: ShellProps) {
  const [variantProps, rest] = splitProps(props, shell);
  return <ak.Role.div {...shell.jsx(variantProps)} {...rest} />;
}

export interface ShellPartProps extends ak.RoleProps<"div">, VariantProps<typeof shellStart> {}

type BarPartRecipe = typeof shellStart;

/** Renders a header, footer, or main header part with its recipe. */
function renderPartCell(recipe: BarPartRecipe, props: ShellPartProps) {
  const [variantProps, rest] = splitProps(props, recipe);
  return <ak.Role.div {...recipe.jsx(variantProps)} {...rest} />;
}

/**
 * The start part of a `ShellHeader`, `ShellFooter`, or `ShellMainHeader`: a
 * flex cell at the start edge that keeps its content minimum unless it says it
 * can shrink. In a `ShellContent` or a wider band in a bar, it sits at the
 * start of that area instead. For a sidebar, use `ShellSidebar` with
 * `$side="start"`.
 * @example
 * <Shell>
 *   <ShellHeader>
 *     <ShellStart $shrink>Docs</ShellStart>
 *   </ShellHeader>
 * </Shell>
 * @example
 * // The breadcrumb scrolls when the start shrinks, so the end stays in view.
 * <Shell>
 *   <ShellHeader>
 *     <ShellStart $shrink>
 *       <Breadcrumb aria-label="Breadcrumb" $scroll>…</Breadcrumb>
 *     </ShellStart>
 *     <ShellEnd>…</ShellEnd>
 *   </ShellHeader>
 * </Shell>
 */
export function ShellStart(props: ShellPartProps) {
  return renderPartCell(shellStart, props);
}

/**
 * The center part of a `ShellHeader`, `ShellFooter`, or `ShellMainHeader`: a
 * flex cell on the part's middle while both sides fit, moved over when a side
 * needs more than its half. This isn't main's column. To align with that
 * column, use `ShellContent` instead. Render one of them, because they share a
 * track. In a `ShellContent` or a wider band in a bar, it sits on the middle of
 * that area.
 * @example
 * <Shell>
 *   <ShellHeader>
 *     <ShellCenter $grow>Docs</ShellCenter>
 *   </ShellHeader>
 * </Shell>
 */
export function ShellCenter(props: ShellPartProps) {
  return renderPartCell(shellCenter, props);
}

/**
 * The end part of a `ShellHeader`, `ShellFooter`, or `ShellMainHeader`: a flex
 * cell at the end edge that keeps its content minimum unless it says it can
 * shrink. In a `ShellContent` or a wider band in a bar, it sits at the end of
 * that area instead. For a sidebar, use `ShellSidebar` with `$side="end"`.
 * @example
 * <Shell>
 *   <ShellHeader>
 *     <ShellEnd>Account</ShellEnd>
 *   </ShellHeader>
 * </Shell>
 */
export function ShellEnd(props: ShellPartProps) {
  return renderPartCell(shellEnd, props);
}

export interface ShellHeaderProps
  extends ak.RoleProps<"header">, VariantProps<typeof shellHeader> {}

/**
 * The top bar of a shell, sticky by default. `$p` sets the space around its
 * content: the padding at the sides, and the height, which is a default control
 * plus that space above and below it, plus the border. Its parts, `ShellStart`,
 * `ShellCenter` and `ShellEnd`, sit at the start, on the middle and at the end.
 * Render them in that order: a part after a later one wraps to a new row. To
 * align content with main's column, render `ShellContent` or a wider band
 * instead of `ShellCenter`. It aligns while it has room, and the edge next to a
 * wide side part moves to make room.
 *
 * Use `portal` for overlays to escape the bar's stacking context. Portalled
 * elements no longer inherit the shell's tokens.
 * @example
 * <Shell>
 *   <ShellHeader $blur>
 *     <ShellStart>Docs</ShellStart>
 *     <ShellEnd><a href="/help">Help</a></ShellEnd>
 *   </ShellHeader>
 * </Shell>
 */
export function ShellHeader(props: ShellHeaderProps) {
  const [variantProps, rest] = splitProps(props, shellHeader);
  return <ak.Role.header {...shellHeader.jsx(variantProps)} {...rest} />;
}

export interface ShellFooterProps
  extends ak.RoleProps<"footer">, VariantProps<typeof shellFooter> {}

/**
 * The bottom bar of a shell. `$p` sets the space around its content, like in
 * `ShellHeader`. It is static by default, and a sticky sidebar body ends above
 * it at the end of the page. Set `$sticky` to keep it at the bottom of the
 * viewport, such as for a message composer; sticky sidebars and scrolled-to
 * elements then end above it. Its parts are `ShellStart`, `ShellCenter` and
 * `ShellEnd`, in that order. To align content with main's column, render
 * `ShellContent` or a wider band instead of `ShellCenter`.
 * @example
 * <Shell>
 *   <ShellFooter>
 *     <ShellStart>Ariakit</ShellStart>
 *     <ShellEnd><a href="/help">Help</a></ShellEnd>
 *   </ShellFooter>
 * </Shell>
 */
export function ShellFooter(props: ShellFooterProps) {
  const [variantProps, rest] = splitProps(props, shellFooter);
  return <ak.Role.footer {...shellFooter.jsx(variantProps)} {...rest} />;
}

export interface ShellMainIntroProps
  extends ak.RoleProps<"div">, VariantProps<typeof shellMainIntro> {}

/**
 * An introduction inside `ShellMain`, before `ShellMainBody`. Its content
 * aligns with the body, and its surface spans the adjacent end columns whose
 * sidebars start at the body. Direct element children use the centered content
 * column; named main bands can select a wider span. `$py` sets the space above
 * it and the space between it and the body. By default, this space grows with
 * the width of the intro, so open sidebars beside it reduce the space, and the
 * body ends with the same space. It sets no text styles, so banners, images,
 * and controls keep their size unless `ShellMain` sets `$size`. Put a title in
 * `Prose`.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainIntro>
 *       <Prose>
 *         <Heading>Getting started</Heading>
 *         <HeadingDescription>Set up a project.</HeadingDescription>
 *       </Prose>
 *     </ShellMainIntro>
 *     <ShellMainBody><p>Install Ariakit.</p></ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellMainIntro(props: ShellMainIntroProps) {
  const [variantProps, rest] = splitProps(props, shellMainIntro);
  return <ak.Role.div {...shellMainIntro.jsx(variantProps)} {...rest} />;
}

export interface ShellMainProps extends ak.RoleProps<"main">, VariantProps<typeof shellMain> {
  /**
   * Whether the part renders a `main` landmark. When omitted, it does unless it
   * is inside another `ShellMain`, in which case it renders a `div`. A name on
   * a nested part stays on the `div`, although ARIA doesn't allow names there.
   * Set `false` where the outer `ShellMain` is outside this React tree, such as
   * in an Astro island. Forcing `true` inside another main breaks the HTML rule
   * of one `main` per document.
   */
  landmark?: boolean;
}

/**
 * Contains optional `ShellMainHeader`, `ShellMainIntro`, and `ShellMainBody`
 * parts. Uses subgrid; do not add size containment. A nested shell's main part
 * renders a `div`, so the page keeps one main landmark.
 *
 * `$p` sets a shared gutter. Use a CSS length for responsive padding, such as
 * `$p="var(--page-gutter)"` with
 * `className="[--page-gutter:1rem] @3xl/shell:[--page-gutter:2rem]"`. The query
 * uses the nearest shell that is a size container. In a directly nested shell,
 * read `--shell-breakpoint`, the largest container size that the shell reaches,
 * as the rem width of that size in the default theme, such as 48 for `3xl`. A
 * theme that changes a container size doesn't change this number. For example,
 * `[--page-gutter:calc(1rem*(1+clamp(0,var(--shell-breakpoint)-47,1)))]` is
 * 2rem from the `3xl` size on. A part's own `$p` overrides this value. `$py`
 * sets the space above the intro, or above the body without an intro, and below
 * the body. By default, a body without an intro uses its gutter on both edges.
 * With an intro, the intro uses its own `$py`, and by default the body ends
 * with the space above the intro. `$py="none"` removes the space. `$maxWidth`
 * sets the shared content width limit. Use a number or CSS length to align
 * columns across text sizes. Percentages depend on each part's width and can
 * misalign wider headers or intros. Parts can override `$maxWidth`.
 *
 * `$size` sets the text size of main and a 42em column, so line length stays
 * the same at every size. `Prose` follows it, and bars and sidebars keep the
 * shell's size. Other text in main grows with it, and so do controls without
 * `$size` or with a number `$size`, such as `0.875`. It defaults to `md`, for
 * reading pages. Set `$size="auto"` for an app screen that keeps the shell's
 * text. A nested shell doesn't take the size. With a size, define a variable
 * for `$p`, `$py`, or `$maxWidth` in rem or as a plain length: Firefox resolves
 * a variable that reads an em-based variable, such as `--spacing()`, against
 * the parent's text. `$size="lg"` uses 1rem text when the shell is narrower
 * than 40rem. Set `$minSize="lg"` to keep the large text there.
 * @example
 * <Shell>
 *   <ShellMain $p={4}>
 *     <ShellMainHeader><div>Docs</div></ShellMainHeader>
 *     <ShellMainIntro><h1>Getting started</h1></ShellMainIntro>
 *     <ShellMainBody><p>Install Ariakit.</p></ShellMainBody>
 *   </ShellMain>
 * </Shell>
 * @example
 * // An app screen keeps the text size of the shell.
 * <Shell>
 *   <ShellMain $size="auto">
 *     <ShellMainBody><h1>Team settings</h1></ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellMain({ landmark, ...props }: ShellMainProps) {
  const [variantProps, rest] = splitProps(props, shellMain);
  const landmarks = React.useContext(LandmarkContext);
  // Parts inside are nested even when this one skips the landmark, because the
  // main landmark then lives outside this React tree.
  const nestedLandmarks = useNestedLandmarks(landmarks, { main: true });
  const isLandmark = landmark ?? !landmarks.main;
  return (
    <LandmarkContext.Provider value={nestedLandmarks}>
      <ak.Role.main
        // A render prop from the caller still decides the element.
        render={isLandmark ? undefined : <div />}
        {...shellMain.jsx(variantProps)}
        {...rest}
      />
    </LandmarkContext.Provider>
  );
}

export interface ShellMainHeaderProps
  extends ak.RoleProps<"header">, VariantProps<typeof shellMainHeader> {}

/**
 * A main header that sticks below the shell header by default. Its outer height
 * matches `ShellHeader` unless `$p` sets its own space or the two have
 * different borders, because the border adds to that height. Its surface spans
 * adjacent end columns whose sidebars start at the intro or body; content stays
 * aligned with the body. Use `$sticky={false}` for a static header.
 * `$show="3xl"` shows it at shell widths of 48rem and above; `$show="max-3xl"`
 * shows it only below 48rem. `$show={false}` hides it at every width. A hidden
 * header takes no space and has no sticky offset. Direct element children
 * occupy the content column; wrap text in an element such as `div`. Use
 * `ShellStart`, `ShellCenter`, and `ShellEnd` to place parts at its edges and
 * on its middle, like in `ShellHeader`. Children between the side parts still
 * aim for the content column.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainHeader $sticky={false}><div>Docs</div></ShellMainHeader>
 *     <ShellMainBody><p>Install Ariakit.</p></ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellMainHeader(props: ShellMainHeaderProps) {
  const [variantProps, rest] = splitProps(props, shellMainHeader);
  return <ak.Role.header {...shellMainHeader.jsx(variantProps)} {...rest} />;
}

export interface ShellMainBodyProps
  extends ak.RoleProps<"div">, VariantProps<typeof shellMainBody> {}

/**
 * The main content grid. Direct element children use the centered content
 * column. Content that adapts to its width can declare its own query container,
 * so a sidebar fold restyles only that content in WebKit. Use `ShellPopout`,
 * `ShellFeature`, `ShellWide`, or `ShellFull` as a direct child to select a
 * wider span. Children are grid items; use `Prose` for text with collapsing
 * margins. A direct `Prose` child can hold these bands too, so one `Prose` can
 * hold an article with code blocks in popouts. It spaces the bands like its
 * other blocks, and its text stays in the content column.
 *
 * Fragment links clear the configured sticky headers. For keyboard focus, also
 * set scroll padding on the page's scroll port to their total height, for
 * example `html { scroll-padding-block-start: 114px }` for two default headers.
 * Content must fit the configured header heights.
 *
 * Behind a wrapper in `ShellMain`, such as in a tab panel, set
 * `$center="outer"` to keep the content column on the center of the shell while
 * its sidebars open and close.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainBody><p>Install Ariakit.</p></ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellMainBody(props: ShellMainBodyProps) {
  const [variantProps, rest] = splitProps(props, shellMainBody);
  return <ak.Role.div {...shellMainBody.jsx(variantProps)} {...rest} />;
}

export interface ShellContentProps extends ak.RoleProps<"div">, VariantProps<typeof shellContent> {}

/**
 * Selects the centered content column inside a main header, intro, body, or
 * wider main band. Direct element children fill this column. As a direct child
 * of `ShellHeader` or `ShellFooter`, it aims for the same column of main, or,
 * next to a shell directly inside a shell with `$maxWidth`, for that shell's
 * box less the bar's padding on each side: it aligns while it has room, and the
 * edge next to a wide `ShellStart` or `ShellEnd` moves to make room. On small
 * pages, it stops at the bar's inset. Use `$size` on `ShellMain` or `$maxWidth`
 * on `Shell` to share a column width with the bars, or `$maxWidth` and
 * `$gutter` on the bar to match custom values on `ShellMain`. In a bar, it can
 * hold `ShellStart`, `ShellCenter`, and `ShellEnd`, which then line up with the
 * area instead of the bar's edges. The area's width doesn't follow these parts,
 * so set `$shrink` on long parts for small pages.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainBody>
 *       <ShellFull $layer="brand">
 *         <ShellContent><p>Centered content</p></ShellContent>
 *       </ShellFull>
 *     </ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellContent(props: ShellContentProps) {
  const [variantProps, rest] = splitProps(props, shellContent);
  return <ak.Role.div {...shellContent.jsx(variantProps)} {...rest} />;
}

export interface ShellPopoutProps extends ak.RoleProps<"div">, VariantProps<typeof shellPopout> {}

/**
 * Extends past the content column into the popout tracks. Direct element
 * children fill its width. Use `ShellContent` inside to return to the content
 * column. It must be a direct child of a main header, intro, body, wider main
 * band, or a `Prose` that is a direct child of a main header, intro, or body.
 * As a direct child of `ShellHeader` or `ShellFooter`, it aligns with the same
 * span of main while it has room. A band or a `Prose` in a bar, or in a main
 * header with side parts, can't hold other bands.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainBody>
 *       <ShellPopout><p>Wide content</p></ShellPopout>
 *     </ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellPopout(props: ShellPopoutProps) {
  const [variantProps, rest] = splitProps(props, shellPopout);
  return <ak.Role.div {...shellPopout.jsx(variantProps)} {...rest} />;
}

export interface ShellFeatureProps extends ak.RoleProps<"div">, VariantProps<typeof shellFeature> {}

/**
 * Extends past the popout tracks into the feature tracks. Direct element
 * children fill its width. Use a narrower main band inside to select its
 * columns. It must be a direct child of a main header, intro, body, wide or
 * full band, or a `Prose` that is a direct child of a main header, intro, or
 * body. As a direct child of `ShellHeader` or `ShellFooter`, it aligns with the
 * same span of main while it has room. A band or a `Prose` in a bar, or in a
 * main header with side parts, can't hold other bands.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainBody>
 *       <ShellFeature><p>Featured content</p></ShellFeature>
 *     </ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellFeature(props: ShellFeatureProps) {
  const [variantProps, rest] = splitProps(props, shellFeature);
  return <ak.Role.div {...shellFeature.jsx(variantProps)} {...rest} />;
}

export interface ShellWideProps extends ak.RoleProps<"div">, VariantProps<typeof shellWide> {}

/**
 * Extends past the feature tracks to the widest span centered on the content
 * column. An open sidebar shifts the content to keep it centered in the shell;
 * this band leaves that offset out, while `ShellFull` covers it. Without the
 * offset, both bands match. Direct element children fill its width. Use a
 * narrower main band inside to select its columns. It must be a direct child of
 * a main header, intro, body, full band, or a `Prose` that is a direct child of
 * a main header, intro, or body. As a direct child of `ShellHeader` or
 * `ShellFooter`, it aligns with the same span of main while it has room. A band
 * or a `Prose` in a bar, or in a main header with side parts, can't hold other
 * bands.
 * @example
 * <Shell>
 *   <ShellSidebar>
 *     <ShellSidebarBody>Navigation</ShellSidebarBody>
 *   </ShellSidebar>
 *   <ShellMain>
 *     <ShellMainBody>
 *       <ShellWide><p>Centered wide content</p></ShellWide>
 *     </ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellWide(props: ShellWideProps) {
  const [variantProps, rest] = splitProps(props, shellWide);
  return <ak.Role.div {...shellWide.jsx(variantProps)} {...rest} />;
}

export interface ShellFullProps extends ak.RoleProps<"div">, VariantProps<typeof shellFull> {}

/**
 * Fills a main header, intro, or body's width, including the outer gutters. It
 * can also be a direct child of a `Prose` that is a direct child of one of
 * these, except a main header with side parts. As a direct child of
 * `ShellHeader` or `ShellFooter`, it fills the space between `ShellStart` and
 * `ShellEnd`. Direct element children fill its width. Elsewhere in main, use a
 * narrower main band to select its columns. A band in a bar, or in a main
 * header with side parts, can't hold other bands, so render `ShellContent`
 * directly in that part for that column. Keep main bands to two nested levels,
 * and count a `Prose` that holds bands as a level: deeper subgrids can hang
 * Safari. Inline padding and auto margins shift the shared columns; put padding
 * on a child element instead.
 * @example
 * <Shell>
 *   <ShellMain>
 *     <ShellMainBody>
 *       <ShellFull $layer="brand"><p>Full-width content</p></ShellFull>
 *     </ShellMainBody>
 *   </ShellMain>
 * </Shell>
 */
export function ShellFull(props: ShellFullProps) {
  const [variantProps, rest] = splitProps(props, shellFull);
  return <ak.Role.div {...shellFull.jsx(variantProps)} {...rest} />;
}

export interface ShellSidebarProps
  extends
    ak.RoleProps<"div">,
    VariantProps<typeof shellSidebar>,
    VariantProps<typeof shellSidebarPanel> {
  /**
   * Opens the sidebar when its `$show` condition matches. Defaults to `true`.
   */
  open?: boolean;
  /**
   * Renders the panel as a `nav` or `aside` landmark. Name it with `aria-label`
   * or `aria-labelledby`. Renders a `div` when omitted. A `"nav"` value also
   * makes nested `Nav` components skip their own landmark; `render` changes the
   * element but not that.
   */
  landmark?: "nav" | "aside";
}

function getSidebarPanelRender(landmark: ShellSidebarProps["landmark"]) {
  if (landmark === "nav") return <nav />;
  if (landmark === "aside") return <aside />;
  return;
}

/**
 * A drawer panel. Receives `render`, ID, ARIA attributes, classes, and frame
 * variants. Set `landmark` to `"nav"` or `"aside"` and name the panel; a
 * `"nav"` panel holds its `Nav` rows without a second navigation landmark.
 * Closed panels leave the tab order and accessibility tree. The border faces
 * main. Use `ShellSidebarBody` for scrolling; the panel does not scroll. It
 * starts beside the main header; use `$from="intro"` or `$from="body"` to start
 * below it.
 *
 * `open` controls state. `$show` selects shell widths: `"3xl"` (default) means
 * at least 48rem, `"max-3xl"` means below 48rem, `true` means all widths, and
 * `false` hides it. A control button must report `open` with `aria-expanded`.
 * Match its visibility to the sidebar: `@max-3xl/shell:hidden` by default,
 * `@3xl/shell:hidden` for `$show="max-3xl"`, or always visible for
 * `$show={true}`. For a sidebar of a directly nested shell, use
 * `ui-shell-max-3xl:hidden` and `ui-shell-3xl:hidden` in its header or footer.
 * @example
 * import { useState } from "react";
 *
 * function Example() {
 *   const [open, setOpen] = useState(true);
 *   return (
 *     <Shell>
 *       <ShellHeader>
 *         <ShellStart>
 *           <button
 *             type="button"
 *             aria-expanded={open}
 *             aria-controls="docs-nav"
 *             onClick={() => setOpen(!open)}
 *           >
 *             Docs
 *           </button>
 *         </ShellStart>
 *       </ShellHeader>
 *       <ShellSidebar
 *         id="docs-nav"
 *         open={open}
 *         $show={true}
 *         landmark="nav"
 *         aria-label="Docs"
 *       >
 *         <ShellSidebarBody><a href="/install">Install</a></ShellSidebarBody>
 *       </ShellSidebar>
 *     </Shell>
 *   );
 * }
 */
export function ShellSidebar({ open = true, landmark, ...props }: ShellSidebarProps) {
  // The first recipe receives className and style, which belong to the panel.
  const [variantProps, columnProps, rest] = splitProps(props, shellSidebarPanel, shellSidebar);
  const landmarks = React.useContext(LandmarkContext);
  const nestedLandmarks = useNestedLandmarks(landmarks, {
    navigation: landmark === "nav",
  });
  // A data-open prop replaces open on the panel. The column mirrors it so it
  // renders in place before its panel arrives in streamed HTML.
  const dataOpen: unknown = Object.hasOwn(rest, "data-open")
    ? Reflect.get(rest, "data-open")
    : open
      ? ""
      : undefined;
  return (
    <div data-open={dataOpen} {...shellSidebar.jsx(columnProps)}>
      <LandmarkContext.Provider value={nestedLandmarks}>
        <ak.Role.div
          // A render prop from the caller still decides the element.
          render={getSidebarPanelRender(landmark)}
          data-open={dataOpen}
          {...shellSidebarPanel.jsx(variantProps)}
          {...rest}
        />
      </LandmarkContext.Provider>
    </div>
  );
}

export interface ShellSidebarHeaderProps
  extends ak.RoleProps<"div">, VariantProps<typeof shellSidebarHeader> {}

/**
 * A fixed header inside the sidebar panel. It takes the space of `ShellHeader`
 * by default, at its sides and above and below a default control. `$p` sets its
 * own space, like in `ShellHeader`. The border adds to the height.
 * @example
 * <Shell>
 *   <ShellSidebar landmark="nav" aria-label="Docs">
 *     <ShellSidebarHeader>Getting started</ShellSidebarHeader>
 *     <ShellSidebarBody><a href="/install">Install</a></ShellSidebarBody>
 *   </ShellSidebar>
 * </Shell>
 */
export function ShellSidebarHeader(props: ShellSidebarHeaderProps) {
  const [variantProps, rest] = splitProps(props, shellSidebarHeader);
  return <ak.Role.div {...shellSidebarHeader.jsx(variantProps)} {...rest} />;
}

export interface ShellSidebarBodyProps
  extends ak.RoleProps<"div">, VariantProps<typeof shellSidebarBody> {}

/**
 * The scrollable center between a sidebar's optional header and footer.
 * @example
 * <Shell>
 *   <ShellSidebar landmark="nav" aria-label="Docs">
 *     <ShellSidebarBody><a href="/install">Install</a></ShellSidebarBody>
 *   </ShellSidebar>
 * </Shell>
 */
export function ShellSidebarBody(props: ShellSidebarBodyProps) {
  const [variantProps, rest] = splitProps(props, shellSidebarBody);
  return <ak.Role.div {...shellSidebarBody.jsx(variantProps)} {...rest} />;
}

export interface ShellSidebarFooterProps
  extends ak.RoleProps<"div">, VariantProps<typeof shellSidebarFooter> {}

/**
 * A fixed footer after the sidebar's scrollable body.
 * @example
 * <Shell>
 *   <ShellSidebar landmark="nav" aria-label="Docs">
 *     <ShellSidebarBody><a href="/install">Install</a></ShellSidebarBody>
 *     <ShellSidebarFooter><a href="/help">Help</a></ShellSidebarFooter>
 *   </ShellSidebar>
 * </Shell>
 */
export function ShellSidebarFooter(props: ShellSidebarFooterProps) {
  const [variantProps, rest] = splitProps(props, shellSidebarFooter);
  return <ak.Role.div {...shellSidebarFooter.jsx(variantProps)} {...rest} />;
}

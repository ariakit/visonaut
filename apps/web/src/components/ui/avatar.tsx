import * as ak from "@ariakit/react";
import { useMergeRefs, useSafeLayoutEffect } from "@ariakit/react-utils";
import type { VariantProps } from "clava";
import { cv, splitProps } from "clava";
import type { SyntheticEvent } from "react";
import { useState } from "react";
import {
  controlSlot,
  disabledContentEdgeClass,
  fadesDisabledSurface,
  getDisabledContentClass,
} from "./control.ts";
import { hasEdgeColor } from "./edge.ts";
import { focus } from "./focus.ts";
import { frame } from "./frame.tsx";
import type { layer } from "./layer.tsx";
import { hasLayerBackground, isLayerColor } from "./layer.tsx";
import { getSpacingValue } from "./ui.ts";

/**
 * Checks whether the layer of an avatar takes the tint. A neutral, canvas, or
 * transparent layer has no color to tint, and `$contrast` and `$invert` ask for
 * a surface apart from the one around it, not closer.
 */
function takesTint(variants: VariantProps<typeof layer>) {
  if (!isLayerColor(variants.$layer)) return false;
  if (variants.$layer === "canvas") return false;
  if (variants.$contrast) return false;
  return !variants.$invert;
}

/**
 * Returns the color of the ring of an avatar: its own layer color, or the brand
 * color when the avatar has none.
 */
function getRingColor({ $layer }: VariantProps<typeof layer>) {
  if (!isLayerColor($layer)) return "brand";
  if ($layer === "canvas") return "brand";
  return $layer;
}

/**
 * Sets the size that an avatar reads, on the avatar itself or on a group around
 * it. Numbers scale the spacing token; strings apply directly.
 */
function getAvatarSizeStyle(value?: number | (string & {})) {
  if (value == null) return;
  return { style: { "--avatar-size": getSpacingValue(value) } };
}

/**
 * A round box for a photo, initials, or an icon. It is two lines of text tall
 * by default. In a slot, it fills the slot height, so the slot `$size` sets its
 * size. Use a `box` slot, which takes the width of the avatar. In the marker of
 * a list item, it fills the marker, less the room around an arc of progress, so
 * the list sets its size. Use a list with a `box` marker. The initials scale
 * with the avatar. It does not clip its content, so a child can hang over its
 * edge.
 *
 * A layer color other than `canvas`, such as `$layer="brand"`, tints the
 * avatar: `$mix` defaults to `30`, and `$chroma` makes the color up to `vivid`
 * first, so a strong color mixes into the surface around it. A gray stays
 * quiet. Set `$mix={false}` for the full color, without the tint. `$contrast`
 * and `$invert` skip the tint. In a disabled control, a mix goes back to the
 * full color before the fade, so the tint stays visible.
 *
 * An avatar that paints a surface has a border with an adaptive edge, which
 * shows only with a higher contrast setting and in forced colors. An explicit
 * `$border` on a fill takes the adaptive edge too, so set `$edgeWeight` for an
 * edge that shows at rest. The border of an avatar with a fill is a ring, so it
 * takes no room.
 */
export const avatar = cv({
  extend: [frame, focus],
  class: "ui-avatar font-medium",
  variants: {
    /**
     * Sets the avatar size. Numbers scale the spacing token, so the avatar
     * follows the font size; strings apply directly as CSS lengths, such as
     * `"1lh"` for one line of text. In a slot or a list marker, the slot or the
     * marker sets the size.
     * @default "2lh"
     */
    $size: getAvatarSizeStyle,
    /**
     * Draws a line around the avatar, with a gap between them, such as for a
     * person who speaks or has a new story. The line and the gap grow with the
     * avatar. They are outside of it, so the photo and the layout keep their
     * size: leave about an eighth of the avatar free on each side. The line
     * takes the color of the avatar, or the brand color when it has none.
     * `$edge` and the other edge variants change it. The gap is clear, but in a
     * group it takes the color of the surface around the group, to cover the
     * avatar behind it. The focus ring moves outside of the line, in place of
     * the offset that `$focusOffset` sets.
     */
    $ring: "ui-avatar--ring",
  },
  defaultVariants: {
    $layer(defaultValue) {
      // Replace only frame's transparent default; preserve explicit colors.
      if (defaultValue !== "transparent") return defaultValue;
      return true;
    },
    $lightnessOffset(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // An offset would give an outlined avatar a fill.
      if (!variants.$layer) return false;
      if (variants.$layer === "transparent") return false;
      // Keep the avatar visible on a matching surface.
      return true;
    },
    $mix(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // A tint keeps avatars in many colors quiet next to the text.
      if (!takesTint(variants)) return defaultValue;
      return 30;
    },
    $chroma(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // The mix takes away chroma, so start from a stronger color. A full color
      // stays as it is, such as the color of a logo.
      if (!variants.$mix) return defaultValue;
      if (!takesTint(variants)) return defaultValue;
      if (variants.$hue != null) return "vivid";
      // As strong as `vivid` for most colors, but a gray stays quiet, and black
      // doesn't turn pink. An absolute chroma would show their faint hue.
      return "min(22, c * 300)";
    },
    // A fill can vanish in forced colors or match its surroundings at high
    // contrast. Keep a border for these modes.
    $border(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      // The ring uses the edge color, so the default border would show in that
      // color too. The refine callback adds a border only for forced colors.
      if (variants.$ring) return defaultValue;
      if (!hasLayerBackground(variants)) return defaultValue;
      return true;
    },
    $edge(defaultValue, variants) {
      if (!variants.$ring) return defaultValue;
      if (hasEdgeColor(defaultValue)) return defaultValue;
      return getRingColor(variants);
    },
    $edgeHue(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (!variants.$ring) return defaultValue;
      // Copy the layer hue unless the caller chose a different edge color. The
      // computed $edge may not be resolved yet.
      if (hasEdgeColor(variants.$edge)) {
        if (variants.$edge !== getRingColor(variants)) return defaultValue;
      }
      return variants.$hue;
    },
    $edgeRaw(defaultValue, variants) {
      if (!variants.$ring) return defaultValue;
      return defaultValue ?? true;
    },
    $edgeWeight(defaultValue, variants) {
      if (defaultValue != null) return defaultValue;
      if (!variants.$border) return defaultValue;
      if (variants.$edgeRaw) return defaultValue;
      // Without a fill the frame's edge is the only boundary.
      if (!hasLayerBackground(variants)) return defaultValue;
      // Otherwise the default edge appears only in forced colors or high
      // contrast.
      return "adaptive";
    },
    $borderType(defaultValue, variants) {
      // A ring replaces the default border on dark surfaces without shifting
      // the image or initials. Unfilled avatars keep the frame's border type.
      if (defaultValue !== "auto") return defaultValue;
      if (!hasLayerBackground(variants)) return defaultValue;
      return "ring";
    },
    $rounded: "full",
    // Stay round inside padded frames, which would otherwise reduce the radius
    // to follow their corners.
    $forceRounded: true,
    $p: "none",
  },
  refine({ variants, addClass }) {
    addClass(getDisabledContentClass(variants));
    if (variants.$ring) {
      // Forced colors turn the default border into one that takes room. Keep
      // that room, so the photo has the same size with and without the ring.
      if (variants.$border == null && hasLayerBackground(variants)) {
        addClass("forced-colors:ak-frame-border");
      }
      if (variants.$edgeLightnessMin == null && variants.$edgeLightnessMax == null) {
        // Keep the line visible on light and dark pages, also with a light hue
        // such as yellow.
        addClass("ak-light:ak-edge-max-l-60 ak-dark:ak-edge-min-l-70");
      }
      // The line has a color also when the avatar has none.
      if (!fadesDisabledSurface(variants)) {
        addClass(disabledContentEdgeClass);
      }
    }
    // Restore full color before fading the surface so tints stay visible.
    if (!variants.$mix) return;
    if (!fadesDisabledSurface(variants)) return;
    addClass("ui-avatar--fade-mix");
  },
});

/**
 * An image that covers the avatar. The avatar does not clip, so the image takes
 * the corners of the avatar. Set `data-loaded` on the image once its photo
 * loads, so that the fallback of the avatar hides. The `AvatarImage` component
 * sets it.
 */
export const avatarImage = cv({
  class: "ui-avatar-image",
});

/**
 * The initials or an icon of an avatar that has a photo. It fills the avatar,
 * and an icon in it takes half of the avatar. A rule on the avatar hides it
 * once the image has `data-loaded`. The fallback and the image must be direct
 * children of the avatar, in any order.
 */
export const avatarFallback = cv({
  class: "ui-avatar-fallback",
});

/**
 * A slot on the edge of an avatar for a status icon, a count, a letter, or a
 * small logo. It takes its size from the avatar and sits on the curve of a
 * round one. Its border has the color of the surface around the avatar, so the
 * slot reads as a cut-out. Put it after the image, as a direct child of the
 * avatar. Set `$layer` for its color. Without children, it is a dot.
 */
export const avatarSlot = cv({
  extend: [controlSlot],
  class: "ui-avatar-slot font-semibold",
  variants: {
    /**
     * Sets the slot size. `auto` is a part of the avatar size, a little more
     * than a third. `md`, `lg`, and `xl` follow the text size of the avatar. Do
     * not use the other named sizes here: they need the text or the padding of
     * a control.
     * @default "auto"
     */
    $size: { auto: "ui-avatar-slot--size-auto" },
  },
  defaultVariants: {
    $floating: "bottom-end",
    $size: "auto",
    // The round avatar would make every other radius round too.
    $forceRounded: true,
  },
});

/**
 * A row of avatars where each one covers the end of the one before it. It sets
 * one size for its avatars. An avatar inside another element, such as a tooltip
 * anchor, still gets the line around it, and the element takes the overlap.
 */
export const avatarGroup = cv({
  class: "ui-avatar-group",
  variants: {
    /**
     * Sets the size of the avatars in the group. Numbers scale the spacing
     * token; strings apply directly as CSS lengths. An avatar with its own
     * `$size` keeps it.
     * @default "2lh"
     */
    $size: getAvatarSizeStyle,
  },
});

interface LabelProps {
  "aria-label"?: string;
  "aria-labelledby"?: string;
}

/** Whether the element has a name for assistive technology. */
function hasLabel(props: LabelProps) {
  if (props["aria-label"] != null) return true;
  return props["aria-labelledby"] != null;
}

export interface AvatarProps extends ak.RoleProps<"span">, VariantProps<typeof avatar> {}

/**
 * Returns the props that make an avatar one image with a name, or hide it. An
 * avatar that renders another element, or has its own `role` or `aria-hidden`,
 * keeps what the caller gave it.
 */
function getAvatarImageRoleProps(props: AvatarProps) {
  if (props.render != null) return;
  if (props.role != null) return;
  if (props["aria-hidden"] != null) return;
  if (hasLabel(props)) return { role: "img" } as const;
  return { "aria-hidden": true } as const;
}

/**
 * A round box for a photo, initials, or an icon. It is decorative by default,
 * because the name of the person usually follows it. Pass `aria-label` when the
 * avatar stands alone, and it becomes one image with that name. With `render`
 * or `role`, such as for a link, the avatar keeps the role and the name you
 * give it. In a control, put it in a `box` slot, which sets its size. In a
 * list, pass it as the `icon` of a `ListItem` in a list with `$marker="box"`,
 * which sets its size.
 * @example
 * <Avatar>HK</Avatar>
 * @example
 * <Avatar aria-label="Hana Kobayashi" $layer="brand" $size={10}>
 *   <AvatarImage src="/hana.jpg" />
 *   <AvatarFallback>HK</AvatarFallback>
 * </Avatar>
 * @example
 * <Button>
 *   <ButtonSlot $kind="box">
 *     <Avatar>MR</Avatar>
 *   </ButtonSlot>
 *   <ButtonLabel>Maya Rivera</ButtonLabel>
 * </Button>
 * @example
 * <List $marker="box" $markerSpan={2}>
 *   <ListItem icon={<Avatar>MR</Avatar>}>
 *     <p>Maya Rivera joined the team</p>
 *     <p>Yesterday</p>
 *   </ListItem>
 * </List>
 */
export function Avatar(props: AvatarProps) {
  const [variantProps, rest] = splitProps(props, avatar);
  return (
    <ak.Role.span {...getAvatarImageRoleProps(rest)} {...avatar.jsx(variantProps)} {...rest} />
  );
}

export interface AvatarImageProps extends ak.RoleProps<"img">, VariantProps<typeof avatarImage> {}

interface AvatarImageResult {
  /** The `src` prop of the image when it loaded or failed. */
  src?: AvatarImageProps["src"];
  /** The `srcSet` prop of the image when it loaded or failed. */
  srcSet?: AvatarImageProps["srcSet"];
  /** Whether the photo loaded or failed. */
  status: "loaded" | "failed";
  /** The image element that loaded the photo. */
  image?: HTMLImageElement;
}

/**
 * A photo that covers the avatar. Put the initials or an icon in an
 * `AvatarFallback` next to it: they show while the photo loads and stay when it
 * fails, because the image then removes itself, and they hide once the photo
 * loads. The image sets `data-loaded` when its photo loads, also when the photo
 * loaded before the page hydrated. When `src` or `srcSet` changes on the same
 * image element, it keeps the flag until the new photo loads or fails, because
 * the browser shows the previous photo until then. Initials as plain text next
 * to the image are not supported, because nothing hides them. The image is
 * decorative, so the name goes on the `Avatar`. It renders again when `src` or
 * `srcSet` changes. Pass `render` to use the image component of a framework,
 * and keep `src` or `srcSet` on `AvatarImage` too, so that it knows when the
 * photo changes. `onLoad` and `onError` run only for events after the page
 * hydrates. An image in the server HTML that loads or fails before that still
 * gets its result, but no event reaches them.
 * @example
 * <Avatar aria-label="Hana Kobayashi">
 *   <AvatarImage src="/hana.jpg" />
 *   <AvatarFallback>HK</AvatarFallback>
 * </Avatar>
 */
export function AvatarImage({ ref, ...props }: AvatarImageProps) {
  const [variantProps, { onError, onLoad, ...rest }] = splitProps(props, avatarImage);
  // Keep the element in state so replacing a keyed image reruns the load check.
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const mergedRef = useMergeRefs(ref, setImage);
  const [result, setResult] = useState<AvatarImageResult | null>(null);
  const { src, srcSet } = rest;
  const isCurrentResult = result != null && result.src === src && result.srcSet === srcSet;
  const failed = isCurrentResult && result.status === "failed";
  // Keep showing the previous photo while the same element loads a new source,
  // as the browser does.
  const loaded = result?.status === "loaded";

  // Clear failures on source changes so returning to a failed URL retries it.
  if (result?.status === "failed" && !isCurrentResult) {
    setResult(null);
  }

  // React doesn't replay image events fired before hydration. Check the image
  // before paint to avoid flashing the fallback under a loaded photo.
  useSafeLayoutEffect(() => {
    if (!image) return;
    if (!image.complete) {
      // A replacement element has no previous photo to display.
      setResult((result) => (result?.image === image ? result : null));
      return;
    }
    const imageStatus = image.naturalWidth > 0 ? "loaded" : "failed";
    setResult({ src, srcSet, status: imageStatus, image });
  }, [image, src, srcSet]);

  if (failed) return null;

  const handleLoad = (event: SyntheticEvent<HTMLImageElement, Event>) => {
    onLoad?.(event);
    setResult({ src, srcSet, status: "loaded", image: event.currentTarget });
  };

  const handleError = (event: SyntheticEvent<HTMLImageElement, Event>) => {
    onError?.(event);
    setResult({ src, srcSet, status: "failed" });
  };

  return (
    <ak.Role.img
      ref={mergedRef}
      alt=""
      {...avatarImage.jsx(variantProps)}
      {...rest}
      data-loaded={loaded || undefined}
      onLoad={handleLoad}
      onError={handleError}
    />
  );
}

export interface AvatarFallbackProps
  extends ak.RoleProps<"span">, VariantProps<typeof avatarFallback> {}

/**
 * The initials or an icon of an avatar that has a photo. It shows while the
 * `AvatarImage` loads and after it fails, and it hides once the photo loads. It
 * can come before or after the image. An avatar without a photo takes the
 * initials as plain children instead.
 * @example
 * <Avatar aria-label="Hana Kobayashi">
 *   <AvatarImage src="/hana.jpg" />
 *   <AvatarFallback>HK</AvatarFallback>
 * </Avatar>
 */
export function AvatarFallback(props: AvatarFallbackProps) {
  const [variantProps, rest] = splitProps(props, avatarFallback);
  return <ak.Role.span {...avatarFallback.jsx(variantProps)} {...rest} />;
}

export interface AvatarSlotProps extends ak.RoleProps<"span">, VariantProps<typeof avatarSlot> {}

/**
 * A slot on the edge of an avatar, such as for a status, a count, or a logo. It
 * takes its size from the avatar. Put it after the `AvatarImage`. An icon needs
 * no `$kind`; use `$kind="text"` for a count or a letter, and no children for a
 * dot. `$floating` sets its place. Screen readers skip the content of an avatar
 * that is hidden or has a name, so say what the slot means in that name or in
 * the text next to the avatar.
 * @example
 * <Avatar aria-label="Hana Kobayashi, available">
 *   <AvatarImage src="/hana.jpg" />
 *   <AvatarFallback>HK</AvatarFallback>
 *   <AvatarSlot $layer="success">
 *     <CheckIcon />
 *   </AvatarSlot>
 * </Avatar>
 * @example
 * <Avatar aria-label="Hana Kobayashi, 3 unread messages">
 *   HK
 *   <AvatarSlot $kind="text" $layer="danger" $floating="top-end">
 *     3
 *   </AvatarSlot>
 * </Avatar>
 */
export function AvatarSlot(props: AvatarSlotProps) {
  const [variantProps, rest] = splitProps(props, avatarSlot);
  return <ak.Role.span {...avatarSlot.jsx(variantProps)} {...rest} />;
}

export interface AvatarGroupProps extends ak.RoleProps<"div">, VariantProps<typeof avatarGroup> {}

/**
 * A row of avatars where each one covers the end of the one before it. `$size`
 * sets the size of all its avatars. For a count of the people that it does not
 * show, add one more `Avatar`. With `aria-label` or `aria-labelledby`, it gets
 * the `group` role.
 * @example
 * <AvatarGroup aria-label="Project members">
 *   <Avatar aria-label="Hana Kobayashi">HK</Avatar>
 *   <Avatar aria-label="Tom Becker">TB</Avatar>
 *   <Avatar aria-label="3 more members">+3</Avatar>
 * </AvatarGroup>
 */
export function AvatarGroup(props: AvatarGroupProps) {
  const [variantProps, rest] = splitProps(props, avatarGroup);
  return (
    <ak.Role.div
      role={hasLabel(rest) ? "group" : undefined}
      {...avatarGroup.jsx(variantProps)}
      {...rest}
    />
  );
}

import { cx } from "clava";
import { ImageOff } from "lucide-react";
import { useCallback, useState } from "react";
import { Layer } from "../../ui/layer.tsx";
import { SkeletonBox } from "../../ui/skeleton.tsx";
import { Text } from "../../ui/text.tsx";
import { useRegions } from "../regions.ts";
import type { SessionItem } from "../session.ts";
import { iconStroke } from "../tokens.ts";
import { getSubject, getThumbViews } from "./thumb.ts";
import type { ThumbView } from "./thumb.ts";

interface LoadState {
  /** The variant that the state belongs to. Another variant starts again. */
  subject: string;
  /** The number of views that did not load. */
  failed: number;
  /** The view that loaded, when one did. */
  loaded: string | null;
}

export interface ThumbProps {
  item: SessionItem;
  /** Shows the whole picture, and not a crop around the change. */
  whole?: boolean;
  className?: string;
}

/**
 * The picture of a screenshot: a crop around the largest changed region, with
 * the mask over it. A current image that does not load falls back to the
 * baseline, and then to a mark. The box never changes its size.
 */
export function Thumb({ item, whole, className }: ThumbProps) {
  const subject = getSubject(item);
  const subjectId = subject?.id ?? "";
  const regions = useRegions(subject);
  // The crop needs the regions of the mask. Until the browser has read them,
  // the box waits, so the picture does not move after it shows.
  const waitsForRegions = subject?.kind === "changed" && !!subject.diff && regions == null;
  const views = waitsForRegions ? [] : getThumbViews(subject, whole ? [] : regions);
  const [state, setState] = useState<LoadState>({ subject: subjectId, failed: 0, loaded: null });
  const load =
    state.subject === subjectId ? state : { subject: subjectId, failed: 0, loaded: null };
  const index = load.failed;
  const view: ThumbView | undefined = views[index];
  const viewId = view?.id ?? null;
  const loaded = viewId != null && load.loaded === viewId;

  // An image reports its end two times when it is ready before the browser
  // attaches the handlers, so each report names its view.
  const settle = useCallback(
    (success: boolean) => {
      setState((current) => {
        const previous = current.subject === subjectId ? current : null;
        if (success) return { subject: subjectId, failed: previous?.failed ?? 0, loaded: viewId };
        const failed = Math.max(previous?.failed ?? 0, index + 1);
        return { subject: subjectId, failed, loaded: null };
      });
    },
    [subjectId, viewId, index],
  );
  // The server sends the image element, so the image can finish before the
  // browser attaches the load handler. The element then says how it ended.
  const check = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image?.complete) return;
      settle(image.naturalWidth > 0);
    },
    [settle],
  );

  const [picture, mask] = view?.layers ?? [];
  const place = "absolute h-auto max-w-none";
  return (
    <Layer
      aria-hidden
      $darken={2}
      className={cx(
        "relative aspect-3/2 self-center overflow-clip rounded-md inset-ring inset-ring-(--ak-edge)",
        className,
      )}
    >
      {(waitsForRegions || (picture && !loaded)) && (
        <SkeletonBox className="absolute inset-0 rounded-none" />
      )}
      {picture && (
        <img
          key={`${subjectId}:${viewId}`}
          ref={check}
          src={picture.image.url}
          width={picture.image.width}
          height={picture.image.height}
          alt=""
          decoding="async"
          draggable={false}
          onLoad={() => settle(true)}
          onError={() => settle(false)}
          style={picture.crop}
          data-state={loaded ? (view?.faded ? "faded" : undefined) : "pending"}
          className={cx(
            place,
            "transition-opacity duration-200 motion-reduce:transition-none data-[state=faded]:opacity-50 data-[state=pending]:opacity-0",
          )}
        />
      )}
      {mask && loaded && (
        <img
          src={mask.image.url}
          width={mask.image.width}
          height={mask.image.height}
          alt=""
          decoding="async"
          draggable={false}
          style={mask.crop}
          data-state="faded"
          className={cx(place, "data-[state=faded]:opacity-50")}
        />
      )}
      {!picture && !waitsForRegions && (
        <Text $ink={40} className="absolute inset-0 grid place-items-center">
          <ImageOff strokeWidth={iconStroke} className="size-[1.25em]" />
        </Text>
      )}
    </Layer>
  );
}

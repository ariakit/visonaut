import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReviewCommandError } from "./model.ts";
import type { ReviewCapturePlace, ReviewCommands, ReviewItem, ReviewModel } from "./model.ts";
import { withUnchangedItems } from "./navigation.ts";

/**
 * The page requests that run at the same time. A request reads much on the
 * server, so a run with many pages does not ask for all of them at once.
 */
const parallelPages = 3;

interface UnchangedScreenshotsParams {
  model: ReviewModel;
  commands: ReviewCommands;
  /** The screenshot that the address names, with or without a variant. */
  selection?: { itemKey: string; variantKey?: string };
}

export interface UnchangedScreenshots {
  /** The items of the first response with each loaded unchanged screenshot. */
  items: ReviewItem[];
  complete: boolean;
  failed: boolean;
  /** The page of the selected screenshot is not yet known. */
  locating: boolean;
  /** Loads each page that is not loaded, a few requests at a time. */
  loadAll(): void;
}

function hasPlace(items: ReviewItem[], selection: { itemKey: string; variantKey?: string }) {
  const item = items.find((entry) => entry.key === selection.itemKey);
  if (!item) return false;
  if (selection.variantKey === undefined) return true;
  return item.variants.some((variant) => variant.key === selection.variantKey);
}

/**
 * The unchanged screenshots of a run. The first response does not have them.
 * They load in pages, a few at a time: when the reviewer selects them in the
 * status select of the list, searches, or follows a link to one of them.
 */
export function useUnchangedScreenshots({
  model,
  commands,
  selection,
}: UnchangedScreenshotsParams): UnchangedScreenshots {
  const total = model.unchanged.pages;
  const [pages, setPages] = useState<ReadonlyMap<number, ReviewItem[]>>(new Map());
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  // The selection whose page is known, or that the run does not have.
  const [located, setLocated] = useState<string>();
  const loaded = useRef(new Set<number>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Each load goes through this one queue, because each change of the search
  // text asks for each page. The requests of one load run in parallel. A
  // failure stops the requests that did not start, and it drops the loads that
  // wait in the queue, so only a new action of the reviewer asks again.
  const queue = useRef(Promise.resolve());
  const failures = useRef(0);
  const load = useCallback(
    (places: ReviewCapturePlace[]) => {
      const failuresBefore = failures.current;
      queue.current = queue.current.then(async () => {
        if (failures.current !== failuresBefore) return;
        setStatus("loading");
        const waiting = places.filter(
          (place) => !("page" in place) || (place.page < total && !loaded.current.has(place.page)),
        );
        let failed = false;
        const loadNext = async (): Promise<void> => {
          if (!mounted.current) return;
          if (failed) return;
          const place = waiting.shift();
          if (!place) return;
          const numbered = "page" in place;
          try {
            const answer = await commands.capturePage(place);
            loaded.current.add(answer.page);
            setPages((current) => new Map(current).set(answer.page, answer.items));
          } catch (error) {
            // Only a link can name a screenshot that the run does not have.
            // That is no failure: the page then selects another screenshot.
            const absent = !numbered && error instanceof ReviewCommandError && error.status === 404;
            if (!absent) {
              failed = true;
              return;
            }
          }
          if (!numbered) {
            setLocated(JSON.stringify([place.itemKey, place.variantKey]));
          }
          return loadNext();
        };
        await Promise.all(Array.from({ length: parallelPages }, loadNext));
        // The failure shows after the last request ends, so a request of this
        // load cannot fail after Try again and drop the new load.
        if (failed) {
          failures.current += 1;
        }
        setStatus(failed ? "failed" : "idle");
      });
    },
    [commands, total],
  );

  const items = useMemo(() => withUnchangedItems(model.items, pages), [model.items, pages]);

  // The selection is a new object in each render, so the effect takes its keys.
  const itemKey = selection?.itemKey;
  const variantKey = selection?.variantKey;
  const selectionKey = JSON.stringify([itemKey, variantKey]);
  const missing = Boolean(selection && total > 0 && !hasPlace(items, selection));
  const complete = pages.size >= total;
  // A failed request keeps the address, so that a reload asks again.
  const asked = useRef<string>(undefined);
  useEffect(() => {
    if (itemKey === undefined) return;
    if (!missing) return;
    if (asked.current === selectionKey) return;
    asked.current = selectionKey;
    if (variantKey !== undefined) {
      load([{ itemKey, variantKey }]);
      return;
    }
    // The page of a capture is found by its item and its variant. A link
    // with no variant reads each page, as a search does.
    load(Array.from({ length: total }, (_, page) => ({ page })));
  }, [itemKey, variantKey, missing, selectionKey, load, total]);

  // A run with no change has nothing else to show.
  const empty = model.items.length === 0;
  useEffect(() => {
    if (empty) {
      load([{ page: 0 }]);
    }
  }, [empty, load]);

  const loadAll = () => {
    if (pages.size >= total) return;
    load(Array.from({ length: total }, (_, page) => ({ page })));
  };

  return {
    items,
    complete,
    failed: status === "failed",
    // A link with no variant waits for each page.
    locating: missing && (variantKey === undefined ? !complete : located !== selectionKey),
    loadAll,
  };
}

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
  /** The page or the first variant of the selected screenshot is not yet known. */
  locating: boolean;
  /** Loads each page that is not loaded, a few requests at a time. */
  loadAll(): void;
}

function hasVariant(items: ReviewItem[], itemKey: string, variantKey: string) {
  const item = items.find((entry) => entry.key === itemKey);
  return Boolean(item?.variants.some((variant) => variant.key === variantKey));
}

/**
 * True while a page that can have a variant of the item is not loaded. The
 * pages answer in any order, and the variants of an item can be on two pages.
 * The page puts light before dark, so the first variant can be on the later one.
 */
function lacksVariants(
  pages: ReadonlyMap<number, ReviewItem[]>,
  total: number,
  itemKey: string,
): boolean {
  let found = false;
  for (let page = 0; page < total; page++) {
    const items = pages.get(page);
    if (!items) return true;
    if (!items.some((item) => item.key === itemKey)) {
      if (found) return false;
      continue;
    }
    // Only the last item of a page can continue on the next page.
    if (items.at(-1)?.key !== itemKey) return false;
    found = true;
  }
  return false;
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
  // A link with no variant opens the first variant of its screenshot, so the
  // choice waits for each page that can have one. The first response has the
  // changed screenshots, and they do not wait.
  const missing =
    itemKey !== undefined &&
    total > 0 &&
    (variantKey === undefined
      ? !model.items.some((item) => item.key === itemKey) && lacksVariants(pages, total, itemKey)
      : !hasVariant(items, itemKey, variantKey));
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
    locating: missing && (variantKey === undefined || located !== selectionKey),
    loadAll,
  };
}

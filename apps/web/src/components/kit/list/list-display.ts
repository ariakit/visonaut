// How the review page shows the screenshot list: the style of its rows, and
// whether it is open. The browser keeps both, and the page reads them before
// its first paint.

import { useSyncExternalStore } from "react";

/** Picture and facts, large pictures, or names only. */
export type RowStyle = "pictures" | "gallery" | "names";

export const rowStyles: readonly RowStyle[] = ["pictures", "gallery", "names"];

interface PreferenceParams<T extends string> {
  /** The key in the storage of the browser. */
  storageKey: string;
  /** The attribute `data-<name>` of the document, for the styles. */
  attribute: string;
  /** The first value is the value of a browser with no stored one. */
  values: readonly [T, ...T[]];
}

/** One choice that the browser keeps, for each tab and for the next visit. */
function createPreference<T extends string>({
  storageKey,
  attribute,
  values,
}: PreferenceParams<T>) {
  const listeners = new Set<() => void>();
  const [fallback] = values;
  // The value of this document when the browser has no storage.
  let valueHere: T | null = null;

  const read = () => {
    if (valueHere) return valueHere;
    try {
      const stored = window.localStorage.getItem(storageKey);
      return values.find((value) => value === stored) ?? fallback;
    } catch {
      return fallback;
    }
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    // Another tab of the same browser changed the value.
    window.addEventListener("storage", listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener("storage", listener);
    };
  };

  return {
    /** Keeps the value, also for the loading shape of the next run. */
    set(value: T) {
      try {
        window.localStorage.setItem(storageKey, value);
        valueHere = null;
      } catch {
        // Without storage, the value lasts until the next load.
        valueHere = value;
      }
      document.documentElement.dataset[attribute] = value;
      for (const listener of listeners) {
        listener();
      }
    },
    use: () => useSyncExternalStore(subscribe, read, () => fallback),
    script: `document.documentElement.dataset.${attribute}=localStorage.getItem(${JSON.stringify(storageKey)})||"";`,
  };
}

const rowStyle = createPreference<RowStyle>({
  storageKey: "visonaut.review.rows",
  attribute: "rows",
  values: ["pictures", "gallery", "names"],
});

const listOpen = createPreference<"true" | "false">({
  storageKey: "visonaut.review.sidebar",
  attribute: "list",
  values: ["true", "false"],
});

export const useRowStyle = rowStyle.use;
export const setRowStyle = rowStyle.set;

export function useListOpen() {
  return listOpen.use() === "true";
}

export function setListOpen(open: boolean) {
  listOpen.set(open ? "true" : "false");
}

/**
 * Runs in the head of the document, before the first paint. The server sends
 * the loading shape of the review page and cannot read the storage, so the
 * shape has the rows of each style and the list. The attributes show what the
 * browser keeps (see the `rows-*` and `list-closed` variants in `styles.css`).
 */
export const listDisplayScript = `try{${rowStyle.script}${listOpen.script}}catch{}`;

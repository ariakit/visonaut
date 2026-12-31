import { useEffect, useEffectEvent } from "react";
import type { RefObject } from "react";

export const rowSelector = "a[data-row]";

export interface UseSelectedRowParams {
  /** The box that scrolls the rows. */
  scroller: RefObject<HTMLElement | null>;
  selectedKey: string | null;
  /** Another value means other rows, for example those of a search. */
  rowsKey?: string;
  /** Scrolls the box, so that the row is in view. */
  scrollToRow(box: HTMLElement, row: HTMLElement): void;
}

/**
 * Keeps the selected row in view until the reviewer scrolls. A row that had
 * the focus gives it to the row that a key selects.
 *
 * One scroll after a selection is not enough. The renderer first places the
 * rows with an estimated size and then measures them, which moves the selected
 * row. And a hidden list has no size, so it scrolls when it shows.
 */
export function useSelectedRow({
  scroller,
  selectedKey,
  rowsKey,
  scrollToRow,
}: UseSelectedRowParams) {
  const scroll = useEffectEvent(scrollToRow);
  useEffect(() => {
    const box = scroller.current;
    if (!box || !selectedKey) return;
    const selector = `${rowSelector}[data-row="${CSS.escape(selectedKey)}"]`;
    // Where the last scroll of this effect left the box.
    let place: { left: number; top: number } | null = null;
    const show = () => {
      if (!box.clientHeight) {
        place = null;
        return;
      }
      // The reviewer scrolled, so the rows stay where they are.
      if (place && Math.abs(box.scrollTop - place.top) > 1) return;
      if (place && Math.abs(box.scrollLeft - place.left) > 1) return;
      const row = box.querySelector<HTMLElement>(selector);
      if (!row) return;
      scroll(box, row);
      place = { left: box.scrollLeft, top: box.scrollTop };
    };
    show();
    const observer = new ResizeObserver(show);
    observer.observe(box);
    // Only the rows beside the selected one: a group that the reviewer opens
    // above it must stay in view.
    const rows = box.querySelector(selector)?.closest("ul");
    if (rows) {
      observer.observe(rows);
    }
    const active = box.ownerDocument.activeElement;
    if (active?.matches(rowSelector) && box.contains(active)) {
      box.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
    }
    return () => observer.disconnect();
  }, [scroller, selectedKey, rowsKey]);
}

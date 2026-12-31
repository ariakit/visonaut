import type { SessionItem } from "../session.ts";
import { getStripStatusName, StatusGlyph } from "../status.tsx";
import { countStripStatuses } from "./model.ts";

/** The most marks in a row. Above it, each state has one mark with its count. */
const mostMarks = 8;

/** The state of each variant of a screenshot, as one mark for each. */
export function VariantMarks({ item }: { item: SessionItem }) {
  if (item.variants.length > mostMarks) {
    return (
      <span className="flex items-center gap-2 tabular-nums">
        {countStripStatuses(item.variants).map(({ status, count }) => (
          <span key={status} className="flex items-center gap-0.5">
            <StatusGlyph status={status} decorative />
            {count}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-0.5">
      {item.variants.map((variant) => (
        <StatusGlyph key={variant.key} status={getStripStatusName(variant)} decorative />
      ))}
    </span>
  );
}

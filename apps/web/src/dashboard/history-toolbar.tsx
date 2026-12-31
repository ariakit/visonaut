import { cx } from "clava";
import { ArrowDownUp, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { IconButton } from "../components/kit/controls.tsx";
import { formatCount } from "../components/kit/format.ts";
import { overlayText } from "../components/kit/tokens.ts";
import {
  ComboboxItem,
  ComboboxItemLabel,
  ComboboxItemSlot,
  ComboboxPopover,
  ComboboxProvider,
  ComboboxSelect,
} from "../components/ui/combobox.tsx";
import { Input, InputGroup, InputSlot } from "../components/ui/input.tsx";
import { allResultsLabel, sortLabels, sorts } from "./history-model.ts";
import type { ResultFilter, ResultOption } from "./history-model.ts";
import type { HistorySort } from "./history-search.ts";

export interface HistoryToolbarProps {
  searchRef?: RefObject<HTMLInputElement | null>;
  query: string;
  /** Absent while the page has no runs: the controls are then disabled. */
  onQueryChange?(query: string): void;
  result: ResultFilter;
  resultOptions?: readonly ResultOption[];
  onResultChange?(result: ResultFilter): void;
  sort: HistorySort;
  onSortChange?(sort: HistorySort): void;
}

type ResultControlProps = Pick<HistoryToolbarProps, "result" | "resultOptions" | "onResultChange">;

function ResultSelect({ result, resultOptions, onResultChange }: ResultControlProps) {
  const selected = resultOptions?.find((option) => option.value === result);
  return (
    <ComboboxProvider
      selectedValue={selected?.label ?? allResultsLabel}
      setSelectedValue={(value) => {
        const match = resultOptions?.find((option) => option.label === value);
        if (match) {
          onResultChange?.(match.value);
        }
      }}
    >
      <ComboboxSelect aria-label="Result" disabled={!resultOptions} />
      <ComboboxPopover unmountOnHide className={cx(overlayText, "min-w-56")}>
        {resultOptions?.map((option) => (
          <ComboboxItem key={option.value} value={option.label} checkmark="before">
            <ComboboxItemLabel className="flex-1">{option.label}</ComboboxItemLabel>
            <ComboboxItemSlot $kind="text" $ink={60} className="tabular-nums">
              {formatCount(option.count)}
            </ComboboxItemSlot>
          </ComboboxItem>
        ))}
      </ComboboxPopover>
    </ComboboxProvider>
  );
}

/** The controls of History: the search, the result, and the order. */
export function HistoryToolbar({
  searchRef,
  query,
  onQueryChange,
  sort,
  onSortChange,
  ...resultProps
}: HistoryToolbarProps) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <InputGroup className="w-80 max-sm:w-full">
        <InputSlot aria-hidden>
          <Search />
        </InputSlot>
        <Input
          ref={searchRef}
          type="search"
          value={query}
          disabled={!onQueryChange}
          onChange={(event) => onQueryChange?.(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // Escape clears the search first, then leaves the field.
            if (query) {
              onQueryChange?.("");
            } else {
              event.currentTarget.blur();
            }
          }}
          aria-label="Search runs"
          placeholder="Title, number, or commit"
          className="[&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <InputSlot>
            <IconButton
              label="Clear search"
              icon={<X />}
              $p={1}
              onClick={() => {
                onQueryChange?.("");
                // The button goes with the text.
                searchRef?.current?.focus();
              }}
            />
          </InputSlot>
        )}
      </InputGroup>
      <ResultSelect {...resultProps} />
      <ComboboxProvider
        selectedValue={sortLabels[sort]}
        setSelectedValue={(value) => {
          const match = sorts.find((entry) => sortLabels[entry] === value);
          if (match) {
            onSortChange?.(match);
          }
        }}
      >
        <ComboboxSelect
          aria-label="Sort"
          icon={<ArrowDownUp />}
          disabled={!onSortChange}
          className="ms-auto"
        />
        <ComboboxPopover unmountOnHide className={overlayText}>
          {sorts.map((entry) => (
            <ComboboxItem key={entry} value={sortLabels[entry]} checkmark="before" />
          ))}
        </ComboboxPopover>
      </ComboboxProvider>
    </div>
  );
}

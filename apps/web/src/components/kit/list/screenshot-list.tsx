import * as ak from "@ariakit/react";
import { useMergeRefs } from "@ariakit/react-utils";
import { cx } from "clava";
import { GalleryVertical, LayoutList, List, ListFilter, Search, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Fragment, memo, useRef } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode, Ref } from "react";
import { Badge } from "../../ui/badge.tsx";
import { Button, ButtonSlot } from "../../ui/button.tsx";
import {
  ComboboxItem,
  ComboboxItemLabel,
  ComboboxItemSlot,
  ComboboxPopover,
  ComboboxProvider,
  ComboboxSelect,
} from "../../ui/combobox.tsx";
import { Frame } from "../../ui/frame.tsx";
import { Input, InputGroup, InputSlot } from "../../ui/input.tsx";
import {
  Nav,
  NavDisclosure,
  NavDisclosureButton,
  NavLink,
  NavLinkContent,
  NavLinkDescription,
  NavLinkLabel,
  NavSlot,
} from "../../ui/nav.tsx";
import { Separator } from "../../ui/separator.tsx";
import { Text } from "../../ui/text.tsx";
import { Hint, IconButton, Menu, MenuRadioItem } from "../controls.tsx";
import { formatCount } from "../format.ts";
import { PlaceLink } from "../place.tsx";
import type { SessionItem } from "../session.ts";
import { getReviewStatusName, StatusGlyph } from "../status.tsx";
import { overlayText, panelHeader } from "../tokens.ts";
import { VariantMarks } from "./marks.tsx";
import {
  defaultListFilter,
  getContextPath,
  getItemKind,
  getMeasure,
  getRowName,
  getRowStrength,
  listStatuses,
  listStatusGlyphs,
  listStatusLabels,
} from "./model.ts";
import { RowWindow } from "./row-window.tsx";
import { Thumb } from "./thumb.tsx";
import { rowStyles, setRowStyle, useRowStyle } from "./list-display.ts";
import type { RowStyle } from "./list-display.ts";
import type { ScreenshotListState } from "./use-screenshot-list.ts";
import { rowSelector, useSelectedRow } from "./use-selected-row.ts";

// The height of a row before the browser measures it, in pixels.
const rowSizes: Record<RowStyle, number> = { pictures: 76, gallery: 220, names: 38 };

// The width of a picture of the filmstrip with its gap, in pixels.
const stripRowSize = 116;

interface RowProps {
  item: SessionItem;
  form: RowStyle;
  familyLabel: string;
  selected: boolean;
  /** The row that takes the focus when the list gets it: one Tab stop. */
  tabStop: boolean;
  onSelect(itemKey: string): void;
}

// A decision changes one item object, so only its row renders again.
const Row = memo(function Row({ item, form, familyLabel, selected, tabStop, onSelect }: RowProps) {
  const strength = getRowStrength(item);
  const measure = getMeasure(item);
  const kind = getItemKind(item);
  const facts = kind ? (kind === "added" ? "Added" : "Removed") : measure;
  const label = (
    <NavLinkLabel
      $truncate
      className={strength === "open" ? "font-medium" : "ak-ink-70"}
      text={item.label}
    />
  );
  return (
    <NavLink
      aria-label={getRowName(item)}
      aria-current={selected ? "true" : undefined}
      data-row={item.key}
      tabIndex={tabStop ? 0 : -1}
      // The row window gives each row its list item.
      item={false}
      render={
        <PlaceLink
          itemKey={item.key}
          onClick={(event: MouseEvent) => {
            if (event.button !== 0) return;
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            // The row also selects at once: the address can name it already.
            onSelect(item.key);
          }}
        />
      }
    >
      {form === "pictures" && (
        <>
          <Thumb item={item} className="w-20 flex-none" />
          <NavLinkContent>
            {label}
            <NavLinkDescription>
              {[getContextPath(item, familyLabel), facts].filter(Boolean).join(" · ")}
            </NavLinkDescription>
            <span className="flex h-lh items-center">
              <VariantMarks item={item} />
            </span>
          </NavLinkContent>
        </>
      )}
      {form === "gallery" && (
        <span className="grid min-w-0 flex-1 gap-2 pb-1">
          <Thumb whole item={item} className="w-full" />
          <span className="flex min-w-0 items-center justify-between gap-3">
            {label}
            <VariantMarks item={item} />
          </span>
        </span>
      )}
      {form === "names" && (
        <>
          <NavSlot>
            <StatusGlyph status={getReviewStatusName(item)} decorative />
          </NavSlot>
          <span className="min-w-0 flex-1 truncate text-start">{label}</span>
          {facts && (
            <NavSlot $kind="text">
              <Text $ink={60} className="tabular-nums">
                {facts}
              </Text>
            </NavSlot>
          )}
        </>
      )}
    </NavLink>
  );
});

interface RowsProps {
  list: ScreenshotListState;
  form: RowStyle;
  /** The box that scrolls the rows. */
  ref: Ref<HTMLDivElement>;
}

/** The rows of the list in one form. Only the rows in view are in the page. */
function Rows({ list, form, ref }: RowsProps) {
  const body = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMergeRefs(body, ref);
  const { rows, comparing, families, familiesReady, selectedKey, filter } = list;
  const inList = selectedKey != null && list.order.includes(selectedKey);
  const tabStopKey = inList ? selectedKey : (rows[0]?.key ?? null);

  useSelectedRow({
    scroller: body,
    selectedKey,
    rowsKey: `${filter.status} ${familiesReady} ${filter.query}`,
    // Only the list scrolls. `scrollIntoView` would also scroll the page.
    scrollToRow: (box, row) => {
      const boxRect = box.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const gutter = 8;
      if (rowRect.top < boxRect.top + gutter) {
        box.scrollTop -= boxRect.top + gutter - rowRect.top;
      } else if (rowRect.bottom > boxRect.bottom - gutter) {
        box.scrollTop += rowRect.bottom - boxRect.bottom + gutter;
      }
    },
  });

  // Up and Down on a row. The page binds the same keys for every other place.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    // The button of a group keeps its own keys. The target of a key is an element.
    if (!(event.target as HTMLElement).matches(rowSelector)) return;
    event.preventDefault();
    list.step(event.key === "ArrowDown" ? 1 : -1);
  };

  const renderWindow = (items: readonly SessionItem[], rowForm: RowStyle, name: string) => (
    <RowWindow
      items={items}
      scroller={body}
      estimatedSize={rowSizes[rowForm]}
      selectedKey={selectedKey}
      tabStopKey={tabStopKey}
    >
      {(item) => (
        <Row
          item={item}
          form={rowForm}
          familyLabel={list.labels.get(item.family) ?? name}
          selected={item.key === selectedKey}
          tabStop={item.key === tabStopKey}
          onSelect={list.select}
        />
      )}
    </RowWindow>
  );

  const renderSection = (props: {
    key: string;
    label: string;
    items: readonly SessionItem[];
    open: boolean;
    setOpen(open: boolean): void;
  }) => (
    <NavDisclosure
      key={props.key}
      open={props.open}
      setOpen={props.setOpen}
      content={{ guide: false }}
      button={
        <NavDisclosureButton label={props.label}>
          <NavSlot $kind="text">
            <Text $ink={60} className="tabular-nums">
              {formatCount(props.items.length)}
            </Text>
          </NavSlot>
        </NavDisclosureButton>
      }
    >
      {props.open && renderWindow(props.items, "names", props.label)}
    </NavDisclosure>
  );

  return (
    <Frame
      $p={2}
      ref={mergedRef}
      onKeyDown={onKeyDown}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]"
    >
      <Nav landmark={false} list={false} $cover aria-label="Screenshots" scrollToCurrent={false}>
        {rows.length > 0 && renderWindow(rows, form, "")}
        {comparing.length > 0 && (
          <ul>
            {renderSection({
              key: "comparing",
              label: "Comparing",
              items: comparing,
              open: list.comparingOpen,
              setOpen: list.setComparingOpen,
            })}
          </ul>
        )}
        {families && familiesReady && (
          <ul className="grid gap-px">
            {families.map((group) =>
              renderSection({
                key: group.family,
                label: group.label,
                items: group.items,
                open: list.isFamilyOpen(group.family),
                setOpen: (open) => list.setFamilyOpen(group.family, open),
              }),
            )}
          </ul>
        )}
      </Nav>
      <EmptyNote list={list} />
    </Frame>
  );
}

function EmptyNote({ list }: { list: ScreenshotListState }) {
  const { filter } = list;
  if (list.families && !list.familiesReady) {
    return (
      <Text $ink={60} role="status" render={<p />} className="p-3">
        Loading the unchanged screenshots…
      </Text>
    );
  }
  if (list.rows.length || list.comparing.length || list.families?.length) return null;
  const searched = filter.query.trim();
  const isDefault = filter.status === defaultListFilter.status;
  return (
    <div className="grid justify-items-start gap-2 p-3">
      <Text $ink={70} role="status" render={<p />}>
        {searched
          ? `Nothing matches “${searched}”`
          : isDefault
            ? "No screenshot changed"
            : `No screenshot is in “${listStatusLabels[filter.status]}”`}
      </Text>
      {(searched || !isDefault) && (
        <Button $lightnessPush onClick={() => (searched ? list.setQuery("") : list.reset())}>
          {searched ? "Clear the search" : "Show all changes"}
        </Button>
      )}
    </div>
  );
}

interface RowStyleOption {
  label: string;
  icon: LucideIcon;
}

const rowStyleOptions: Record<RowStyle, RowStyleOption> = {
  pictures: { label: "Pictures and facts", icon: LayoutList },
  gallery: { label: "Large pictures", icon: GalleryVertical },
  names: { label: "Names only", icon: List },
};

/** How the list shows its rows. The browser remembers it. */
function RowStyleMenu() {
  const rowStyle = useRowStyle();
  const menu = ak.useMenuStore({
    placement: "bottom-end",
    values: { rows: rowStyle },
    setValues: (values) => {
      const next = rowStyles.find((style) => style === values.rows);
      if (next) {
        setRowStyle(next);
      }
    },
  });
  const { icon: Icon, label } = rowStyleOptions[rowStyle];
  return (
    <ak.MenuProvider store={menu}>
      {/* The tooltip has a popover context of its own, so the button takes the
          menu store by name. */}
      <Hint label="Display">
        <ak.MenuButton store={menu} render={<Button aria-label={`Display: ${label}`} />}>
          <ButtonSlot>
            <Icon />
          </ButtonSlot>
        </ak.MenuButton>
      </Hint>
      <Menu aria-label="Display">
        {rowStyles.map((style) => {
          const option = rowStyleOptions[style];
          return (
            <MenuRadioItem key={style} name="rows" value={style} icon={<option.icon />} hideOnClick>
              {option.label}
            </MenuRadioItem>
          );
        })}
      </Menu>
    </ak.MenuProvider>
  );
}

interface ListFilterFieldProps extends Pick<ScreenshotListProps, "list" | "start"> {
  /** Down, or Escape in an empty search: the focus goes to the rows. */
  onLeave(): void;
}

/** The search, the display, and the status of the list. */
function ListFilterField({ list, start, onLeave }: ListFilterFieldProps) {
  const search = useRef<HTMLInputElement>(null);
  const { query, status } = list.filter;
  return (
    <Frame
      $p={2}
      className={cx(panelHeader, "flex flex-none items-center gap-1 border-b border-(--ak-edge)")}
    >
      {start}
      <InputGroup className="min-w-0 flex-1">
        <InputSlot aria-hidden>
          <Search />
        </InputSlot>
        <Input
          ref={search}
          type="search"
          aria-label="Search screenshots"
          placeholder="Search"
          value={query}
          onChange={(event) => list.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              if (query) {
                list.setQuery("");
              } else {
                onLeave();
              }
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              onLeave();
              return;
            }
            if (event.key !== "Enter") return;
            event.preventDefault();
            const first = list.order[0];
            if (first != null) {
              list.select(first);
            }
          }}
          className="[&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <InputSlot>
            <IconButton
              label="Clear the search"
              icon={<X />}
              $p={1}
              onClick={() => {
                list.setQuery("");
                // The button goes with the text.
                search.current?.focus();
              }}
            />
          </InputSlot>
        )}
      </InputGroup>
      <RowStyleMenu />
      <ComboboxProvider
        selectedValue={listStatusLabels[status]}
        setSelectedValue={(value) => {
          const next = listStatuses.find((entry) => listStatusLabels[entry] === value);
          if (next) {
            list.setStatus(next);
          }
        }}
      >
        <ComboboxSelect
          aria-label={`Show: ${listStatusLabels[status]}`}
          icon={<ListFilter />}
          chevron={false}
          displayValue={
            status === defaultListFilter.status ? (
              <Badge className="tabular-nums">{formatCount(list.counts.changes)}</Badge>
            ) : (
              listStatusLabels[status]
            )
          }
        />
        <ComboboxPopover unmountOnHide className={cx(overlayText, "min-w-52")}>
          {listStatuses.map((entry) => {
            const glyph = listStatusGlyphs[entry];
            return (
              <Fragment key={entry}>
                {/* The other screenshots of the run are a group of their own. */}
                {entry === "unchanged" && <Separator role="presentation" className="my-1" />}
                <ComboboxItem value={listStatusLabels[entry]} checkmark="before">
                  <ComboboxItemLabel className="flex-1">
                    {listStatusLabels[entry]}
                  </ComboboxItemLabel>
                  {glyph && (
                    <ComboboxItemSlot>
                      <StatusGlyph status={glyph} decorative />
                    </ComboboxItemSlot>
                  )}
                  {list.counts[entry] > 0 && (
                    <ComboboxItemSlot $kind="text" className="tabular-nums ak-ink-60">
                      {formatCount(list.counts[entry])}
                    </ComboboxItemSlot>
                  )}
                </ComboboxItem>
              </Fragment>
            );
          })}
        </ComboboxPopover>
      </ComboboxProvider>
    </Frame>
  );
}

export interface ScreenshotListProps {
  list: ScreenshotListState;
  /** A control before the search. */
  start?: ReactNode;
  className?: string;
}

/** The screenshots with a change: the search, the status, and the rows. */
export function ScreenshotList({ list, start, className }: ScreenshotListProps) {
  const rowStyle = useRowStyle();
  const rows = useRef<HTMLDivElement>(null);
  const focusRows = () => {
    const box = rows.current;
    const row = box?.querySelector<HTMLElement>(`${rowSelector}[tabindex="0"]`);
    (row ?? box?.querySelector<HTMLElement>("a, button"))?.focus();
  };
  const unchanged = list.families && list.familiesReady ? list.order.length : 0;
  const shown = list.families ? unchanged : list.rows.length;
  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <ListFilterField list={list} start={start} onLeave={focusRows} />
      {/* Another style has rows of another height, so it is a new list. */}
      <Rows key={rowStyle} list={list} form={rowStyle} ref={rows} />
      {/* A search says how much it found. An empty list has a note of its own. */}
      {shown > 0 && (
        <div role="status" className="sr-only">
          {formatCount(shown, "screenshot")}
        </div>
      )}
    </div>
  );
}

export interface FilmstripProps {
  list: ScreenshotListState;
  className?: string;
}

/**
 * The screenshots as one row of pictures, in run order. Only the pictures in
 * view are in the page.
 */
export function Filmstrip({ list, className }: FilmstripProps) {
  const root = useRef<HTMLDivElement>(null);
  const { selectedKey } = list;
  const items = list.families ? list.families.flatMap((group) => group.items) : list.rows;
  const inStrip = items.some((item) => item.key === selectedKey);
  // One Tab stop, as in the list. Up and Down step through the screenshots.
  const tabStopKey = inStrip ? selectedKey : (items[0]?.key ?? null);
  useSelectedRow({
    scroller: root,
    selectedKey,
    rowsKey: `${inStrip} ${list.filter.query}`,
    scrollToRow: (box, row) => {
      const boxRect = box.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      box.scrollLeft += rowRect.left - boxRect.left - (box.clientWidth - rowRect.width) / 2;
    },
  });
  return (
    <Frame
      $p={2}
      ref={root}
      className={cx(
        "relative overflow-x-auto overscroll-contain [scrollbar-width:thin]",
        className,
      )}
    >
      <Nav
        landmark={false}
        list={false}
        aria-label="Screenshots"
        scrollToCurrent={false}
        className="mx-auto w-max"
      >
        <RowWindow
          items={items}
          scroller={root}
          horizontal
          estimatedSize={stripRowSize}
          selectedKey={selectedKey}
          tabStopKey={tabStopKey}
        >
          {(item) => (
            <NavLink
              aria-label={getRowName(item)}
              aria-current={item.key === selectedKey ? "true" : undefined}
              data-row={item.key}
              tabIndex={item.key === tabStopKey ? 0 : -1}
              item={false}
              render={<PlaceLink itemKey={item.key} onSelect={() => list.select(item.key)} />}
            >
              <span className="grid min-w-0 flex-1 gap-1">
                <Thumb item={item} className="w-full" />
                <span className="flex min-w-0 items-center justify-between gap-2 text-xs">
                  <NavLinkLabel $truncate text={item.label} />
                  <StatusGlyph status={getReviewStatusName(item)} decorative />
                </span>
              </span>
            </NavLink>
          )}
        </RowWindow>
      </Nav>
    </Frame>
  );
}

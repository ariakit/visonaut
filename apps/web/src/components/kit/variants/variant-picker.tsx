import * as ak from "@ariakit/react";
import { cx } from "clava";
import { ChevronDown, ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { Fragment, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Button, ButtonLabel, ButtonSlot } from "../../ui/button.tsx";
import { Popover, PopoverDisclosure, PopoverProvider, PopoverScroller } from "../../ui/popover.tsx";
import { Text } from "../../ui/text.tsx";
import { Hint, IconButton } from "../controls.tsx";
import { useShortcuts } from "../keys.tsx";
import { PlaceLink } from "../place.tsx";
import { getVariantTable } from "../session.ts";
import type { SessionItem, SessionVariant, VariantTable } from "../session.ts";
import { getStripStatusName, StatusGlyph } from "../status.tsx";
import { overlayText } from "../tokens.ts";
import { getStateWord, getVariantKey, getVariantName } from "./model.ts";

export interface VariantPickerProps {
  item: SessionItem;
  variant: SessionVariant;
  onSelect(index: number): void;
  className?: string;
}

/** A variant in the column of another one, some rows above or below it. */
function findInColumn(
  { rows, tone }: VariantTable<SessionVariant>,
  variant: SessionVariant,
  step: 1 | -1,
) {
  const start = rows.findIndex((row) => row.cells.some((cell) => cell.includes(variant)));
  const column = rows[start]?.cells.findIndex((cell) => cell.includes(variant)) ?? -1;
  // A row can have no variant in this column.
  for (let i = start + step; i >= 0 && i < rows.length; i += step) {
    const cell = rows[i]?.cells[column];
    const same = cell?.find((entry) => !tone || entry.axes[tone] === variant.axes[tone]);
    const found = same ?? cell?.[0];
    if (found) return found.index;
  }
  return undefined;
}

interface VariantTableViewProps {
  table: VariantTable<SessionVariant>;
  renderMark(entry: SessionVariant, children?: ReactNode): ReactNode;
}

/** The variants with a column for each browser. One row needs no labels. */
function VariantTableView({ table, renderMark }: VariantTableViewProps) {
  const { columns, rows, tone } = table;
  const hasLabels = rows.length > 1;
  return (
    <div
      className="grid w-max items-center gap-x-4 gap-y-0.5"
      style={{
        gridTemplateColumns: `repeat(${columns.length + (hasLabels ? 1 : 0)}, max-content)`,
      }}
    >
      {hasLabels && <span />}
      {columns.map((column) => (
        <Text key={column} $ink={70} className="px-1.5">
          {column}
        </Text>
      ))}
      {rows.map((row) => (
        <Fragment key={row.label}>
          {hasLabels && (
            <Text $ink={70} className="pe-2">
              {row.label}
            </Text>
          )}
          {row.cells.map((cell, index) => (
            <div key={columns[index]} className="flex gap-0.5">
              {cell.map((entry) =>
                renderMark(
                  entry,
                  tone && (
                    <ButtonSlot $ink={70}>
                      {entry.axes[tone] === "dark" ? <Moon /> : <Sun />}
                    </ButtonSlot>
                  ),
                ),
              )}
            </div>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

interface VariantMarksProps extends Omit<VariantPickerProps, "className"> {
  onPick(index: number): void;
  onClose(): void;
}

/**
 * The links to the variants, in the popup. They are one toolbar, and the
 * selected one is its Tab stop. The arrow keys, Home, and End select another
 * one, also while the keys of the page are off, and the focus follows the
 * selection. A click picks a variant.
 */
function VariantMarks({ item, variant, onSelect, onPick, onClose }: VariantMarksProps) {
  const root = useRef<HTMLDivElement>(null);
  const { enabled } = useShortcuts();
  const baseId = useId();
  const getMarkId = (index: number) => `${baseId}-${index}`;
  const selectedId = getMarkId(variant.index);
  const table = getVariantTable(item.variants);

  const getTarget = (key: string) => {
    if (key === "ArrowLeft") return variant.index - 1;
    if (key === "ArrowRight") return variant.index + 1;
    if (key === "Home") return 0;
    if (key === "End") return item.variants.length - 1;
    if (key === "ArrowUp") return table ? findInColumn(table, variant, -1) : variant.index - 1;
    if (key === "ArrowDown") return table ? findInColumn(table, variant, 1) : variant.index + 1;
    return undefined;
  };

  // The capture phase runs before the keys of the toolbar, which would move the
  // focus alone.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // The tooltip of the focused variant would take the first Escape.
    if (event.key === "Escape") {
      onClose();
      return;
    }
    // The page leaves its number keys to the popup, which is a dialog.
    const numbered = enabled
      ? item.variants.find((entry) => getVariantKey(entry) === event.key)
      : undefined;
    const isArrow = /^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(event.key);
    if (!isArrow && !numbered) return;
    // At either end, the key does nothing. A held key does not repeat the
    // selection, as the keys of the page do not.
    event.preventDefault();
    if (event.repeat) return;
    const target = numbered?.index ?? getTarget(event.key);
    if (target == null || !item.variants[target]) return;
    onSelect(target);
  };

  // Enter must not select the variant of before again.
  useLayoutEffect(() => {
    const box = root.current;
    const active = box?.ownerDocument.activeElement;
    if (!box || !active || !box.contains(active)) return;
    const current = box.ownerDocument.getElementById(selectedId);
    if (!current || current === active) return;
    current.focus();
  }, [selectedId]);

  const renderMark = (entry: SessionVariant, children?: ReactNode) => {
    const key = getVariantKey(entry);
    return (
      <Hint
        // The key is a place and not a variant, so another screenshot keeps the
        // tooltips and only changes their props.
        key={entry.index}
        label={`${getStateWord(entry)}: ${entry.name}`}
        shortcut={key ? [key] : undefined}
      >
        <Button
          $p={1.5}
          $selectedOffset={2}
          aria-label={getVariantName(entry)}
          aria-current={entry === variant ? "true" : undefined}
          render={
            <ak.ToolbarItem
              id={getMarkId(entry.index)}
              render={
                <PlaceLink
                  itemKey={item.key}
                  variantKey={entry.key}
                  onSelect={() => onPick(entry.index)}
                />
              }
            />
          }
        >
          {children}
          <ButtonSlot>
            <StatusGlyph status={getStripStatusName(entry)} decorative />
          </ButtonSlot>
        </Button>
      </Hint>
    );
  };

  return (
    // The selection sets the Tab stop. A focus alone does not move it.
    <ak.ToolbarProvider activeId={selectedId} setActiveId={() => {}}>
      <ak.Toolbar ref={root} aria-label="Variants" onKeyDownCapture={onKeyDownCapture}>
        {table ? (
          <VariantTableView table={table} renderMark={renderMark} />
        ) : (
          <div className="grid">
            {item.variants.map((entry) =>
              renderMark(
                entry,
                <ButtonLabel $grow className="text-start">
                  {entry.name}
                </ButtonLabel>,
              ),
            )}
          </div>
        )}
      </ak.Toolbar>
    </ak.ToolbarProvider>
  );
}

/**
 * The control that selects a variant of the screenshot: the name and the state
 * of the selected one, a step to each side, and a popup with all of them. It is
 * one line high for any number of variants.
 */
export function VariantPicker({ item, variant, onSelect, className }: VariantPickerProps) {
  const [open, setOpen] = useState(false);
  const { index, name } = variant;
  const count = item.variants.length;
  const positionWidth = `${String(count).length * 2 + 1}ch`;
  return (
    <div role="group" aria-label="Variant" className={cx("flex items-center gap-0.5", className)}>
      <IconButton
        label="Previous variant"
        shortcut={["←"]}
        icon={<ChevronLeft />}
        disabled={index <= 0}
        accessibleWhenDisabled
        onClick={() => onSelect(index - 1)}
      />
      <PopoverProvider open={open} setOpen={setOpen} placement="bottom">
        <PopoverDisclosure
          $border
          className="min-w-0"
          aria-label={getVariantName(variant)}
          aria-description={`${index + 1} of ${count}`}
        >
          <ButtonSlot>
            <StatusGlyph status={getStripStatusName(variant)} decorative />
          </ButtonSlot>
          {/* The names of all variants hold the width, so nothing moves at a step. */}
          <ButtonLabel className="grid max-w-80 grid-cols-[minmax(0,1fr)] text-start *:col-start-1 *:row-start-1 *:truncate">
            {item.variants.map((entry) => (
              <span key={entry.index} aria-hidden className="invisible">
                {entry.name}
              </span>
            ))}
            <span>{name}</span>
          </ButtonLabel>
          <ButtonSlot $kind="text">
            <Text
              $ink={60}
              className="text-end tabular-nums"
              style={{ minWidth: positionWidth }}
            >{`${index + 1}/${count}`}</Text>
          </ButtonSlot>
          <ButtonSlot $size="sm">
            <ChevronDown />
          </ButtonSlot>
        </PopoverDisclosure>
        <Popover
          portal
          unmountOnHide
          gutter={8}
          aria-label="Variants"
          className={cx(
            overlayText,
            "flex max-h-(--popover-available-height) max-w-[min(44rem,95vw)] flex-col",
          )}
        >
          <PopoverScroller>
            <VariantMarks
              item={item}
              variant={variant}
              onSelect={onSelect}
              onPick={(target) => {
                onSelect(target);
                setOpen(false);
              }}
              onClose={() => setOpen(false)}
            />
          </PopoverScroller>
        </Popover>
      </PopoverProvider>
      <IconButton
        label="Next variant"
        shortcut={["→"]}
        icon={<ChevronRight />}
        disabled={index === count - 1}
        accessibleWhenDisabled
        onClick={() => onSelect(index + 1)}
      />
    </div>
  );
}

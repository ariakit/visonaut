import * as ak from "@ariakit/react";
import { cx } from "clava";
import { Moon, Sun } from "lucide-react";
import { useId, useLayoutEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { ButtonGroup } from "../../ui/button-group.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../../ui/button.tsx";
import { Text } from "../../ui/text.tsx";
import { Hint } from "../controls.tsx";
import { PlaceLink } from "../place.tsx";
import { getVariantMatrix } from "../session.ts";
import type { SessionItem, SessionVariant } from "../session.ts";
import { getStripStatusName, StatusGlyph } from "../status.tsx";
import { getStateWord, getVariantKey, getVariantName } from "./model.ts";

export interface VariantPickerProps {
  item: SessionItem;
  variant: SessionVariant;
  onSelect(index: number): void;
  className?: string;
}

function getShortcut(variant: SessionVariant) {
  const key = getVariantKey(variant);
  return key ? [key] : undefined;
}

interface MatrixMarkProps {
  item: SessionItem;
  entry: SessionVariant;
  id: string;
  selected: boolean;
  /** Shows the name in place of the color scheme. */
  named: boolean;
  onSelect(index: number): void;
}

/** A link to one variant: its color scheme or its name, and its state. */
function MatrixMark({ item, entry, id, selected, named, onSelect }: MatrixMarkProps) {
  const Icon = entry.axes.colorScheme === "dark" ? Moon : Sun;
  return (
    <Hint label={`${getStateWord(entry)}: ${entry.name}`} shortcut={getShortcut(entry)}>
      <Button
        $p={1.5}
        $selectedOffset={2}
        aria-label={getVariantName(entry)}
        aria-current={selected ? "true" : undefined}
        render={
          <ak.ToolbarItem
            id={id}
            render={
              <PlaceLink
                itemKey={item.key}
                variantKey={entry.key}
                onSelect={() => onSelect(entry.index)}
              />
            }
          />
        }
      >
        {named ? (
          <ButtonLabel className="max-w-48">{entry.name}</ButtonLabel>
        ) : (
          <ButtonSlot $ink={70}>
            <Icon />
          </ButtonSlot>
        )}
        <ButtonSlot>
          <StatusGlyph status={getStripStatusName(entry)} decorative />
        </ButtonSlot>
      </Button>
    </Hint>
  );
}

/**
 * The control that selects a variant of the screenshot: each browser with its
 * light and its dark variant. The variants are one toolbar, and the selected
 * one is its Tab stop. Left, Right, Home, and End on a variant select another
 * one in the order on screen, also while the keys of the page are off, and the
 * focus follows the selection.
 */
export function VariantPicker({ item, variant, onSelect, className }: VariantPickerProps) {
  const root = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const getMarkId = (index: number) => `${baseId}-${index}`;
  const selectedId = getMarkId(variant.index);
  // The page has room only for the rows with a change, and for the selected one.
  const matrix = getVariantMatrix(item.variants);
  const rows = (matrix ?? [{ label: "", variants: item.variants }]).filter(
    (row) =>
      row.variants.includes(variant) || row.variants.some((entry) => entry.status !== "unchanged"),
  );

  // The capture phase runs before the keys of the toolbar, which would move the
  // focus alone, and before the keys of the page.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const last = item.variants.length - 1;
    const targets: Partial<Record<string, number>> = {
      ArrowLeft: variant.index - 1,
      ArrowRight: variant.index + 1,
      Home: 0,
      End: last,
    };
    const target = targets[event.key];
    if (target == null) return;
    // At either end, the key does nothing. A held key does not repeat the
    // selection, as the keys of the page do not.
    event.preventDefault();
    if (event.repeat) return;
    if (target < 0 || target > last) return;
    onSelect(target);
  };

  // Enter must not select the variant of before again.
  useLayoutEffect(() => {
    const box = root.current;
    if (!box) return;
    const active = box.ownerDocument.activeElement;
    if (!active || !box.contains(active)) return;
    const current = box.ownerDocument.getElementById(selectedId);
    if (!current || current === active) return;
    current.focus({ preventScroll: true });
  }, [selectedId]);

  // The selected variant stays in view. Only the toolbar scrolls:
  // `scrollIntoView` would also scroll the page.
  useLayoutEffect(() => {
    const box = root.current;
    const current = box?.ownerDocument.getElementById(selectedId);
    if (!box || !current) return;
    const boxRect = box.getBoundingClientRect();
    const currentRect = current.getBoundingClientRect();
    // The padding of the toolbar, which keeps the focus ring on screen.
    const gutter = 4;
    if (currentRect.top < boxRect.top + gutter) {
      box.scrollTop -= boxRect.top + gutter - currentRect.top;
    } else if (currentRect.bottom > boxRect.bottom - gutter) {
      box.scrollTop += currentRect.bottom - boxRect.bottom + gutter;
    }
  }, [selectedId, item.key]);

  return (
    // The selection sets the Tab stop. A focus alone does not move it.
    <ak.ToolbarProvider activeId={selectedId} setActiveId={() => {}}>
      <ak.Toolbar
        ref={root}
        aria-label="Variants"
        onKeyDownCapture={onKeyDownCapture}
        className={cx(
          "-m-1 flex max-h-[7rem] flex-wrap items-center gap-x-4 gap-y-1 overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]",
          className,
        )}
      >
        {/* The keys are places and not variants, so a new screenshot keeps the
            tooltips and only changes their props. */}
        {rows.map((row, rowIndex) => (
          <div key={rowIndex} className="flex items-center gap-1.5 whitespace-nowrap">
            {row.label && <Text $ink={70}>{row.label}</Text>}
            <ButtonGroup $p="none" $gap="xs" $layout={matrix ? undefined : "wrap"}>
              {row.variants.map((entry, index) => (
                <MatrixMark
                  key={index}
                  item={item}
                  entry={entry}
                  id={getMarkId(entry.index)}
                  selected={entry === variant}
                  named={!matrix}
                  onSelect={onSelect}
                />
              ))}
            </ButtonGroup>
          </div>
        ))}
      </ak.Toolbar>
    </ak.ToolbarProvider>
  );
}

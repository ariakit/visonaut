import { cx } from "clava";
import { createContext, useContext, useMemo, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { CheckboxDescription, CheckboxField, CheckboxLabel } from "../ui/checkbox.tsx";
import {
  Dialog,
  DialogClose,
  DialogHeader,
  DialogHeaderContent,
  DialogHeading,
  DialogProvider,
} from "../ui/dialog.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { Text } from "../ui/text.tsx";
import { overlayText } from "./tokens.ts";

export interface ShortcutsValue {
  /** False when the person turned the keys off in the Keys dialog. */
  enabled: boolean;
  setEnabled(enabled: boolean): void;
  /** The state of the Keys dialog. */
  open: boolean;
  setOpen(open: boolean): void;
}

const fallback: ShortcutsValue = {
  enabled: true,
  setEnabled: () => {},
  open: false,
  setOpen: () => {},
};

const ShortcutsContext = createContext<ShortcutsValue>(fallback);

// The keyboard switch is one setting for every page of the app. The
// browser keeps it, and this module keeps it when the browser has no storage.
const switchStorageKey = "visonaut.keys";
const switchListeners = new Set<() => void>();
let switchHere: boolean | null = null;

function subscribeToSwitch(listener: () => void) {
  switchListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    switchListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readSwitch() {
  if (switchHere != null) return switchHere;
  try {
    return window.localStorage.getItem(switchStorageKey) !== "off";
  } catch {
    return true;
  }
}

// The server cannot know, so it renders the page with the keys on.
function readSwitchOnServer() {
  return true;
}

function writeSwitch(enabled: boolean) {
  switchHere = enabled;
  try {
    window.localStorage.setItem(switchStorageKey, enabled ? "on" : "off");
  } catch {
    // Without storage, the switch lasts until the next load.
  }
  for (const listener of switchListeners) {
    listener();
  }
}

export interface ShortcutsProviderProps {
  children?: ReactNode;
}

/**
 * Holds the keyboard switch and the state of the Keys dialog for one page.
 * Key hints below it hide while the switch is off. The browser stores the
 * switch, so it is the same on every page.
 */
export function ShortcutsProvider({ children }: ShortcutsProviderProps) {
  const enabled = useSyncExternalStore(subscribeToSwitch, readSwitch, readSwitchOnServer);
  const [open, setOpen] = useState(false);
  const value = useMemo(
    () => ({ enabled, setEnabled: writeSwitch, open, setOpen }),
    [enabled, open],
  );
  return <ShortcutsContext.Provider value={value}>{children}</ShortcutsContext.Provider>;
}

/** The keyboard switch and the dialog state of the page. */
export function useShortcuts(): ShortcutsValue {
  return useContext(ShortcutsContext);
}

/** One key as a person reads it (`A`), or the caps of one chord (`["⇧", "A"]`). */
export type ShortcutKey = string | readonly string[];

export interface ShortcutEntry {
  /** The keys of the row, each one a cap: `["↑", "↓"]`, or `[["⇧", "A"], ["⇧", "X"]]`. */
  keys: readonly ShortcutKey[];
  /** One to three words. */
  label: string;
}

export interface ShortcutGroup {
  title: string;
  items: readonly ShortcutEntry[];
  /** Puts the rows side by side on one line under the other groups. */
  inline?: boolean;
}

/**
 * The keys of the review page: the keys of the app today (D-WORK-03), with
 * `W` and `O` for the swipe and the overlay of D-WORK-02. `D` is the mask
 * switch, not a mode.
 */
export const reviewKeyGroups: readonly ShortcutGroup[] = [
  {
    title: "Navigate",
    items: [
      { keys: ["↑", "↓"], label: "Screenshot" },
      { keys: ["←", "→"], label: "Variant" },
      { keys: ["1–6"], label: "Variant by number" },
      { keys: ["["], label: "List" },
    ],
  },
  {
    title: "Decide",
    items: [
      { keys: ["A"], label: "Approve" },
      { keys: ["X"], label: "Reject" },
      // One chord for each row, so the caps column of this group is as wide
      // as the one of `Navigate` and the words of both groups align.
      { keys: [["⇧", "A"]], label: "Approve all" },
      { keys: [["⇧", "X"]], label: "Reject all" },
      { keys: [["⌘", "Z"]], label: "Undo" },
    ],
  },
  {
    title: "View",
    inline: true,
    items: [
      { keys: ["F"], label: "Current" },
      { keys: ["G"], label: "Baseline" },
      { keys: ["S"], label: "Side by side" },
      { keys: ["W"], label: "Swipe" },
      { keys: ["O"], label: "Overlay" },
      { keys: ["D"], label: "Differences" },
    ],
  },
];

interface KeyCapsProps {
  keys: readonly ShortcutKey[];
}

function KeyCaps({ keys }: KeyCapsProps) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {keys.map((key) => {
        const caps = typeof key === "string" ? [key] : key;
        return (
          <span key={caps.join("+")} className="inline-flex items-center gap-0.5">
            {caps.map((cap) => (
              <Kbd key={cap} $kind="keycap">
                {cap}
              </Kbd>
            ))}
          </span>
        );
      })}
    </span>
  );
}

export interface ShortcutsDialogProps {
  groups: readonly ShortcutGroup[];
}

/** The dialog with each key of the page, and the switch that turns the keys off. */
export function ShortcutsDialog({ groups }: ShortcutsDialogProps) {
  const { open, setOpen, enabled, setEnabled } = useShortcuts();
  return (
    <DialogProvider open={open} setOpen={setOpen}>
      <Dialog unmountOnHide className={cx(overlayText, "flex max-w-xl flex-col gap-5")}>
        <DialogHeader>
          <DialogHeaderContent>
            <DialogHeading>Keyboard shortcuts</DialogHeading>
          </DialogHeaderContent>
          <DialogClose />
        </DialogHeader>
        <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {groups.map((group) => (
            <section
              key={group.title}
              aria-label={group.title}
              className={cx("grid content-start gap-2", group.inline && "sm:col-span-2")}
            >
              <Text $ink={60} $weight="medium" render={<h3 />}>
                {group.title}
              </Text>
              <dl
                className={
                  group.inline
                    ? "grid grid-cols-2 gap-x-10 gap-y-2 sm:grid-cols-3"
                    : "grid content-start gap-2"
                }
              >
                {group.items.map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-4">
                    <dt>{item.label}</dt>
                    <dd className="flex">
                      <KeyCaps keys={item.keys} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <CheckboxField
          $mark="switch"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        >
          <CheckboxLabel>Use shortcuts</CheckboxLabel>
          <CheckboxDescription>This browser remembers it for each page.</CheckboxDescription>
        </CheckboxField>
      </Dialog>
    </DialogProvider>
  );
}

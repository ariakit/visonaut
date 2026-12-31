import * as ak from "@ariakit/react";
import { cx } from "clava";
import type { ReactElement, ReactNode } from "react";
import { Button, ButtonSlot } from "../ui/button.tsx";
import type { ButtonProps } from "../ui/button.tsx";
import { comboboxItem } from "../ui/combobox.tsx";
import { Kbd } from "../ui/kbd.tsx";
import { OptionLabel, OptionSlot } from "../ui/option.tsx";
import { popover, usePopoverPositionerProps } from "../ui/popover.tsx";
import { Separator } from "../ui/separator.tsx";
import { Tooltip, TooltipSlot } from "../ui/tooltip.tsx";
import { useShortcuts } from "./keys.tsx";
import { overlayText } from "./tokens.ts";

/** The props of a link that leaves the app. It opens in a new tab. */
export function getExternalLinkProps(href: string) {
  return { href, target: "_blank", rel: "noreferrer" };
}

export interface HintProps {
  label: string;
  /** The keys of one chord, for example `["⌘", "Z"]`. */
  shortcut?: readonly string[];
  children: ReactElement;
}

/** The name and the key of a control in a tooltip. */
export function Hint({ label, shortcut, children }: HintProps) {
  const { enabled } = useShortcuts();
  return (
    <Tooltip
      text={label}
      // The name of a focused control can lie over the control beside it.
      wrapperProps={{ className: "pointer-events-none" }}
      className={overlayText}
      endSlot={
        shortcut && enabled ? (
          <TooltipSlot $kind="text">
            <Kbd>{shortcut.join("")}</Kbd>
          </TooltipSlot>
        ) : undefined
      }
    >
      {children}
    </Tooltip>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "recipe" | "children"> {
  /** The accessible name, which the tooltip also shows. */
  label: string;
  icon: ReactNode;
  shortcut?: readonly string[];
}

export function IconButton({ label, icon, shortcut, ...props }: IconButtonProps) {
  return (
    <Hint label={label} shortcut={shortcut}>
      <Button aria-label={label} {...props}>
        <ButtonSlot>{icon}</ButtonSlot>
      </Button>
    </Hint>
  );
}

/** The key that a control prints at its end. It hides while the keys are off. */
export function KeySlot({ keys, className }: { keys: readonly string[]; className?: string }) {
  const { enabled } = useShortcuts();
  if (!enabled) return null;
  return (
    <ButtonSlot $kind="text" aria-hidden className={className}>
      <Kbd>{keys.join("")}</Kbd>
    </ButtonSlot>
  );
}

export type MenuProps = ak.MenuProps;

/** The popup of a menu, with the surface of a popover. */
export function Menu({ className, ...props }: MenuProps) {
  const wrapperProps = usePopoverPositionerProps({});
  return (
    <ak.Menu
      portal
      unmountOnHide
      gutter={8}
      wrapperProps={wrapperProps}
      {...popover.jsx({ $p: 1, $rounded: "xl", className: cx(overlayText, "min-w-56", className) })}
      {...props}
    />
  );
}

export interface MenuItemProps extends ak.MenuItemProps {
  icon?: ReactNode;
  shortcut?: readonly string[];
}

export function MenuItem({ icon, shortcut, children, className, ...props }: MenuItemProps) {
  const { enabled } = useShortcuts();
  return (
    <ak.MenuItem {...comboboxItem.jsx({ className: cx("w-full", className) })} {...props}>
      {icon && <OptionSlot>{icon}</OptionSlot>}
      <OptionLabel $grow>{children}</OptionLabel>
      {enabled && shortcut && (
        <OptionSlot $kind="text" aria-hidden>
          <Kbd>{shortcut.join("")}</Kbd>
        </OptionSlot>
      )}
    </ak.MenuItem>
  );
}

export interface MenuRadioItemProps extends ak.MenuItemRadioProps {
  icon?: ReactNode;
}

/** One choice of a set in a menu, with a check at its end. */
export function MenuRadioItem({ icon, children, className, ...props }: MenuRadioItemProps) {
  return (
    <ak.MenuItemRadio {...comboboxItem.jsx({ className: cx("w-full", className) })} {...props}>
      {icon && <OptionSlot>{icon}</OptionSlot>}
      <OptionLabel $grow>{children}</OptionLabel>
      <OptionSlot>
        <ak.MenuItemCheck />
      </OptionSlot>
    </ak.MenuItemRadio>
  );
}

export function MenuSeparator() {
  return <Separator className="my-1" />;
}

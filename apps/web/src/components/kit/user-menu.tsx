import * as ak from "@ariakit/react";
import { ArrowUpRight, LogOut } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import { Avatar, AvatarFallback } from "../ui/avatar.tsx";
import { Button, ButtonSlot } from "../ui/button.tsx";
import { Text } from "../ui/text.tsx";
import { getExternalLinkProps, Menu, MenuItem, MenuSeparator } from "./controls.tsx";
import { iconStroke } from "./tokens.ts";

export interface UserMenuProps {
  login?: string;
  repository?: string;
  preview?: boolean;
  signingOut?: boolean;
  error?: string;
  onSignOut?(): void;
  /** The items of the page, for example the keyboard shortcuts. */
  children?: ReactNode;
}

/** The account: its picture opens a menu with the repository and the sign-out. */
export function UserMenu({
  login,
  repository,
  preview,
  signingOut,
  error,
  onSignOut,
  children,
}: UserMenuProps) {
  // A menu that mounts with an old error starts closed. A new error opens it.
  const [menu, setMenu] = useState({ open: false, error });
  if (error !== menu.error) {
    setMenu({ open: error ? true : menu.open, error });
  }
  const name = preview ? "Preview account" : (login ?? "Account");
  return (
    <ak.MenuProvider
      placement="bottom-end"
      open={menu.open}
      setOpen={(open) => setMenu({ open, error })}
    >
      <ak.MenuButton
        aria-label={`Account menu, ${name}`}
        render={<Button $rounded="full" $p={0.5} />}
      >
        <ButtonSlot $kind="box">
          <Avatar $size={7}>
            <AvatarFallback>{name.slice(0, 1).toUpperCase()}</AvatarFallback>
          </Avatar>
        </ButtonSlot>
      </ak.MenuButton>
      <Menu aria-label="Account">
        <div className="px-2 pt-1.5 pb-2">
          <p className="font-medium">{name}</p>
          <Text $ink={60} render={<p />}>
            {preview ? "Sample data, no sign-in" : "Signed in with GitHub"}
          </Text>
          {error && (
            <Text $text="danger" role="alert" render={<p />}>
              {error}
            </Text>
          )}
        </div>
        <MenuSeparator />
        {children}
        {repository && (
          <MenuItem
            icon={<ArrowUpRight strokeWidth={iconStroke} />}
            render={<a {...getExternalLinkProps(`https://github.com/${repository}`)} />}
          >
            {repository}
          </MenuItem>
        )}
        {!preview && (
          <MenuItem
            icon={<LogOut strokeWidth={iconStroke} />}
            disabled={signingOut}
            hideOnClick={false}
            onClick={onSignOut}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </MenuItem>
        )}
      </Menu>
    </ak.MenuProvider>
  );
}

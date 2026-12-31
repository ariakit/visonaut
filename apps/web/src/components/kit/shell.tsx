import { useLinkProps, useRouterState } from "@tanstack/react-router";
import { cx } from "clava";
import { Aperture } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useAppSession } from "../../app-session.tsx";
import { InsideShellContext } from "../../error-screen.tsx";
import { Heading, HeadingLevel } from "../ui/heading.tsx";
import { Nav, NavLink, NavLinkLabel, NavSlot } from "../ui/nav.tsx";
import {
  Shell,
  ShellCenter,
  ShellEnd,
  ShellHeader,
  ShellMain,
  ShellMainBody,
  ShellStart,
} from "../ui/shell.tsx";
import { SlotFrame, SlotFrameSlot, SlotFrameText } from "../ui/slot-frame.tsx";
import { Text } from "../ui/text.tsx";
import { formatCount } from "./format.ts";
import { CountBadge } from "./run-row.tsx";
import { UserMenu } from "./user-menu.tsx";

export { getExternalLinkProps } from "./controls.tsx";

export interface LogoProps {
  /** Shows only the mark on a phone, where the navigation needs the room. */
  compact?: boolean;
  className?: string;
}

/** The mark and the name of the app. */
export function Logo({ compact, className }: LogoProps) {
  return (
    <SlotFrame $p={2} className={cx("font-semibold", className)}>
      <SlotFrameSlot $size="lg" aria-hidden>
        <Text $text="brand" render={<Aperture strokeWidth={1.75} />} />
      </SlotFrameSlot>
      <SlotFrameText className={cx(compact && "max-sm:hidden")}>Visonaut</SlotFrameText>
    </SlotFrame>
  );
}

/** The logo as the way to the Queue. The Queue link of the nav marks the page. */
export function HomeLink({ className }: { className?: string }) {
  const linkProps = useLinkProps({ to: "/", activeProps: {}, "aria-label": "Visonaut queue" });
  return (
    <a
      {...linkProps}
      aria-current={undefined}
      data-status={undefined}
      className={cx("rounded-lg", className)}
    >
      <Logo compact />
    </a>
  );
}

interface Page {
  to: "/" | "/history" | "/status";
  label: string;
}

const pages: readonly Page[] = [
  { to: "/", label: "Queue" },
  { to: "/history", label: "History" },
  { to: "/status", label: "Status" },
];

/**
 * Says a change of the alert count to a screen reader. The first count of a
 * page says nothing: the badge of the Status link has it. The Status page says
 * its own changes, so the header stays quiet there.
 */
function useAlertAnnouncement(alertCount: number | undefined) {
  const [announcement, setAnnouncement] = useState("");
  const known = useRef<number | undefined>(undefined);
  const onStatusPage = useRouterState({ select: (state) => state.location.pathname === "/status" });
  useEffect(() => {
    if (alertCount == null) return;
    const before = known.current;
    known.current = alertCount;
    if (before == null) return;
    if (before === alertCount) return;
    if (onStatusPage) return;
    setAnnouncement(
      alertCount > before
        ? `Status: ${formatCount(alertCount, "open alert")}. Open the Status page for the details.`
        : `Status: ${alertCount ? formatCount(alertCount, "open alert") : "no open alerts"}.`,
    );
  }, [alertCount, onStatusPage]);
  return announcement;
}

function PageLink({ page }: { page: Page }) {
  const { facts } = useAppSession();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  // The search of History does not change which page is the current one.
  const linkProps = useLinkProps({ to: page.to, activeProps: {} });
  const count = page.to === "/" ? facts.reviewCount : page.to === "/status" ? facts.alertCount : 0;
  return (
    <NavLink {...linkProps} aria-current={pathname === page.to ? "page" : undefined}>
      <NavLinkLabel text={page.label} />
      {!!count && (
        <NavSlot $kind="box">
          <CountBadge
            count={count}
            danger={page.to === "/status"}
            label={
              page.to === "/status"
                ? formatCount(count, "open alert")
                : formatCount(count, "run to review", "runs to review")
            }
          />
        </NavSlot>
      )}
    </NavLink>
  );
}

/** The account menu with the facts of the session. */
export function SessionMenu({ children }: { children?: ReactNode }) {
  const { facts, signingOut, signOutError, signOut } = useAppSession();
  if (!facts.signedIn) return null;
  return (
    <UserMenu
      login={facts.login}
      repository={facts.preview ? undefined : facts.repository}
      preview={facts.preview}
      signingOut={signingOut}
      error={signOutError}
      onSignOut={() => void signOut()}
    >
      {children}
    </UserMenu>
  );
}

function TopBar() {
  return (
    <ShellHeader $blur $p={2}>
      <ShellStart>
        <HomeLink />
      </ShellStart>
      <ShellCenter>
        <Nav aria-label="Pages" $layout="horizontal" $p="none" bar>
          {pages.map((page) => (
            <PageLink key={page.to} page={page} />
          ))}
        </Nav>
      </ShellCenter>
      <ShellEnd>
        <SessionMenu />
      </ShellEnd>
    </ShellHeader>
  );
}

export interface AppShellProps {
  children: ReactNode;
}

/** The frame of each page: the navigation, the account, and the page. */
export function AppShell({ children }: AppShellProps) {
  const { facts } = useAppSession();
  const announcement = useAlertAnnouncement(facts.alertCount);
  return (
    <>
      <Shell>
        <TopBar />
        <InsideShellContext.Provider value={true}>{children}</InsideShellContext.Provider>
      </Shell>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
    </>
  );
}

export interface PageMainProps {
  /** The width of the content column. */
  maxWidth?: string;
  children: ReactNode;
}

/** The main area of a page: one centered column. The page renders its own `h1`. */
export function PageMain({ maxWidth = "70rem", children }: PageMainProps) {
  return (
    <ShellMain
      $size="auto"
      $maxWidth={maxWidth}
      $p="var(--page-gutter)"
      $py="2.5rem"
      className="[--page-gutter:2rem] @max-3xl/shell:[--page-gutter:1rem]"
    >
      <ShellMainBody>
        <HeadingLevel level={1}>
          <div className="grid min-w-0 gap-8">{children}</div>
        </HeadingLevel>
      </ShellMainBody>
    </ShellMain>
  );
}

export interface PageTitleProps {
  children: ReactNode;
  /** One quiet line under the title. */
  description?: ReactNode;
  /** Controls at the end of the title. */
  actions?: ReactNode;
}

/** The visible `h1` of a page. It says the most important fact, not the page name. */
export function PageTitle({ children, description, actions }: PageTitleProps) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="grid min-w-0 gap-1">
        <Heading $level={2} className="font-semibold text-balance">
          {children}
        </Heading>
        {description != null && (
          <Text $ink={70} render={<div />} className="text-pretty">
            {description}
          </Text>
        )}
      </div>
      {actions}
    </header>
  );
}

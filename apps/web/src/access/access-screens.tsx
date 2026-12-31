// The sign-in page and the no access page: one of each for the whole app. The
// layout route shows them in place of a page.

import { useLocation } from "@tanstack/react-router";
import { createAuthClient } from "better-auth/react";
import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useAppSession } from "../app-session.tsx";
import { getExternalLinkProps, KeySlot } from "../components/kit/controls.tsx";
import { Logo } from "../components/kit/shell.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../components/ui/button.tsx";
import { Heading } from "../components/ui/heading.tsx";
import { Layer } from "../components/ui/layer.tsx";
import { ProgressCircular } from "../components/ui/progress.tsx";
import { Text } from "../components/ui/text.tsx";
import { CompareDemo } from "./compare-demo.tsx";

interface AccessPageProps {
  children: ReactNode;
}

/** The frame of both pages. Its content keeps its place in each state. */
function AccessPage({ children }: AccessPageProps) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <main className="grid content-between gap-12 p-6 sm:p-10">
        <Logo className="-ms-2 justify-self-start" />
        <div className="grid w-full max-w-sm gap-6 justify-self-center">{children}</div>
        <span />
      </main>
      <Layer
        $darken={1}
        className="grid place-items-center border-s p-10 border-(--ak-edge) max-lg:hidden"
      >
        <CompareDemo />
      </Layer>
    </div>
  );
}

/** One search parameter of the location, also one that no route declares. */
function searchValue(search: object, name: string): unknown {
  return Object.hasOwn(search, name)
    ? Object.getOwnPropertyDescriptor(search, name)?.value
    : undefined;
}

/** The sentence for the reason that a sign-in at GitHub did not complete. */
function signInFailure(code: unknown) {
  if (typeof code !== "string" || !code) return;
  if (code === "access_denied") {
    return "GitHub did not give access to the account. Sign in again to continue.";
  }
  return "The sign-in did not complete. Sign in again to continue.";
}

/**
 * The URL of the page without the parameters of a failed sign-in. A sign-in
 * returns to it, and a failed sign-in returns to it with its reason.
 */
function returnPath(href: string) {
  // The router gives the path with its search and its hash.
  if (!/[?&]error(_description)?=/.test(href)) return href;
  const url = new URL(href, "http://visonaut.invalid");
  url.searchParams.delete("error");
  url.searchParams.delete("error_description");
  return `${url.pathname}${url.search}${url.hash}`;
}

export interface SignInScreenProps {
  /** The repository of the service as `owner/name`, when the document has it. */
  repository?: string;
}

/** The sign-in page. The button has the focus, so Enter presses it. */
export function SignInScreen({ repository }: SignInScreenProps) {
  const location = useLocation();
  const [signingIn, setSigningIn] = useState(false);
  const [problem, setProblem] = useState(
    () => signInFailure(searchValue(location.search, "error")) ?? "",
  );
  // The time until which the service takes no sign-in, after an answer 429.
  const [blockedUntil, setBlockedUntil] = useState(0);
  const blocked = blockedUntil > 0;
  useEffect(() => {
    if (!blockedUntil) return;
    const timer = setTimeout(
      () => {
        setBlockedUntil(0);
        setProblem("");
      },
      Math.max(0, blockedUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [blockedUntil]);
  const signIn = async () => {
    setSigningIn(true);
    setProblem("");
    const path = returnPath(location.href);
    let retryAfter = 0;
    try {
      const result = await createAuthClient().signIn.social({
        provider: "github",
        callbackURL: path,
        // A sign-in that fails at GitHub returns to this page with its reason.
        errorCallbackURL: path,
        fetchOptions: {
          onError: ({ response }) => {
            if (response.status !== 429) return;
            // The service says in seconds when it takes a sign-in again.
            const seconds = Number(response.headers.get("X-Retry-After"));
            retryAfter = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 60;
          },
        },
      });
      if (result.error) throw new Error("Sign-in could not start. Please try again.");
    } catch {
      if (retryAfter) {
        setBlockedUntil(Date.now() + retryAfter * 1000);
        setProblem(
          `Too many sign-in attempts. Try again in ${retryAfter} second${retryAfter === 1 ? "" : "s"}.`,
        );
      } else {
        setProblem("Sign-in could not start. Please try again.");
      }
      setSigningIn(false);
    }
  };
  const busy = signingIn || blocked;
  return (
    <AccessPage>
      <div className="grid gap-2">
        <Heading $level={2} className="font-semibold">
          Sign in to review
        </Heading>
        <Text $ink={70} render={<p />} className="text-pretty">
          {repository
            ? `You need write access to ${repository}.`
            : "You need write access to the repository."}
        </Text>
      </div>
      {problem && (
        <Text render={<p />} role="alert" $text="danger">
          {problem}
        </Text>
      )}
      <Button
        $layer="brand"
        $p={3}
        autoFocus
        // A busy button keeps its surface and its place in the tab order.
        aria-busy={signingIn || undefined}
        aria-disabled={blocked || undefined}
        onClick={busy ? undefined : () => void signIn()}
        className="w-full"
      >
        <ButtonSlot>
          {signingIn ? <ProgressCircular aria-label="Opening GitHub" /> : <LogIn />}
        </ButtonSlot>
        <ButtonLabel>{signingIn ? "Opening GitHub…" : "Sign in with GitHub"}</ButtonLabel>
        {!busy && <KeySlot keys={["↵"]} />}
      </Button>
    </AccessPage>
  );
}

export interface NoAccessScreenProps {
  /** The login of the refused account, when a page knew it. */
  login?: string;
  /** The sentence of the cause. */
  message?: string;
}

/** The account has no write access. The main action is to use another one. */
export function NoAccessScreen({ login, message }: NoAccessScreenProps) {
  const { signOut, signingOut, signOutError } = useAppSession();
  return (
    <AccessPage>
      <div className="grid gap-2">
        <Heading $level={2} className="font-semibold">
          {login ? `${login} has no write access` : "No write access"}
        </Heading>
        <Text $ink={70} render={<p />} className="text-pretty">
          {message ?? "Write access to this repository is required."} Ask an owner of the repository
          for it, or use another account.
        </Text>
      </div>
      {signOutError && (
        <Text render={<p />} role="alert" $text="danger">
          {signOutError}
        </Text>
      )}
      <div className="grid gap-2">
        <Button
          $layer="brand"
          $p={3}
          autoFocus
          aria-busy={signingOut || undefined}
          onClick={signingOut ? undefined : () => void signOut()}
          className="w-full"
        >
          <ButtonLabel>{signingOut ? "Signing out…" : "Use another account"}</ButtonLabel>
        </Button>
        <Button
          $p={3}
          render={<a {...getExternalLinkProps("https://github.com")} />}
          className="w-full"
        >
          <ButtonLabel>Go to GitHub</ButtonLabel>
        </Button>
      </div>
    </AccessPage>
  );
}

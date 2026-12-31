import { cx } from "clava";
import { CircleAlert, CircleCheck, TriangleAlert } from "lucide-react";
import { Button } from "../../ui/button.tsx";
import { ProgressCircular } from "../../ui/progress.tsx";
import { Text } from "../../ui/text.tsx";
import type { BarMessage } from "./message.ts";

export interface StatusLineProps {
  message: BarMessage | null;
  /** Runs after a recovery button, so the focus goes back to the page. */
  onActionDone?(): void;
  className?: string;
}

/**
 * The one line that says what happened to a decision. It is always in the
 * page, so the live region exists before its first text. The buttons that
 * recover are outside the live region. A text without buttons has two lines
 * at most, so that the bar keeps its height.
 */
export function StatusLine({ message, onActionDone, className }: StatusLineProps) {
  const tone = message?.tone ?? "neutral";
  const recovers = !!message?.actions.length;
  const color = tone === "danger" || tone === "warning" || tone === "success" ? tone : undefined;
  return (
    <div className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <div
        className={cx(
          "flex items-start gap-2",
          // The words keep a width to read. The buttons wrap below them.
          recovers ? "min-w-[min(100%,16em)] flex-1" : "min-w-0",
        )}
      >
        {message && tone !== "neutral" && (
          <Text
            $text={color}
            aria-hidden
            className="flex h-lh flex-none items-center [&>svg]:size-[1.125em]"
          >
            {tone === "saving" && <ProgressCircular aria-hidden className="size-[1em]" />}
            {tone === "success" && <CircleCheck />}
            {tone === "warning" && <CircleAlert />}
            {tone === "danger" && <TriangleAlert />}
          </Text>
        )}
        <p
          role={message?.urgent ? "alert" : "status"}
          aria-live={message?.urgent ? "assertive" : "polite"}
          aria-atomic
          className={cx("min-w-0 text-pretty", !recovers && "line-clamp-2")}
        >
          {message && <span className="font-medium">{message.lead}</span>}
          {message?.detail && <Text $ink={70}>{` ${message.detail}`}</Text>}
        </p>
      </div>
      {recovers && (
        <div className="flex flex-wrap gap-2">
          {message.actions.map(({ label, primary, href, newTab, onClick }) => (
            <Button
              key={label}
              $layer={primary ? "brand" : undefined}
              render={
                href ? (
                  <a href={href} {...(newTab ? { target: "_blank", rel: "noopener" } : {})} />
                ) : undefined
              }
              onClick={() => {
                onClick?.();
                // A link leaves the page or opens a new tab: it keeps its focus.
                if (!href) {
                  onActionDone?.();
                }
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

import { cx } from "clava";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Frame } from "../ui/frame.tsx";
import type { FrameProps } from "../ui/frame.tsx";
import { Heading } from "../ui/heading.tsx";
import { Text } from "../ui/text.tsx";
import { iconStroke, surfaceMix } from "./tokens.ts";

export type NoticeTone = "neutral" | "warning" | "danger" | "success";

const noticeIcons: Record<NoticeTone, LucideIcon> = {
  neutral: Info,
  warning: CircleAlert,
  danger: TriangleAlert,
  success: CircleCheck,
};

export interface NoticeProps extends Omit<FrameProps, "title"> {
  tone?: NoticeTone;
  icon?: LucideIcon;
  /** What happened. */
  title: ReactNode;
  /** Why, and what to do next. */
  children?: ReactNode;
  /** The reference of a failed request, for a support report. */
  reference?: string;
  /** One button. */
  action?: ReactNode;
}

/**
 * A message that stays on the page: what happened, why, and one action. An
 * error takes `role="alert"`, and a state takes `role="status"`.
 */
export function Notice({
  tone = "neutral",
  icon,
  title,
  children,
  reference,
  action,
  className,
  ...props
}: NoticeProps) {
  const Icon = icon ?? noticeIcons[tone];
  const color = tone === "neutral" ? undefined : tone;
  return (
    <Frame
      role={tone === "danger" ? "alert" : "status"}
      $layer={color ?? true}
      $mix={color ? surfaceMix : undefined}
      $lightnessOffset={!color}
      $rounded="xl"
      $p={3}
      className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2", className)}
      {...props}
    >
      <Text $text={color} className="flex h-lh flex-none items-center self-start" aria-hidden>
        <Icon strokeWidth={2} className="size-[1.125em]" />
      </Text>
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p className="font-medium text-pretty">{title}</p>
        {children != null && (
          <Text $ink={70} render={<div />} className="text-pretty">
            {children}
          </Text>
        )}
        {reference && (
          <Text $ink={60} $font="mono" $size="xs" render={<p />} className="wrap-anywhere">
            Reference: {reference}
          </Text>
        )}
      </div>
      {/* The words of a button change while it works. Without its own value of
          `aria-live`, each change would speak the complete notice again. */}
      {action && (
        <div aria-live="off" className="flex flex-none gap-2">
          {action}
        </div>
      )}
    </Frame>
  );
}

export interface EmptyStateProps {
  icon: LucideIcon;
  tone?: "brand" | "success" | "neutral";
  title: ReactNode;
  children?: ReactNode;
  /** The next step. */
  action?: ReactNode;
  className?: string;
}

/** A page or a list with nothing in it: what will be here, and the next step. */
export function EmptyState({
  icon: Icon,
  tone = "neutral",
  title,
  children,
  action,
  className,
}: EmptyStateProps) {
  const color = tone === "neutral" ? undefined : tone;
  return (
    <div
      className={cx(
        "mx-auto grid max-w-sm justify-items-center gap-5 py-16 text-center",
        className,
      )}
    >
      <Frame
        aria-hidden
        $layer={color ?? true}
        $mix={color ? surfaceMix : undefined}
        $lightnessOffset={!color}
        $rounded="2xl"
        $p={3}
      >
        <Text $text={color} className="flex">
          <Icon strokeWidth={iconStroke} className="size-6" />
        </Text>
      </Frame>
      <div className="grid gap-1.5">
        <Heading $level={4} className="text-balance">
          {title}
        </Heading>
        {children != null && (
          <Text $ink={70} render={<p />} className="text-pretty">
            {children}
          </Text>
        )}
      </div>
      {action}
    </div>
  );
}

import { CircleAlert, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { formatCount, formatDateTime } from "../kit/format.ts";
import { PageTitle } from "../kit/shell.tsx";
import { Skeleton, SkeletonBox, SkeletonLine } from "../ui/skeleton.tsx";
import { Text } from "../ui/text.tsx";
import { formatCheckAge } from "./format.ts";
import type { StatusAlert } from "./status-data.ts";

interface CheckAgeProps {
  /** The time of the read, on the clock of this machine. */
  readAt: number;
}

// The age of the last read. It counts seconds, so it renders each second.
// Give it the read time as its key: a new read then starts at the present.
function CheckAge({ readAt }: CheckAgeProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={new Date(readAt).toISOString()} title={formatDateTime(readAt)}>
      Checked {formatCheckAge(readAt, now)}
    </time>
  );
}

export interface HealthProps {
  alerts: readonly StatusAlert[];
  /** True when the service has more alerts than it returned. */
  hasMore: boolean;
  /** The time of the read, on the clock of this machine. */
  readAt: number;
}

/** The verdict of the page: is something wrong, and how recent is the answer. */
export function Health({ alerts, hasMore, readAt }: HealthProps) {
  const healthy = alerts.length === 0;
  const count = formatCount(alerts.length);
  const words = alerts.length === 1 ? "alert is open" : "alerts are open";
  return (
    <PageTitle
      description={
        <span className="tabular-nums">
          <CheckAge key={readAt} readAt={readAt} />, and again each minute
        </span>
      }
    >
      <span className="flex items-center gap-3">
        <Text $text={healthy ? "success" : "warning"} aria-hidden className="flex">
          {healthy ? (
            <CircleCheck className="size-[1em]" />
          ) : (
            <CircleAlert className="size-[1em]" />
          )}
        </Text>
        {healthy ? "All systems normal" : `${hasMore ? "At least " : ""}${count} ${words}`}
      </span>
    </PageTitle>
  );
}

/** The shape of the page before the status loads. */
export function StatusSkeleton() {
  return (
    <Skeleton aria-hidden className="grid gap-8">
      <div className="grid gap-2">
        <SkeletonLine className="w-72 text-2xl" />
        <SkeletonLine className="w-48" />
      </div>
      <SkeletonBox className="h-44 rounded-2xl" />
    </Skeleton>
  );
}

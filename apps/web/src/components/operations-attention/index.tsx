import { CloudOff } from "lucide-react";
import { useRef, useState } from "react";
import { ClientError, fetchOrFail, readFailure, readSuccess } from "../../client-error.ts";
import { LiveRegion, useAnnouncement, useKeepFocus, useReadLoop } from "../../page-reads.tsx";
import { formatCount } from "../kit/format.ts";
import { Notice } from "../kit/notice.tsx";
import { PageMain, PageTitle } from "../kit/shell.tsx";
import { Button } from "../ui/button.tsx";
import { Heading, HeadingLevel } from "../ui/heading.tsx";
import { AlertList } from "./alert-list.tsx";
import { Capacity } from "./capacity.tsx";
import { Health, StatusSkeleton } from "./health.tsx";
import { getStatusAlerts, readStatus } from "./status-data.ts";
import type { OperationsStatus, StatusAlert } from "./status-data.ts";

// The time between two reads in a visible tab.
const refreshInterval = 60_000;

/** The status of one read, with the time of the read on this machine. */
interface StatusRead {
  status: OperationsStatus;
  alerts: StatusAlert[];
  readAt: number;
}

/** Why the last read failed. */
interface ReadFailure {
  /** The sentence of the cause. */
  cause: string;
  /** The reference of the failed request. */
  reference?: string;
}

function readFailureOf(error: unknown): ReadFailure {
  if (error instanceof ClientError) {
    return { cause: error.message, reference: error.reference };
  }
  return { cause: "The status is temporarily unavailable." };
}

/** `all systems normal`, or `at least 50 alerts`. */
function summary({ status, alerts }: StatusRead) {
  if (alerts.length === 0) return "all systems normal";
  return `${status.hasMore ? "at least " : ""}${formatCount(alerts.length, "alert")}`;
}

/**
 * The sentence for a screen reader after a read: the state of the first
 * read, and then each alert that opens or closes. An alert that stays says
 * nothing, unless its title changes with a number (`2 review decisions failed`).
 */
function getAnnouncement(before: StatusRead | undefined, read: StatusRead, recovered: boolean) {
  if (!before) {
    return `Status: ${summary(read)}.`;
  }
  const known = new Map(before.alerts.map((alert) => [alert.id, alert]));
  // A cut list holds the alerts seen last. An old alert enters it when a newer
  // one closes, and it is not new: the service did not see it after the last
  // read. An alert that opened again keeps its first time, so the last time
  // decides. Both times are from the clock of the service.
  const added = read.alerts.filter((alert) => {
    if (known.has(alert.id)) return false;
    if (!before.status.hasMore) return true;
    // The alerts of the other parts of the answer are not in the cut list.
    if (alert.record == null) return true;
    return alert.seenAt == null || alert.seenAt >= before.status.checkedAt;
  });
  const first = added[0];
  if (first) {
    return `Status: ${formatCount(added.length, "new alert")}. ${first.title}. Now ${summary(read)}.`;
  }
  const changed = read.alerts.find((alert) => {
    const earlier = known.get(alert.id);
    return earlier != null && earlier.title !== alert.title;
  });
  if (changed) {
    // An alert can also close in the same read, so the sentence has the state.
    return `Status: ${changed.title}. Now ${summary(read)}.`;
  }
  // The band of a failed refresh went away, so the page says its state again.
  if (recovered || read.alerts.length < before.alerts.length) {
    return `Status: ${summary(read)}.`;
  }
}

/** `4 min ago`: the age of a status that a failed refresh kept. */
function statusAge(readAt: number) {
  const minutes = Math.floor((Date.now() - readAt) / 60_000);
  if (minutes < 1) return "less than 1 min ago";
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  return `${Math.floor(minutes / 60)} h ago`;
}

export interface StatusPageProps {
  onAccessDenied: (status: 401 | 403) => void;
  /**
   * Called when a read of the status passed the access check. The answer says
   * if this is the preview deployment, and it has the login of the viewer and
   * the alerts.
   */
  onAccess?: (status: OperationsStatus) => void;
}

/**
 * The Status page: the open service alerts with what each one means, and the
 * capacity numbers. It reads the status when it opens and each minute after
 * that. A hidden tab sends no request, and the page reads again when the tab
 * becomes visible.
 */
export function StatusPage({ onAccessDenied, onAccess }: StatusPageProps) {
  const [read, setRead] = useState<StatusRead>();
  const [failure, setFailure] = useState<ReadFailure>();
  const [reading, setReading] = useState(false);
  const [reload, setReload] = useState(0);
  const [announcement, announce] = useAnnouncement();
  const lastRead = useRef<StatusRead>(undefined);
  const refreshFailed = useRef(false);
  const { content, noteFocus } = useKeepFocus(read, failure);
  useReadLoop({
    restart: reload,
    nextDelay: () => refreshInterval,
    read: async (signal) => {
      setReading(true);
      try {
        const response = await fetchOrFail("/api/operations", {
          credentials: "same-origin",
          cache: "no-store",
          signal,
        });
        if (signal.aborted) return;
        if (!response.ok) {
          const failed = await readFailure(response);
          if (failed.status === 401 || failed.status === 403) {
            onAccessDenied(failed.status);
            return;
          }
          throw new ClientError(failed.sentence, failed);
        }
        const status = readStatus(await readSuccess(response));
        if (signal.aborted) return;
        onAccess?.(status);
        const next = { status, alerts: getStatusAlerts(status), readAt: Date.now() };
        const text = getAnnouncement(lastRead.current, next, refreshFailed.current);
        if (text) {
          announce(text);
        }
        lastRead.current = next;
        refreshFailed.current = false;
        noteFocus();
        setRead(next);
        setFailure(undefined);
      } catch (error) {
        if (signal.aborted) return;
        refreshFailed.current = true;
        setFailure(readFailureOf(error));
      } finally {
        if (!signal.aborted) {
          setReading(false);
        }
      }
    },
  });
  const tryAgain = () => setReload((value) => value + 1);
  const retryButton = (
    <Button disabled={reading} accessibleWhenDisabled onClick={tryAgain}>
      {reading ? "Trying again…" : "Try again"}
    </Button>
  );
  return (
    <PageMain maxWidth="48rem">
      {/* The live region and the content stay the same elements for each
          state, so the first sentence is said and the focus has a place. */}
      <LiveRegion announcement={announcement} />
      <div ref={content} tabIndex={-1} className="grid min-w-0 gap-8 outline-none">
        {!read && !failure && (
          <section aria-busy="true" aria-label="Loading status" className="grid gap-8">
            <Heading className="sr-only">Status</Heading>
            <StatusSkeleton />
          </section>
        )}
        {!read && failure && (
          <>
            <PageTitle>Status</PageTitle>
            <Notice
              tone="danger"
              icon={CloudOff}
              title="The status did not load"
              reference={failure.reference}
              action={retryButton}
            >
              {failure.cause}
            </Notice>
          </>
        )}
        {read && (
          <>
            {failure && (
              <Notice
                tone="warning"
                icon={CloudOff}
                title={
                  <>
                    This is the status of{" "}
                    {/* The age grows with each failed read, and a screen reader
                        says the notice only when it shows. */}
                    <span aria-live="off">{statusAge(read.readAt)}</span>
                  </>
                }
                reference={failure.reference}
                action={retryButton}
              >
                {failure.cause}
              </Notice>
            )}
            <Health alerts={read.alerts} hasMore={read.status.hasMore} readAt={read.readAt} />
            <HeadingLevel>
              {read.alerts.length > 0 && <AlertList alerts={read.alerts} />}
              <Capacity status={read.status} />
            </HeadingLevel>
          </>
        )}
      </div>
    </PageMain>
  );
}

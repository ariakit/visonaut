import { ArrowUpRight, CircleAlert } from "lucide-react";
import { getExternalLinkProps } from "../kit/controls.tsx";
import { formatDateTime } from "../kit/format.ts";
import { RunAge } from "../kit/run-row.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../ui/button.tsx";
import { Frame } from "../ui/frame.tsx";
import { Heading } from "../ui/heading.tsx";
import { Text } from "../ui/text.tsx";
import { getGuideUrl } from "./alert-texts.ts";
import { formatSubject } from "./format.ts";
import type { StatusAlert } from "./status-data.ts";

export interface AlertListProps {
  alerts: readonly StatusAlert[];
}

interface AlertProps {
  alert: StatusAlert;
}

function AlertContext({ alert: { subject, seenAt } }: AlertProps) {
  if (seenAt == null) return subject == null ? null : formatSubject(subject);
  return (
    <>
      Last seen <RunAge value={seenAt} />
    </>
  );
}

/** What to do, and the facts that find the alert in the database. */
function AlertBody({ alert }: AlertProps) {
  return (
    <div className="grid justify-items-start gap-3">
      <p className="max-w-prose text-pretty">{alert.action}</p>
      <Text $ink={60} $size="xs" render={<p />} className="wrap-anywhere">
        {alert.firstSeenAt != null && `First seen ${formatDateTime(alert.firstSeenAt)}`}
        {alert.firstSeenAt != null && alert.record && " · "}
        {alert.record && <Text $font="mono">{alert.record}</Text>}
      </Text>
      {alert.guide && (
        <Button $lightnessPush render={<a {...getExternalLinkProps(getGuideUrl(alert.guide))} />}>
          <ButtonLabel>Open the guide</ButtonLabel>
          <ButtonSlot>
            <ArrowUpRight />
          </ButtonSlot>
        </Button>
      )}
    </div>
  );
}

/** The open alerts, each with what to do. The list is read-only. */
export function AlertList({ alerts }: AlertListProps) {
  return (
    <Frame
      $layer
      $border
      $rounded="2xl"
      render={<ul aria-label="Alerts" />}
      className="grid [&>*+*]:border-t [&>*+*]:border-(--ak-edge)"
    >
      {alerts.map((alert) => (
        <li key={alert.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 p-4">
          <Text $text="warning" aria-hidden className="flex h-lh items-center">
            <CircleAlert className="size-[1.125em]" />
          </Text>
          <div className="grid gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <Heading $level={5}>{alert.title}</Heading>
              <Text $ink={60} title={alert.subject}>
                <AlertContext alert={alert} />
              </Text>
            </div>
            <AlertBody alert={alert} />
          </div>
        </li>
      ))}
    </Frame>
  );
}

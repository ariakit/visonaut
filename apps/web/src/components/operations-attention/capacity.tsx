import { formatCount, formatDateTime, formatRelativeTime } from "../kit/format.ts";
import { Frame } from "../ui/frame.tsx";
import { Heading } from "../ui/heading.tsx";
import { Layer } from "../ui/layer.tsx";
import { Progress } from "../ui/progress.tsx";
import { Text } from "../ui/text.tsx";
import { formatLimit, formatMebibytes } from "./format.ts";
import { captureWarningRatio, staleSampleAge, type OperationsStatus } from "./status-data.ts";

type CapacityStatus = Pick<OperationsStatus, "capacity" | "captures" | "checkedAt">;

export interface CapacityProps {
  status: CapacityStatus;
}

interface Meter {
  id: string;
  /** What the limit is for, in the words of the person. */
  label: string;
  value: string;
  limit: string;
  /** 0 to 1. */
  ratio: number;
  /** The place of the warning on the track, 0 to 1. */
  marker?: number;
  note?: string;
  warns: boolean;
}

function getMeters({ capacity, captures }: CapacityStatus) {
  const meters: Meter[] = [];
  if (capacity) {
    meters.push(
      {
        id: "database",
        label: "Database size",
        value: formatMebibytes(capacity.databaseBytes),
        limit: `of ${formatLimit(capacity.databaseAdmissionBytes)} MiB`,
        ratio: capacity.databaseBytes / capacity.databaseAdmissionBytes,
        marker: capacity.databaseWarningBytes / capacity.databaseAdmissionBytes,
        note: `Warns at ${formatLimit(capacity.databaseWarningBytes)} MiB`,
        warns: capacity.databaseBytes >= capacity.databaseWarningBytes,
      },
      {
        id: "captures",
        label: "Captures in progress",
        value: formatCount(capacity.activeRuns),
        limit: `of ${formatCount(capacity.maximumActiveRuns)} at once`,
        ratio: capacity.activeRuns / capacity.maximumActiveRuns,
        warns: false,
      },
    );
  }
  if (captures) {
    const warning = captures.limit * captureWarningRatio;
    meters.push({
      id: "screenshots",
      label: "Largest run",
      value: formatCount(captures.count),
      limit: `of ${formatCount(captures.limit, "screenshot")}`,
      ratio: captures.count / captures.limit,
      marker: captureWarningRatio,
      note: `Warns at ${formatCount(Math.ceil(warning))}`,
      warns: captures.count >= warning,
    });
  }
  return meters;
}

function MeterBar({ meter }: { meter: Meter }) {
  return (
    <div className="relative">
      <Progress
        aria-label={meter.label}
        // The marker of the warning has its value in a tooltip for a mouse only.
        aria-valuetext={[`${meter.value} ${meter.limit}`, meter.note].filter(Boolean).join(". ")}
        value={Math.min(1, meter.ratio)}
        fill={{ $layer: meter.warns ? "warning" : "brand" }}
      />
      {meter.marker != null && (
        <Layer
          $invert
          aria-hidden
          title={meter.note}
          className="absolute -inset-y-0.5 w-0.5 rounded-full"
          style={{ insetInlineStart: `${meter.marker * 100}%` }}
        />
      )}
    </div>
  );
}

/** How full the service is: three limits, each with the place where it warns. */
export function Capacity({ status }: CapacityProps) {
  const meters = getMeters(status);
  const { capacity, checkedAt } = status;
  if (!meters.length) return null;
  const stale = capacity ? checkedAt - capacity.observedAt > staleSampleAge : false;
  return (
    <section className="grid min-w-0 gap-3" aria-labelledby="capacity">
      <div className="flex items-baseline justify-between gap-4">
        <Heading id="capacity" $level={5}>
          Capacity
        </Heading>
        {capacity && (
          <Text $text={stale ? "warning" : undefined} $ink={60}>
            Measured{" "}
            <time
              dateTime={new Date(capacity.observedAt).toISOString()}
              title={formatDateTime(capacity.observedAt)}
            >
              {formatRelativeTime(capacity.observedAt)}
            </time>
          </Text>
        )}
      </div>
      <Frame
        $layer
        $border
        $rounded="2xl"
        className="grid [&>*+*]:border-t [&>*+*]:border-(--ak-edge)"
      >
        {meters.map((meter) => (
          <div
            key={meter.id}
            className="grid items-center gap-x-6 gap-y-2 p-4 sm:grid-cols-[minmax(0,1fr)_16rem]"
          >
            <div className="flex items-baseline justify-between gap-4">
              <p className="font-medium">{meter.label}</p>
              <p className="tabular-nums">
                {meter.value} <Text $ink={60}>{meter.limit}</Text>
              </p>
            </div>
            <MeterBar meter={meter} />
          </div>
        ))}
      </Frame>
    </section>
  );
}

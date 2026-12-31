import { ChevronDown, ChevronRight } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { DashboardRun } from "../api/dashboard.ts";
import { formatCount } from "../components/kit/format.ts";
import { RunTable, RunTableRow } from "../components/kit/run-row.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../components/ui/button.tsx";
import type { LedgerDay, LedgerRow } from "./history-model.ts";

interface FoldProps {
  row: LedgerRow;
  expanded: boolean;
  onToggle(key: string): void;
}

/** The button that shows the earlier runs of a pull request. */
function Fold({ row, expanded, onToggle }: FoldProps) {
  const count = row.earlier.length;
  const number = row.run.pullRequestNumber;
  return (
    <Button
      $size="xs"
      $p={1}
      $ink={70}
      aria-expanded={expanded}
      aria-label={`${formatCount(count, "earlier run")}${number == null ? "" : ` of #${number}`}`}
      onClick={() => onToggle(row.key)}
    >
      <ButtonLabel className="tabular-nums">{`${formatCount(count)} earlier`}</ButtonLabel>
      <ButtonSlot>{expanded ? <ChevronDown /> : <ChevronRight />}</ButtonSlot>
    </Button>
  );
}

export interface LedgerProps {
  /** The rows by day. */
  days: readonly LedgerDay[];
  /** Opens every fold, for a filter that shows replaced runs. */
  autoExpand: boolean;
}

/** The runs by day. The runs of one pull request are one row. */
export function Ledger({ days, autoExpand }: LedgerProps) {
  // The folds that a person turned around, from what the filter opens.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());
  const onToggle = useCallback((key: string) => {
    setToggled((current) => {
      const next = new Set(current);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  }, []);
  const rows = useMemo(() => {
    const entries = days.flatMap((day) => day.rows.map((row) => [row.run.id, row] as const));
    return new Map(entries);
  }, [days]);
  const isExpanded = (row: LedgerRow) =>
    row.earlier.length > 0 && toggled.has(row.key) !== autoExpand;
  const getRow = (run: DashboardRun) => rows.get(run.id);
  return (
    <RunTable
      aria-label="Runs by day"
      groups={days.map((day) => ({
        key: day.id,
        label: day.label,
        runs: day.rows.map((row) => row.run),
      }))}
      renderDetail={(run) => {
        const row = getRow(run);
        if (!row?.earlier.length) return null;
        return <Fold row={row} expanded={isExpanded(row)} onToggle={onToggle} />;
      }}
      renderAfter={(run) => {
        const row = getRow(run);
        if (!row || !isExpanded(row)) return null;
        return row.earlier.map((entry) => <RunTableRow key={entry.id} run={entry} earlier />);
      }}
    />
  );
}

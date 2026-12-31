import { Camera, SearchX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DashboardRun } from "../api/dashboard.ts";
import { formatCount } from "../components/kit/format.ts";
import { EmptyState } from "../components/kit/notice.tsx";
import { RunTableSkeleton } from "../components/kit/run-row.tsx";
import { PageTitle } from "../components/kit/shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { HeadingLevel } from "../components/ui/heading.tsx";
import type { DashboardShape } from "./dashboard-page.tsx";
import { Ledger } from "./history-ledger.tsx";
import {
  buildLedger,
  getResultOptions,
  hasResult,
  historyLimit,
  searchRuns,
} from "./history-model.ts";
import type { HistorySearch } from "./history-search.ts";
import { HistoryToolbar } from "./history-toolbar.tsx";

// The toolbar belongs to the list, so they are close.
const listStack = "grid min-w-0 gap-4";

// The toolbar of a page with no runs: each control is off.
const idleToolbar = <HistoryToolbar query="" result="all" sort="newest" />;
const title = <PageTitle>History</PageTitle>;

/** The name and the shape of History while it has no run list. */
export const historyShape: DashboardShape = {
  heading: "History",
  header: (
    <>
      {title}
      {idleToolbar}
    </>
  ),
  shape: <RunTableSkeleton rows={8} />,
};

export interface HistoryProps {
  /** The latest runs, at most 100. */
  runs: DashboardRun[];
  /** The search text, the result filter, and the order, from the URL. */
  search: HistorySearch;
  /** Puts a change of the toolbar into the URL. */
  onSearchChange(search: HistorySearch): void;
}

/** History: the search and the filter, then the runs. */
export function History({ runs, search, onSearchChange }: HistoryProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const query = search.q ?? "";
  const result = search.state ?? "all";
  const sort = search.sort ?? "newest";
  // The field keeps its own text. A value that comes back from the URL after
  // the key event would move the caret to the end of the field.
  const [text, setText] = useState(query);
  // The texts that this field sent to the URL and that the URL did not show yet.
  const sentTexts = useRef<string[]>([]);
  useEffect(() => {
    const index = sentTexts.current.indexOf(query);
    if (index >= 0) {
      sentTexts.current = sentTexts.current.slice(index + 1);
      return;
    }
    // Another navigation changed the search text, for example a link.
    sentTexts.current = [];
    setText(query);
  }, [query]);
  const found = useMemo(() => searchRuns(runs, text), [runs, text]);
  // Each option has the size of the list after a click on it, with the search.
  const options = useMemo(() => getResultOptions(found, result), [found, result]);
  const matches = useMemo(
    () => (result === "all" ? found : found.filter((run) => hasResult(run, result))),
    [found, result],
  );
  const days = useMemo(() => buildLedger(matches, sort), [matches, sort]);
  if (!runs.length) {
    return (
      <>
        {title}
        <HeadingLevel>
          <EmptyState icon={Camera} title="No runs yet">
            Each capture of the CI shows here, with its result.
          </EmptyState>
        </HeadingLevel>
      </>
    );
  }
  const setQuery = (value: string) => {
    setText(value);
    sentTexts.current.push(value);
    onSearchChange({ ...search, q: value || undefined });
  };
  const reset = () => {
    setText("");
    sentTexts.current.push("");
    onSearchChange({ sort: search.sort });
    searchRef.current?.focus();
  };
  const typed = text.trim();
  const filtered = typed !== "" || result !== "all";
  const latest =
    runs.length >= historyLimit
      ? `the latest ${formatCount(historyLimit)} runs`
      : formatCount(runs.length, "run");
  return (
    <>
      <PageTitle
        description={
          filtered ? `${formatCount(matches.length)} of ${latest}` : latest.replace(/^t/, "T")
        }
      >
        History
      </PageTitle>
      <div className={listStack}>
        <HistoryToolbar
          searchRef={searchRef}
          query={text}
          onQueryChange={setQuery}
          result={result}
          resultOptions={options}
          onResultChange={(next) =>
            onSearchChange({ ...search, state: next === "all" ? undefined : next })
          }
          sort={sort}
          onSortChange={(next) =>
            onSearchChange({ ...search, sort: next === "oldest" ? "oldest" : undefined })
          }
        />
        {matches.length > 0 ? (
          // A filter for replaced runs shows the runs that the folds hold.
          <Ledger days={days} autoExpand={result === "superseded"} />
        ) : (
          <HeadingLevel>
            <EmptyState
              icon={SearchX}
              title={typed ? `No run matches “${typed}”` : "No run has this result"}
              action={
                <Button $lightnessPush onClick={reset}>
                  {typed ? "Clear the search" : "Show all results"}
                </Button>
              }
            />
          </HeadingLevel>
        )}
      </div>
    </>
  );
}

import { closedRunRetentionMs, releaseReviewRows, Service } from "@visonaut/service";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll, describe, expect, it, vi } from "vitest";
import { applyTestMigrations } from "../../../../tooling/test-migrations.ts";
import type { PrivateContext } from "../api/context.ts";
import { reviewCapturePage, reviewModel } from "../api/review.ts";
import { measureD1 } from "../api/test-d1-costs.ts";
import { parseCapturePage, parseReviewModel } from "../review/client.ts";
import { getRunProgress } from "../review/run-words.ts";
import { operationsBudgetDefaults } from "../runtime-defaults.ts";
import { recordEvent } from "./common.ts";
import { runOperations } from "./index.ts";
import { releaseClosedReviewRows } from "./review-row-retention.ts";
import { context, inventoryRun, TestDatabase } from "./test-fixtures.ts";

type Fixture = ReturnType<typeof context>;

const day = 86_400_000;

function productionFixture(database: TestDatabase) {
  const fixture = context(database);
  fixture.context.budget = { ...operationsBudgetDefaults };
  return fixture;
}

async function runUntilIdle(fixture: Fixture) {
  for (let pass = 0; pass < 30; pass++) {
    const { reports, hasMore } = await runOperations(fixture.context);
    const all = Object.values(reports);
    expect(all.flatMap((report) => report.attention)).toEqual([]);
    if (!hasMore && all.every((report) => !report.completed.length)) return;
  }
  throw new Error("The operations pass did not become idle.");
}

/** The rows, the decisions, and the state of a run. */
async function stored(fixture: Fixture, runId: string) {
  return fixture.context.database
    .prepare(
      `SELECT run.review_rows_state AS state,
        (SELECT COUNT(*) FROM visonaut_comparison_rows row
          JOIN visonaut_comparisons comparison ON comparison.id=row.comparison_id
          WHERE comparison.run_id=run.id) AS rows,
        (SELECT COUNT(*) FROM visonaut_decisions decision
          JOIN visonaut_comparison_rows row ON row.id=decision.row_id
          JOIN visonaut_comparisons comparison ON comparison.id=row.comparison_id
          WHERE comparison.run_id=run.id) AS decisions
      FROM visonaut_runs run WHERE run.id=?`,
    )
    .bind(runId)
    .first();
}

function reviewContext(fixture: Fixture) {
  // A read of the model uses no authentication and no request transport.
  const api = {} as PrivateContext;
  Object.assign(api, {
    database: fixture.context.database,
    service: new Service(fixture.context.database),
    images: fixture.images,
    configuration: {
      projectId: "project",
      github: { repository: "owner/repo", repositoryId: "123" },
    },
    identity: { githubUserId: "viewer", login: "viewer" },
  });
  return api;
}

/**
 * A pull request run "closed" that changes "a", "b", and "c", adds "new",
 * removes "old", and keeps "same". The reviewer approves "a" and rejects "b".
 */
async function closedPullRequest(fixture: Fixture, added: Record<string, string> = {}) {
  const { service } = await inventoryRun(fixture.context, {
    id: "base",
    kind: "main",
    items: { a: "a", b: "b", c: "c", old: "old", same: "same" },
  });
  await runUntilIdle(fixture);
  fixture.state.time += day;
  await inventoryRun(fixture.context, {
    id: "closed",
    kind: "pull_request",
    lineageKey: "pr:7",
    items: { a: "a2", b: "b2", c: "c2", new: "new", same: "same", ...added },
    approve: false,
  });
  for (const [itemKey, verdict] of [
    ["a", "approved"],
    ["b", "rejected"],
  ] as const) {
    const rows = await service.comparisonRows("comparison-closed");
    const row = rows.find((entry) => entry.item_key === itemKey);
    if (!row) throw new Error(`Expected a row of ${itemKey}.`);
    await service.review({
      commandId: `${verdict}-${itemKey}`,
      actorId: "maintainer",
      sessionId: "session",
      comparisonId: "comparison-closed",
      verdict,
      targets: [{ id: row.id, expectedRevision: row.decision_revision }],
      selection: { itemKey: row.item_key, variantKey: row.variant_key },
      now: fixture.state.time,
    });
  }
  fixture.state.time += day;
  await service.retireRun({
    runId: "closed",
    now: fixture.state.time,
    reason: "pull-request-closed",
  });
  return service;
}

describe("the release of the review rows", () => {
  it("deletes the rows in parts and shows the same changes from the first part on", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    const kept = { state: null, rows: 5, decisions: 4 };
    expect(await stored(fixture, "closed")).toEqual(kept);
    // One moment before the window ends, nothing changes.
    fixture.state.time += closedRunRetentionMs - 1;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "closed")).toEqual(kept);
    fixture.state.time += day;
    fixture.context.budget.objectsPerStep = 2;
    const release = releaseClosedReviewRows(fixture.context);
    // The summary and the pins of the run come first.
    expect(await release).toMatchObject({ completed: [], hasMore: false });
    await runOperations(fixture.context, { kind: "maintenance", family: "history" });
    fixture.state.time += day;
    const parts: unknown[] = [];
    const models: ReturnType<typeof parseReviewModel>[] = [];
    const api = reviewContext(fixture);
    await runOperations(fixture.context, { kind: "maintenance", family: "retention" });
    for (;;) {
      parts.push(await stored(fixture, "closed"));
      models.push(parseReviewModel(await reviewModel(api, "closed")));
      const report = await releaseClosedReviewRows(fixture.context);
      expect(report.attention).toEqual([]);
      if (!report.hasMore) break;
    }
    expect(parts).toEqual([
      { state: "deleting", rows: 3, decisions: expect.any(Number) },
      { state: "deleting", rows: 1, decisions: expect.any(Number) },
    ]);
    expect(await stored(fixture, "closed")).toEqual({ state: "deleted", rows: 0, decisions: 0 });
    models.push(parseReviewModel(await reviewModel(api, "closed")));
    for (const model of models) {
      expect(model).toEqual(models[0]);
    }
    expect(
      database.connection.prepare("SELECT COUNT(*) AS count FROM visonaut_reservations").get(),
    ).toEqual({ count: 5 });
    expect(database.connection.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("shows the counts and each change of a released run, with no decision", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    const api = reviewContext(fixture);
    const open = parseReviewModel(await reviewModel(api, "closed"));
    fixture.state.time += closedRunRetentionMs + day;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "closed")).toEqual({ state: "deleted", rows: 0, decisions: 0 });
    const model = parseReviewModel(await reviewModel(api, "closed"));
    expect(model).toMatchObject({
      archived: true,
      decisionsDeleted: true,
      evidenceState: "summary",
      // The pending count includes the rejected change.
      counts: { pending: 2, rejected: 1, approved: 3 },
      unchanged: { count: 1, pages: 1 },
    });
    expect(model.counts).toEqual(open.counts);
    const changes = (source: typeof model) =>
      source.items.map((item) => [
        item.key,
        item.variants.map(({ key, kind, label, changedPixels }) => ({
          key,
          kind,
          label,
          changedPixels,
        })),
      ]);
    expect(changes(model)).toEqual(changes(open));
    for (const variant of model.items.flatMap((item) => item.variants)) {
      expect(variant).toMatchObject({ verdict: null, source: null, decisionDeleted: true });
    }
    // The header takes its numbers from the stored counts.
    expect(getRunProgress(model)).toMatchObject({
      phase: "closed",
      label: "1 not reviewed",
      shares: { approved: 3, rejected: 1, open: 1 },
      screenshots: 5,
    });
    const page = parseCapturePage(await reviewCapturePage(api, "closed", { page: 0 }));
    expect(page.items.map((item) => [item.key, item.variants[0]?.kind])).toEqual([
      ["same", "unchanged"],
    ]);
  });

  it("copies no approval of a run while its rows are deleted", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    fixture.state.time += closedRunRetentionMs + day;
    using _step = vi
      .spyOn(await import("./review-row-retention.ts"), "releaseClosedReviewRows")
      .mockResolvedValue({ completed: [], deferred: [], attention: [], hasMore: false });
    await runUntilIdle(fixture);
    const now = fixture.state.time;
    expect(
      await releaseReviewRows(fixture.context.database, { runId: "closed", now, limit: 1 }),
    ).toEqual({ deleted: 1, complete: false });
    // The pull request opens again with the same images. A copy would name a
    // decision that the next part deletes.
    await inventoryRun(fixture.context, {
      id: "again",
      kind: "pull_request",
      lineageKey: "pr:7",
      items: { a: "a2", b: "b2", c: "c2", new: "new", same: "same" },
      relatedRunIds: ["closed"],
      approve: false,
    });
    const copies = database.connection
      .prepare(
        "SELECT COUNT(*) AS count FROM visonaut_decisions WHERE source_decision_id IS NOT NULL",
      )
      .get();
    expect(copies).toEqual({ count: 0 });
    expect(
      await releaseReviewRows(fixture.context.database, { runId: "closed", now, limit: 100 }),
    ).toEqual({ deleted: 4, complete: true });
  });

  it("shows each change when the release starts during a read of the page", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    fixture.state.time += closedRunRetentionMs + day;
    using _step = vi
      .spyOn(await import("./review-row-retention.ts"), "releaseClosedReviewRows")
      .mockResolvedValue({ completed: [], deferred: [], attention: [], hasMore: false });
    await runUntilIdle(fixture);
    const api = reviewContext(fixture);
    // Both reads get the run row first, and then the rows in one batch.
    const releaseBeforeBatch = () => {
      database.beforeBatch = () =>
        database.connection.exec(`PRAGMA foreign_keys=OFF;
          UPDATE visonaut_runs SET review_rows_state='deleting' WHERE id='closed';
          DELETE FROM visonaut_comparison_rows WHERE comparison_id='comparison-closed'
            AND item_key='a'; PRAGMA foreign_keys=ON;`);
    };
    releaseBeforeBatch();
    const model = parseReviewModel(await reviewModel(api, "closed"));
    expect(model.decisionsDeleted).toBe(true);
    expect(model.items.map((item) => item.key).sort()).toEqual(["a", "b", "c", "new", "old"]);
    database.connection.exec("UPDATE visonaut_runs SET review_rows_state=NULL WHERE id='closed'");
    releaseBeforeBatch();
    const page = parseCapturePage(await reviewCapturePage(api, "closed", { page: 0 }));
    expect(page.items.map((item) => item.key)).toEqual(["same"]);
  });

  it("keeps the rows of a run with a historical comparison", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    database.connection.exec(`INSERT INTO visonaut_comparisons
      (id,run_id,baseline_revision,policy_digest,ordinal,state,purpose,created_at)
      SELECT 'historical',run_id,baseline_revision,policy_digest,ordinal+1,'ready','historical',1
      FROM visonaut_comparisons WHERE id='comparison-closed'`);
    fixture.state.time += closedRunRetentionMs + day;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "closed")).toEqual({ state: null, rows: 5, decisions: 4 });
  });

  it("closes the failure alert of a released run and of a run that keeps its rows", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    const service = await closedPullRequest(fixture);
    // The pull request of this run stays open, and "new" has a reservation.
    await inventoryRun(fixture.context, {
      id: "kept",
      kind: "pull_request",
      items: { a: "a", b: "b", c: "c", old: "old", same: "same", new: "kept" },
    });
    await service.retireRun({ runId: "kept", now: fixture.state.time });
    fixture.state.time += closedRunRetentionMs + day;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "closed")).toMatchObject({ state: "deleted" });
    // The update that closes an alert can fail after the deletion.
    const alert = { kind: "review-row-retention", code: "release-failed" } as const;
    const now = fixture.state.time;
    await recordEvent(fixture.context.database, { ...alert, subject: "closed", now });
    await recordEvent(fixture.context.database, { ...alert, subject: "kept", now });
    await recordEvent(fixture.context.database, { ...alert, subject: "other", now });
    fixture.state.time += day;
    expect(await releaseClosedReviewRows(fixture.context)).toMatchObject({ deferred: ["kept"] });
    expect(
      database.connection
        .prepare("SELECT subject_id FROM operations_events WHERE resolved_at IS NULL")
        .all(),
    ).toEqual([{ subject_id: "other" }]);
  });

  it("releases a run that closed during its comparison", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    // No step can finish the comparison of a closed run.
    database.connection.exec(
      "UPDATE visonaut_comparisons SET state='comparing' WHERE id='comparison-closed'",
    );
    fixture.state.time += closedRunRetentionMs + day;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "closed")).toEqual({ state: "deleted", rows: 0, decisions: 0 });
  });

  it("keeps the rows of the current baseline after the window", async () => {
    using database = new TestDatabase();
    const fixture = productionFixture(database);
    await closedPullRequest(fixture);
    fixture.state.time += 3 * closedRunRetentionMs;
    await runUntilIdle(fixture);
    fixture.state.time += day;
    await runUntilIdle(fixture);
    expect(await stored(fixture, "base")).toEqual({ state: null, rows: 5, decisions: 10 });
  });
});

describe("the D1 cost of the release", () => {
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response('review rows'); } }",
      compatibilityDate: "2026-09-22",
      d1Databases: ["SMALL", "DECISIONS", "RUNS"],
    }),
  );
  afterAll(async () => runtime.dispose());

  interface MeasureReleaseParams {
    name: "SMALL" | "DECISIONS" | "RUNS";
    /** The decisions of another run, each with a reservation. */
    decisions: number;
    /** The other closed runs of the project. */
    runs: number;
  }

  /** The cost of the release of one run beside other decisions and runs. */
  const measureRelease = async ({ name, decisions, runs }: MeasureReleaseParams) => {
    using local = new TestDatabase();
    const native = await runtime.getD1Database(name);
    await applyTestMigrations(native);
    const measured = measureD1(native);
    const fixture = productionFixture(local);
    fixture.context.database = measured.database;
    // Each new screenshot has a reservation.
    await closedPullRequest(fixture, { new1: "new", new2: "new", new3: "new", new4: "new" });
    // Each unrelated decision is a copy with a reservation, so both indexes
    // have an entry of it.
    const count = (limit: number) =>
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<${limit})`;
    const numbers = count(decisions);
    await native.batch([
      native.prepare(`${numbers} INSERT INTO visonaut_comparison_rows
        (id,comparison_id,item_key,variant_key,ordinal,tuple_json,outcome)
        SELECT 'other-'||i,'comparison-base','other-'||i,'light',100+i,
          json_object('referenceDigest','r'||i,'candidateDigest','c'||i),'changed' FROM n`),
      native.prepare(`${numbers} INSERT INTO visonaut_decisions
        (id,row_id,revision,verdict,kind,tuple_json,created_at,source_decision_id)
        SELECT 'other-'||i,'other-'||i,1,'approved','automatic',
          json_object('referenceDigest','r'||i,'candidateDigest','c'||i),1,
          (SELECT id FROM visonaut_decisions WHERE row_id LIKE 'comparison-base%' LIMIT 1) FROM n`),
      native.prepare(`${numbers} INSERT INTO visonaut_reservations
        (project_id,lineage_key,item_key,variant_key,kind,decision_id)
        SELECT 'project','main','other-'||i,'light','introduction','other-'||i FROM n`),
      native.prepare(`${count(runs)} INSERT INTO visonaut_runs
        (id,project_id,external_run_id,attempt,kind,tested_sha,lineage_key,plan_digest,plan_json,
          state,active,created_at)
        SELECT 'other-'||i,'project','other-'||i,1,'pull_request','sha','other-'||i,'plan','{}',
          'superseded',0,1 FROM n`),
    ]);
    fixture.state.time += closedRunRetentionMs + day;
    using step = vi
      .spyOn(await import("./review-row-retention.ts"), "releaseClosedReviewRows")
      .mockResolvedValue({ completed: [], deferred: [], attention: [], hasMore: false });
    await runUntilIdle(fixture);
    step.mockRestore();
    measured.reset();
    const report = await releaseClosedReviewRows(fixture.context);
    expect(report.completed).toEqual(["closed"]);
    const release = measured.totals();
    measured.report(`review-row-release-${name.toLowerCase()}`);
    measured.reset();
    await releaseClosedReviewRows(fixture.context);
    const idle = { ...measured.totals(), statements: measured.costs.length };
    return { release, idle };
  };

  it("reads no unrelated decision, and reads the other runs a fixed number of times", async () => {
    const small = await measureRelease({ name: "SMALL", decisions: 100, runs: 100 });
    const decisions = await measureRelease({ name: "DECISIONS", decisions: 2100, runs: 100 });
    expect(decisions.release).toEqual(small.release);
    const runs = await measureRelease({ name: "RUNS", decisions: 100, runs: 1100 });
    expect(runs.release.rows_written).toBe(small.release.rows_written);
    // Three reads of the 1,000 more runs: the candidate query, and the check of
    // the lineage for the reservations and for the rejection. A check for each
    // reservation or decision would read more.
    expect(runs.release.rows_read - small.release.rows_read).toBe(3000);
    // Until the next walk, a pass reads the row of its cursor and writes nothing.
    expect(runs.idle).toMatchObject({ rows_read: 1, rows_written: 0, statements: 1 });
  }, 120_000);
});

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { getRunGroup, getRunRows } from "./run-table.ts";

const fixture = "/src/review/__tests__/route-fixture.html";
const queue = `${fixture}?entry=%2F`;
const minute = 60_000;

interface RunFields {
  kind?: "main" | "pull_request" | "merge_group";
  state?: string;
  attempt?: number;
  createdAt?: number;
  pullRequestNumber?: number;
  title?: string;
  pending?: number;
  rejected?: number;
  approved?: number;
}

function run(id: string, fields: RunFields = {}) {
  return {
    id,
    kind: "pull_request",
    testedSha: "0123456789abcdef0123456789abcdef01234567",
    state: "needs-review",
    attempt: 1,
    createdAt: Date.now() - 23 * minute,
    comparisonId: null,
    pending: 0,
    rejected: 0,
    approved: 0,
    ...fields,
  };
}

type Run = ReturnType<typeof run>;

function runList(actionable: Run[], baselineRevision = 412) {
  return {
    runs: actionable,
    actionable,
    project: { repository: "ariakit/ariakit", baselineRevision },
    alertCount: 0,
    user: { id: "user-1", githubUserId: "1", login: "octo-maintainer" },
  };
}

async function openQueue(page: Page, actionable: Run[], baselineRevision?: number) {
  await page.route("**/api/runs", (route) =>
    route.fulfill({ json: runList(actionable, baselineRevision) }),
  );
  await page.goto(queue);
}

function location(page: Page) {
  return page.evaluate(() => window.fixtureRouter.state.location.pathname);
}

const next = run("run-next", {
  pullRequestNumber: 7754,
  title: "Add a loading state to Button",
  state: "rejected",
  pending: 18,
  rejected: 1,
  approved: 14,
});
const second = run("run-second", {
  pullRequestNumber: 7753,
  title: "Fix Link underline offset in Safari",
  pending: 24,
  attempt: 2,
});

const author = run("run-author", {
  pullRequestNumber: 7752,
  title: "Change the radius of Dialog",
  state: "rejected",
  pending: 2,
  rejected: 2,
  approved: 1,
});

test("a click on any place of a run row opens the run, and the row has one link with the number and the title", async ({
  page,
}) => {
  await openQueue(page, [next, second]);
  const row = getRunRows(getRunGroup(page, "To review"));
  await expect(row).toHaveCount(1);
  // The name also has the state and the attempt, which are outside the title.
  const link = row.getByRole("link");
  await expect(link).toHaveAccessibleName(
    "Needs review: Fix Link underline offset in Safari, #7753, attempt 2",
  );
  await expect(link).toHaveAttribute("href", "/runs/run-second");
  // The row has one Tab stop. The picture of the action is for a mouse only.
  await expect(row.locator("a:not([tabindex='-1']), button:not([tabindex='-1'])")).toHaveCount(1);
  const box = await row.boundingBox();
  if (!box) throw new Error("The row has no box.");
  const places = [
    // The status mark, the title, the free room under it, the action, and a corner.
    { x: 20, y: box.height / 2 },
    { x: 120, y: 14 },
    { x: box.width / 2, y: box.height - 3 },
    { x: box.width - 40, y: box.height / 2 },
    { x: box.width - 4, y: 4 },
  ];
  for (const position of places) {
    await row.click({ position });
    await expect.poll(() => location(page)).toBe("/runs/run-second");
    await page.evaluate(() => window.fixtureRouter.navigate({ to: "/" }));
    await expect(row).toBeVisible();
  }
});

test("the Queue with 40 runs is shorter than 3 screens of 900 px", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const runs = Array.from({ length: 40 }, (_, index) =>
    run(`run-${index}`, {
      pullRequestNumber: 7700 + index,
      title: `Change number ${index} of the example styles`,
      pending: 3 + index,
    }),
  );
  await openQueue(page, runs);
  // The last run is on the page, so the page has its complete height.
  await expect(page.getByText("Change number 39 of the example styles")).toBeVisible();
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(height).toBeLessThan(3 * 900);
  const rows = getRunRows(getRunGroup(page, "To review"));
  await expect(rows).toHaveCount(39);
  // One row is one line of a list: less than a quarter of the card of before.
  const row = await rows.filter({ hasText: "Change number 7 " }).boundingBox();
  expect(row?.height).toBeLessThan(64);
});

test("the Queue has the next run as a card, and the other runs in four groups by priority", async ({
  page,
}) => {
  await openQueue(page, [
    run("run-failed", { pullRequestNumber: 7748, title: "Forced colors", state: "failed" }),
    run("run-main", { kind: "main", state: "incomplete" }),
    author,
    next,
    run("run-stale", { kind: "merge_group", state: "needs-recompare" }),
    second,
    run("run-comparing", { pullRequestNumber: 7755, state: "comparing" }),
  ]);
  // The one `h1` says how much waits: 17 open changes of the card, and 24.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("2 runs to review");
  await expect(page.getByRole("main")).toContainText("41 changes in total");
  const card = page.getByRole("article", { name: "Add a loading state to Button" });
  await expect(card.getByRole("heading", { level: 2 })).toHaveText("Add a loading state to Button");
  // `pending` counts the rejected variant too: 18 less 1 are open.
  await expect(card.getByRole("link", { name: "Review 17 changes", exact: true })).toHaveAttribute(
    "href",
    "/runs/run-next",
  );
  await expect(card.getByRole("img", { name: "14 approved, 1 rejected, 17 open" })).toBeVisible();
  // The card is not a link, so its number and its commit open GitHub.
  const pullRequest = card.getByRole("link", { name: "Pull request #7754 on GitHub" });
  await expect(pullRequest).toHaveText("#7754");
  await expect(pullRequest).toHaveAttribute("href", "https://github.com/ariakit/ariakit/pull/7754");
  const commit = card.getByRole("link", { name: "Commit 0123456 on GitHub" });
  await expect(commit).toHaveText("0123456");
  await expect(commit).toHaveAttribute(
    "href",
    "https://github.com/ariakit/ariakit/commit/0123456789abcdef0123456789abcdef01234567",
  );
  await expect(commit).toHaveAttribute("target", "_blank");
  await expect(page.getByRole("table").getByRole("rowheader")).toHaveText([
    "To review1",
    "Needs attention2",
    "Waiting for the author1",
    "Running2",
  ]);
  // Each cell has its column: the run, the progress, the result, and the age.
  const review = getRunRows(getRunGroup(page, "To review"));
  await expect(review).toHaveCount(1);
  await expect(review.getByRole("cell").nth(0)).toContainText("#7753 · attempt 2");
  await expect(review.getByRole("img", { name: "0 approved, 0 rejected, 24 open" })).toBeVisible();
  await expect(review.getByRole("cell").nth(2)).toHaveText("24 changes");
  await expect(review.getByRole("cell").nth(3)).toHaveText("23 min ago");
  const attention = getRunRows(getRunGroup(page, "Needs attention"));
  await expect(attention).toHaveCount(2);
  await expect(attention.nth(0).getByRole("link")).toHaveAccessibleName(
    "Failed: Forced colors, #7748",
  );
  await expect(attention.nth(0).getByRole("cell").nth(2)).toHaveText("Failed");
  // A run with no pull request has its kind one time, with its commit.
  await expect(attention.nth(1).getByRole("link")).toHaveAccessibleName(
    "Rerun needed: Merge queue 0123456",
  );
  // A run whose open changes are all rejected waits for a commit, not for a review.
  const waiting = getRunRows(getRunGroup(page, "Waiting for the author"));
  await expect(waiting).toHaveCount(1);
  await expect(waiting.getByRole("link")).toHaveAccessibleName(
    "Rejected: Change the radius of Dialog, #7752",
  );
  await expect(waiting.getByRole("cell").nth(2)).toHaveText("2 rejected");
  const running = getRunRows(getRunGroup(page, "Running"));
  await expect(running).toHaveCount(2);
  await expect(running.nth(0).getByRole("link")).toHaveAccessibleName("Capturing: Main 0123456");
  // A row with no title has the number as its label, one time.
  await expect(running.nth(1).getByRole("link")).toHaveAccessibleName(
    "Comparing: Pull request #7755",
  );
  expect((await running.nth(1).innerText()).match(/7755/g)).toHaveLength(1);
  // The page has no toolbar: each control of the main area opens a run.
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
});

test("the Queue with no run to review says so over the runs that wait for others", async ({
  page,
}) => {
  await openQueue(page, [author]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nothing to review now");
  await expect(getRunRows(getRunGroup(page, "Waiting for the author"))).toHaveCount(1);
  await expect(page.getByRole("article")).toHaveCount(0);
  // The badge of the header counts the runs of the heading.
  await expect(page.getByRole("link", { name: "Queue", exact: true })).toBeVisible();
});

test("the Queue does not scroll sideways on a narrow page, and a row keeps its facts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const title = "Move Tooltip closer to its anchor when the arrow is hidden".repeat(3);
  await openQueue(page, [next, { ...second, title }, { ...author, title }]);
  const row = getRunRows(getRunGroup(page, "To review"));
  // A table with no room for its columns has the facts of a run below its title.
  // The hidden columns still have their text.
  const facts = row.getByRole("cell").first();
  await expect(facts.getByText("#7753", { exact: true })).toBeInViewport({ ratio: 1 });
  await expect(facts.getByText("24 changes", { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

// A cell of a hidden column is not in the row, so its header must go too.
test("the run table has a header for each cell of a row at each width", async ({ page }) => {
  await openQueue(page, [
    run("run-1", { pullRequestNumber: 7751 }),
    run("run-2", { pullRequestNumber: 7752 }),
  ]);
  const table = page.getByRole("table");
  const row = table.getByRole("row").filter({ has: page.getByRole("link", { name: /7752/ }) });
  for (const [width, names] of [
    [1440, ["Run", "Review progress", "Result", "Age", "Action"]],
    [760, ["Run", "Result", "Age", "Action"]],
    [390, ["Run", "Age"]],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(table.getByRole("columnheader")).toHaveText([...names]);
    await expect(row.getByRole("cell")).toHaveCount(names.length);
  }
});

test("each time of the Queue has the date and the time for a machine", async ({ page }) => {
  const createdAt = Date.parse("2026-01-01T10:30:00Z");
  await openQueue(page, [
    { ...next, createdAt },
    { ...second, createdAt },
  ]);
  const times = page.getByRole("main").locator("time");
  await expect(times).toHaveCount(2);
  for (const time of await times.all()) {
    await expect(time).toHaveAttribute("dateTime", "2026-01-01T10:30:00.000Z");
    await expect(time).toHaveAttribute("title", /2026/);
  }
});

test("a next run with no title has its kind and its number as the heading", async ({ page }) => {
  await openQueue(page, [run("run-old", { pullRequestNumber: 7754, pending: 1 })]);
  const card = page.getByRole("article", { name: "Pull request #7754" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("link", { name: "Review 1 change", exact: true })).toBeVisible();
  // The number shows one time: the heading has it, so the card has no link for it.
  expect((await card.innerText()).match(/7754/g)).toHaveLength(1);
  await expect(card.getByRole("link", { name: /Pull request/ })).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Commit 0123456 on GitHub" })).toBeVisible();
});

test("a next run of the main branch has its kind and its commit one time", async ({ page }) => {
  await openQueue(page, [run("run-main", { kind: "main", pending: 2 })]);
  const card = page.getByRole("article", { name: "Main 0123456" });
  await expect(card).toBeVisible();
  expect((await card.innerText()).match(/0123456/g)).toHaveLength(1);
  await expect(card.getByRole("link")).toHaveText(["Review 2 changes"]);
});

test("the Queue with no run says that each run is reviewed", async ({ page }) => {
  await openQueue(page, []);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Everything is reviewed");
  await page.getByRole("link", { name: "Open History" }).click();
  await expect.poll(() => location(page)).toBe("/history");
});

test("the Queue with no baseline links to the setup guide", async ({ page }) => {
  await openQueue(page, [], 0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Waiting for the first capture");
  await expect(page.getByRole("main")).toContainText(
    "The first full run on main becomes the baseline.",
  );
  const guide = page.getByRole("link", { name: "Read the setup guide" });
  await expect(guide).toHaveAttribute(
    "href",
    "https://github.com/ariakit/visonaut#capture-and-submit",
  );
  await expect(guide).toHaveAttribute("target", "_blank");
});

test("the Queue shows its shape while the first read runs, and no loading sentence", async ({
  page,
}) => {
  let release = () => {};
  await page.route("**/api/runs", async (route) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return route.fulfill({ json: runList([next, second]) });
  });
  await page.goto(queue);
  const loading = page.getByLabel("Loading runs");
  await expect(loading).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Queue");
  await expect(page.getByRole("main")).not.toContainText("Checking access");
  release();
  await expect(page.getByRole("article", { name: "Add a loading state to Button" })).toBeVisible();
  await expect(loading).toHaveCount(0);
});

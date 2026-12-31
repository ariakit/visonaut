import { expect, test, type Page } from "@playwright/test";
import { readAgain, setVisibility } from "./visibility.ts";

const path = `/src/review/__tests__/route-fixture.html?entry=${encodeURIComponent("/status")}`;
const guide = "https://github.com/ariakit/visonaut/blob/main/apps/web/src/operations/README.md";
const minute = 60_000;
const mebibyte = 1024 * 1024;
// The fixed time of each test, so that each age on the page is known.
const now = 1_790_000_000_000;

interface Alert {
  kind: string;
  code: string;
  subject: string;
  firstSeenAt: number;
  lastSeenAt: number;
}

function alert(kind: string, code: string, subject = "run-1"): Alert {
  return { kind, code, subject, firstSeenAt: now - 47 * minute, lastSeenAt: now - 2 * minute };
}

function capacity(ageMinutes: number) {
  return {
    databaseBytes: Math.round(1612.4 * mebibyte),
    databaseWarningBytes: 1536 * mebibyte,
    databaseAdmissionBytes: 2048 * mebibyte,
    activeRuns: 3,
    maximumActiveRuns: 5,
    observedAt: now - ageMinutes * minute,
  };
}

function status(events: Alert[] = [], fields: Record<string, unknown> = {}) {
  return {
    events,
    hasMore: false,
    checkedAt: now,
    capacity: capacity(4),
    deadReviewTasks: { count: 0, newestAt: null },
    captures: { runId: "run-9", count: 1840, limit: 11000 },
    ...fields,
  };
}

interface Server {
  /** The number of status requests. */
  loads(): number;
  /** Replaces the answer of the next requests. */
  answer(next: { status?: number; json: unknown }): void;
}

/** Answers each status request with the newest answer. */
async function serve(page: Page, first: unknown): Promise<Server> {
  let loads = 0;
  let current: { status?: number; json: unknown } = { json: first };
  await page.route("**/api/operations", (route) => {
    loads += 1;
    return route.fulfill(current);
  });
  return {
    loads: () => loads,
    answer: (next) => {
      current = next;
    },
  };
}

/** The live region of the page. The header and a notice have their own. */
function liveRegion(page: Page) {
  return page.getByRole("main").locator("span[role=status].sr-only").first();
}

/** The element with the time of the newest read that the page has. */
function readTime(page: Page) {
  return page
    .getByRole("main")
    .locator("time")
    .filter({ hasText: /^Checked / });
}

/**
 * Waits until the page has the answer of a read after the read of the time
 * `before`. The page sets the timer of the next read only then, so a test
 * waits here before it moves the clock. The count of the requests rises when
 * a request starts, which is too early.
 */
async function readCompleted(page: Page, before: string | null) {
  await expect(readTime(page)).not.toHaveAttribute("datetime", before ?? "");
}

function alertHeading(page: Page, name: string) {
  return page.getByRole("heading", { name, level: 2 });
}

/** One alert of the list, with its time, what to do, and its record. */
function alertItem(page: Page, name: string) {
  const items = page.getByRole("list", { name: "Alerts" }).getByRole("listitem");
  return items.filter({ has: page.getByRole("heading", { name, level: 2 }) });
}

/** The link to the operations guide in one alert. */
function guideLink(page: Page, name: string) {
  return alertItem(page, name).getByRole("link", { name: "Open the guide" });
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: now });
});

test("a healthy service shows the verdict, the three meters, and the time of the sample", async ({
  page,
}) => {
  await serve(page, status());
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  // There is no alert, so the capacity is the one part below the verdict.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Capacity"]);
  await expect(page.getByRole("list", { name: "Alerts" })).toHaveCount(0);
  const region = page.getByRole("region", { name: "Capacity" });
  await expect(region).toContainText("1,612.4 of 2,048 MiB");
  await expect(region).toContainText("3 of 5 at once");
  await expect(region).toContainText("1,840 of 11,000 screenshots");
  // Each meter has its numbers, and the value where it warns.
  const meters = {
    "Database size": "1,612.4 of 2,048 MiB. Warns at 1,536 MiB",
    "Captures in progress": "3 of 5 at once",
    "Largest run": "1,840 of 11,000 screenshots. Warns at 9,900",
  };
  await expect(region.getByRole("progressbar")).toHaveCount(3);
  for (const [name, value] of Object.entries(meters)) {
    await expect(region.getByRole("progressbar", { name })).toHaveAttribute(
      "aria-valuetext",
      value,
    );
  }
  await expect(region).toContainText("Measured 4 min ago");
  await expect(region.locator("time")).toHaveAttribute(
    "datetime",
    new Date(now - 4 * minute).toISOString(),
  );
  // The page has no refresh button: it says when it reads again.
  await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("Checked now, and again each minute");
});

test("each alert is a heading of level 2 with its record, its time, and what to do", async ({
  page,
}) => {
  await serve(
    page,
    status([
      alert(
        "comparison-finalization",
        "finalization-failed",
        "4f0c2a9e-7d1b-4c58-9a3e-2b6f8d1c5e70",
      ),
    ]),
  );
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "1 alert is open", level: 1 })).toBeVisible();
  const item = alertItem(page, "A comparison could not finish");
  await expect(item).toBeVisible();
  // The item has the age. The full time is in its title.
  await expect(item).toContainText("Last seen 2 min ago");
  await expect(item.locator("time")).toHaveText("2 min ago");
  await expect(item.locator("time")).toHaveAttribute(
    "datetime",
    new Date(now - 2 * minute).toISOString(),
  );
  await expect(item.locator("time")).toHaveAttribute("title", /2026/);
  await expect(item).toContainText("The service could not complete this comparison.");
  await expect(item).toContainText("First seen");
  await expect(item).toContainText(
    "comparison-finalization · finalization-failed · 4f0c2a9e-7d1b-4c58-9a3e-2b6f8d1c5e70",
  );
  // The guide has no procedure for this alert, so the alert has no link to it.
  await expect(guideLink(page, "A comparison could not finish")).toHaveCount(0);
});

for (const [kind, code, title, part] of [
  ["check-delivery", "ambiguous", "A GitHub check needs attention", "locked-check"],
  [
    "restore",
    "secrets-required",
    "A restored deployment needs attention",
    "native-database-recovery",
  ],
] as const) {
  test(`the alert ${kind}: ${code} links to its procedure in the guide`, async ({ page }) => {
    await serve(page, status([alert(kind, code, "31415926535")]));
    await page.goto(path);
    await expect(guideLink(page, title)).toHaveAttribute("href", `${guide}#${part}`);
    await expect(alertItem(page, title)).toContainText(`${kind} · ${code} · 31415926535`);
  });
}

for (const [code, action, guidePart] of [
  ["production-receiver-mismatch", "production /v1/webhooks receiver", "webhook-delivery"],
  // A webhook that can start no work gets no receipt, so the text asks for none.
  [
    "redelivery-exhausted",
    "verify that GitHub lists the new delivery as successful",
    "webhook-delivery",
  ],
  ["recovery-unavailable", "retries delivery recovery automatically", null],
] as const) {
  test(`the webhook alert ${code} has the words of its code`, async ({ page }) => {
    const title = "GitHub webhook delivery needs attention";
    await serve(page, status([alert("upstream-webhook", code)]));
    await page.goto(path);
    await expect(alertItem(page, title)).toContainText(action);
    if (guidePart) {
      await expect(guideLink(page, title)).toHaveAttribute("href", `${guide}#${guidePart}`);
    } else {
      await expect(guideLink(page, title)).toHaveCount(0);
    }
  });
}

test("the alert of a failed step names the step, and an unknown kind gets general words", async ({
  page,
}) => {
  await serve(
    page,
    status([
      alert("promotion", "step-failed", "scheduler"),
      { ...alert("backup", "backup-failed", "2026-09-22T00Z"), lastSeenAt: now - 3 * minute },
    ]),
  );
  await page.goto(path);
  await expect(page.getByRole("list", { name: "Alerts" }).getByRole("heading")).toHaveText([
    "The promotion step failed",
    "A service alert needs attention",
  ]);
  await expect(alertItem(page, "A service alert needs attention")).toContainText(
    "backup · backup-failed · 2026-09-22T00Z",
  );
});

test("a capacity sample that is 20 minutes old shows the warning of a late scheduler", async ({
  page,
}) => {
  await serve(page, status([], { capacity: capacity(20) }));
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "1 alert is open", level: 1 })).toBeVisible();
  const item = alertItem(page, "The scheduled pass is late");
  await expect(item.locator("time")).toHaveText("20 min ago");
  await expect(item).toContainText(
    "no pass reported that it could not measure the database. The scheduler can be stopped.",
  );
  await expect(page.getByRole("region", { name: "Capacity" })).toContainText("Measured 20 min ago");
});

test("a pass that could not measure the database is not a late scheduler", async ({ page }) => {
  // The failed pass renews its alert each time, so the alert is newer than the sample.
  const failure = { ...alert("database-capacity", "measurement-unavailable", "database") };
  failure.lastSeenAt = now - 3 * minute;
  await serve(page, status([failure], { capacity: capacity(40) }));
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "1 alert is open", level: 1 })).toBeVisible();
  await expect(alertHeading(page, "Database capacity needs attention")).toBeVisible();
  await expect(alertHeading(page, "The scheduled pass is late")).toHaveCount(0);
});

test("an old failure of a measurement does not hide a late scheduler", async ({ page }) => {
  const failure = { ...alert("database-capacity", "measurement-unavailable", "database") };
  failure.lastSeenAt = now - 30 * minute;
  await serve(page, status([failure], { capacity: capacity(40) }));
  await page.goto(path);
  await expect(alertHeading(page, "The scheduled pass is late")).toBeVisible();
  await expect(alertHeading(page, "Database capacity needs attention")).toBeVisible();
});

test("a capacity sample that is 10 minutes old shows no warning", async ({ page }) => {
  await serve(page, status([], { capacity: capacity(10) }));
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Capacity" })).toContainText("Measured 10 min ago");
});

test("a review task in the state dead shows its line", async ({ page }) => {
  await serve(page, status([], { deadReviewTasks: { count: 1, newestAt: now - 3 * 60 * minute } }));
  await page.goto(path);
  const item = alertItem(page, "1 review decision failed");
  await expect(item.locator("time")).toHaveText("3 h ago");
  await expect(item).toContainText("The reviewer must open the run and decide again.");
});

test("a run near the screenshot limit shows its line and a warning meter", async ({ page }) => {
  await serve(page, status([], { captures: { runId: "run-9", count: 10450, limit: 11000 } }));
  await page.goto(path);
  const item = alertItem(page, "A run is near the screenshot limit");
  await expect(item).toContainText("run-9");
  await expect(item).toContainText("10,450 of 11,000 screenshots");
  await expect(page.getByRole("progressbar", { name: "Largest run" })).toHaveAttribute(
    "aria-valuetext",
    "10,450 of 11,000 screenshots. Warns at 9,900",
  );
});

test("a bad capacity block does not hide the alerts", async ({ page }) => {
  await serve(
    page,
    status([alert("comparison-finalization", "finalization-failed")], {
      capacity: { databaseBytes: "many", observedAt: now },
    }),
  );
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "2 alerts are open", level: 1 })).toBeVisible();
  await expect(alertHeading(page, "A comparison could not finish")).toBeVisible();
  await expect(alertItem(page, "Part of the status could not be read")).toContainText(
    "This page could not read the capacity",
  );
  // The meters of the capacity are gone, and the read of the largest run stays.
  await expect(page.getByRole("progressbar", { name: "Largest run" })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "Database size" })).toHaveCount(0);
});

test("an answer with no capacity, no failed decisions, and no capture count is healthy", async ({
  page,
}) => {
  // The form of the preview answer, and of a Worker from before these reads.
  await serve(page, { events: [], hasMore: false, checkedAt: now });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
});

test("the page says its state one time, and each change of a refresh one time", async ({
  page,
}) => {
  const server = await serve(
    page,
    status([alert("comparison-finalization", "finalization-failed")]),
  );
  await page.goto(path);
  const region = liveRegion(page);
  await expect(region).toHaveText("Status: 1 alert.");
  // A refresh that changes nothing keeps the same element, so nothing is said.
  await region.locator("span").evaluate((element) => element.setAttribute("data-kept", ""));
  const firstRead = await readTime(page).getAttribute("datetime");
  await page.clock.fastForward(minute);
  await expect.poll(server.loads).toBe(2);
  await readCompleted(page, firstRead);
  await expect(region.locator("span")).toHaveAttribute("data-kept", "");
  // A new alert is said with its title.
  server.answer({
    json: status([
      alert("comparison-finalization", "finalization-failed"),
      alert("check-delivery", "exhausted", "check-1"),
    ]),
  });
  await page.clock.fastForward(minute);
  await expect(region).toHaveText(
    "Status: 1 new alert. A GitHub check needs attention. Now 2 alerts.",
  );
  // An alert with the same title replaces it: the same sentence is a new element.
  await region.locator("span").evaluate((element) => element.setAttribute("data-kept", ""));
  server.answer({
    json: status([
      alert("comparison-finalization", "finalization-failed"),
      alert("check-delivery", "exhausted", "check-2"),
    ]),
  });
  await page.clock.fastForward(minute);
  await expect(alertItem(page, "A GitHub check needs attention")).toContainText("check-2");
  await expect(region).toHaveText(
    "Status: 1 new alert. A GitHub check needs attention. Now 2 alerts.",
  );
  await expect(region.locator("span")).not.toHaveAttribute("data-kept");
  server.answer({ json: status() });
  await page.clock.fastForward(minute);
  await expect(region).toHaveText("Status: all systems normal.");
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
});

test("a number that changes in the title of an alert that stays is said", async ({ page }) => {
  // A second alert closes in the same read, so the sentence has the state.
  const server = await serve(
    page,
    status([alert("comparison-finalization", "finalization-failed")], {
      deadReviewTasks: { count: 1, newestAt: now - 3 * minute },
    }),
  );
  await page.goto(path);
  const region = liveRegion(page);
  await expect(region).toHaveText("Status: 2 alerts.");
  server.answer({
    json: status([], { deadReviewTasks: { count: 2, newestAt: now - minute } }),
  });
  await page.clock.fastForward(minute);
  await expect(region).toHaveText("Status: 2 review decisions failed. Now 1 alert.");
});

test("an old alert that enters a cut list is not said as a new alert", async ({ page }) => {
  const cut = (subjects: string[], fields: Partial<Alert> = {}) =>
    status(
      subjects.map((subject) => ({
        ...alert("check-delivery", "exhausted", subject),
        ...fields,
      })),
      { hasMore: true },
    );
  const subjects = Array.from({ length: 50 }, (_, index) => `check-${index}`);
  const server = await serve(page, cut(subjects));
  await page.goto(path);
  const region = liveRegion(page);
  await expect(region).toHaveText("Status: at least 50 alerts.");
  // A newer alert closed, so an older alert that was cut enters the list. It
  // opened before the last read.
  const firstRead = await readTime(page).getAttribute("datetime");
  server.answer({ json: cut([...subjects.slice(1), "check-old"]) });
  await page.clock.fastForward(minute);
  await readCompleted(page, firstRead);
  // The page says a change in an effect after the render. Cross one frame
  // before the check of what it did not say.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  await expect(region).toHaveText("Status: at least 50 alerts.");
  // An alert that opened again after the last read is new, also in a cut list.
  // It keeps the first time of its first opening.
  server.answer({
    json: status(
      [
        { ...alert("check-delivery", "exhausted", "check-new"), lastSeenAt: now },
        ...subjects.slice(2).map((subject) => alert("check-delivery", "exhausted", subject)),
        alert("check-delivery", "exhausted", "check-old"),
      ],
      { hasMore: true },
    ),
  });
  await page.clock.fastForward(minute);
  await expect(region).toHaveText(
    "Status: 1 new alert. A GitHub check needs attention. Now at least 50 alerts.",
  );
});

test("a refresh keeps the focus in an alert that stays", async ({ page }) => {
  const kept = alert("check-delivery", "ambiguous", "check-1");
  const closed = alert("comparison-finalization", "finalization-failed");
  const server = await serve(page, status([closed, kept]));
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "2 alerts are open", level: 1 })).toBeVisible();
  const link = guideLink(page, "A GitHub check needs attention");
  await link.focus();
  server.answer({ json: status([kept]) });
  await page.clock.fastForward(minute);
  await expect(page.getByRole("heading", { name: "1 alert is open", level: 1 })).toBeVisible();
  await expect(link).toBeFocused();
});

test("the focus stays in the page when a refresh closes the alert that has it", async ({
  page,
}) => {
  const server = await serve(page, status([alert("check-delivery", "ambiguous", "check-1")]));
  await page.goto(path);
  await guideLink(page, "A GitHub check needs attention").focus();
  server.answer({ json: status() });
  await page.clock.fastForward(minute);
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  expect(
    await page.evaluate(() => document.querySelector("main")?.contains(document.activeElement)),
  ).toBe(true);
});

test("a failed refresh keeps the alerts under a notice, and Try again works with the keyboard", async ({
  page,
}) => {
  const good = status([alert("comparison-finalization", "finalization-failed")]);
  const server = await serve(page, good);
  await page.goto(path);
  await expect(alertHeading(page, "A comparison could not finish")).toBeVisible();
  server.answer({
    status: 503,
    json: {
      error: { code: "service_unavailable", reference: "af4a9c01-3e33-4faa-903c-31c1b20d2bac" },
    },
  });
  await page.clock.fastForward(minute);
  const notice = page.getByRole("status").filter({ hasText: "This is the status of 1 min ago" });
  await expect(notice).toContainText("The service is temporarily unavailable.");
  await expect(notice).toContainText("Reference: af4a9c01-3e33-4faa-903c-31c1b20d2bac");
  // The notice is a live region. A screen reader says it one time, and not
  // again for each new age or for the words of the button.
  await expect(notice.getByText("1 min ago", { exact: true })).toHaveAttribute("aria-live", "off");
  await expect(notice.getByRole("button").locator("..")).toHaveAttribute("aria-live", "off");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(alertHeading(page, "A comparison could not finish")).toBeVisible();
  // The notice says the failure, so the live region of the page says nothing new.
  await expect(liveRegion(page)).toHaveText("Status: 1 alert.");
  server.answer({ json: good });
  await page.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await expect(notice).toHaveCount(0);
  // The notice and its button are gone, and the focus stays in the page.
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
  expect(
    await page.evaluate(() => document.querySelector("main")?.contains(document.activeElement)),
  ).toBe(true);
});

test("a failed first read shows the cause and the reference, and Try again shows the status", async ({
  page,
}) => {
  const server = await serve(page, undefined);
  server.answer({
    status: 503,
    json: {
      error: { code: "service_unavailable", reference: "af4a9c01-3e33-4faa-903c-31c1b20d2bac" },
    },
  });
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Status", level: 1 })).toBeVisible();
  const notice = page.getByRole("alert");
  await expect(notice).toContainText("The status did not load");
  await expect(notice).toContainText("The service is temporarily unavailable.");
  await expect(notice).toContainText("Reference: af4a9c01-3e33-4faa-903c-31c1b20d2bac");
  server.answer({ json: status() });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test("an alert list with an unknown form is a failed read", async ({ page }) => {
  await serve(page, { events: [{ kind: 1 }], hasMore: false, checkedAt: now });
  await page.goto(path);
  await expect(page.getByRole("alert")).toContainText("The status did not load");
  await expect(page.getByRole("alert")).toContainText(
    "The service did not return the expected status.",
  );
});

test("a 403 on a refresh replaces the page with the no access page", async ({ page }) => {
  const server = await serve(
    page,
    status([alert("comparison-finalization", "finalization-failed")]),
  );
  await page.goto(path);
  await expect(alertHeading(page, "A comparison could not finish")).toBeVisible();
  server.answer({ status: 403, json: { error: { code: "not_maintainer" } } });
  await readAgain(page);
  await expect(page.getByRole("heading", { name: "No write access", level: 1 })).toBeVisible();
  await expect(alertHeading(page, "A comparison could not finish")).toHaveCount(0);
});

test("a hidden tab sends no status request, and a return to the tab reads again", async ({
  page,
}) => {
  const server = await serve(page, status());
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  expect(server.loads()).toBe(1);
  const firstRead = await readTime(page).getAttribute("datetime");
  await setVisibility(page, "hidden");
  // Two intervals in a hidden tab.
  await page.clock.fastForward(2 * minute);
  expect(server.loads()).toBe(1);
  await setVisibility(page, "visible");
  await expect.poll(server.loads).toBe(2);
  await readCompleted(page, firstRead);
  // The interval runs again in a visible tab.
  await page.clock.fastForward(minute);
  await expect.poll(server.loads).toBe(3);
});

test("a Status page that opens in a hidden tab shows its shape and reads at its first show", async ({
  page,
}) => {
  const server = await serve(page, status());
  // The page is hidden before its first script runs.
  await page.addInitScript(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  await page.goto(path);
  await expect(page.getByRole("region", { name: "Loading status" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.getByRole("heading", { name: "Status", level: 1 })).toBeAttached();
  expect(server.loads()).toBe(0);
  await setVisibility(page, "visible");
  await expect(page.getByRole("heading", { name: "All systems normal", level: 1 })).toBeVisible();
  expect(server.loads()).toBe(1);
});

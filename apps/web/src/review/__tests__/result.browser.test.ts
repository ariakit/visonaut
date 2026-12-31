import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type {} from "./fixture-api.ts";
import { reviewBar, screenshotList, selectedVariant, statusLine } from "./review-page.ts";

// The result page (#275, step 5, D-WORK-05): a run with nothing to review
// opens on it, and it takes the place of the stage after the last decision.

/** The result page of a run with nothing left to review. */
function result(page: Page, title: string) {
  return page.getByRole("region", { name: title, exact: true });
}

/** The stage of the selected variant. */
function stage(page: Page) {
  return page.getByRole("region", { name: "Selected variant", exact: true });
}

async function callCount(page: Page, count: number) {
  await expect.poll(() => page.evaluate(() => window.reviewFixture.calls.length)).toBe(count);
}

/** Approves each change of the fixture but the first one, React. */
async function leaveOneChange(page: Page) {
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    for (const item of model.items) {
      for (const variant of item.variants) {
        if (variant.key !== "React") variant.verdict = "approved";
      }
    }
    window.reviewFixture.update(model);
  });
}

async function open(page: Page) {
  await page.goto("/src/review/__tests__/index.html");
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  await page.getByLabel("Review workspace", { exact: true }).focus();
}

test("a run with nothing to review opens on the result page, with no stage", async ({ page }) => {
  // The Queue still lists this run, and one other run waits for a decision.
  await page.route("**/api/runs", (route) =>
    route.fulfill({
      json: {
        runs: [],
        actionable: [
          { id: "run-42", kind: "pull_request", state: "needs-review", pullRequestNumber: 7751 },
          { id: "run-2", kind: "pull_request", state: "needs-review", pullRequestNumber: 7754 },
        ],
        project: { repository: "ariakit/ariakit", baselineRevision: 4 },
      },
    }),
  );
  await page.goto("/src/review/__tests__/index.html?noChanges");
  const resultPage = result(page, "Nothing to review");
  await expect(resultPage).toContainText("No screenshot differs from baseline 4.");
  await expect(stage(page)).toHaveCount(0);
  await expect(reviewBar(page)).toHaveCount(0);
  await expect(selectedVariant(page)).toHaveCount(0);
  // The main action is the next run of the Queue, and it has the focus.
  const next = resultPage.getByRole("link", { name: "Review #7754 next", exact: true });
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute("href", "/runs/run-2");
  await expect(next).toHaveAccessibleDescription(
    "Nothing to review No screenshot differs from baseline 4.",
  );
  // The way to the Queue is in the header.
  await expect(
    page.getByRole("banner").getByRole("link", { name: "Queue", exact: true }),
  ).toHaveAttribute("href", "/");
  // Nothing was decided on this page.
  await expect(resultPage.getByRole("button", { name: "Undo the last decision" })).toHaveCount(0);
  // A decision key does nothing on the result.
  await page.keyboard.press("a");
  await page.keyboard.press("Shift+X");
  await callCount(page, 0);
  await expect(result(page, "Nothing to review")).toBeVisible();
  // The list shows the unchanged screenshots: with the changes, each one.
  await resultPage.getByRole("button", { name: "All 4 screenshots", exact: true }).click();
  await expect(
    screenshotList(page).getByRole("combobox", { name: "Show: Unchanged", exact: true }),
  ).toBeVisible();
  // The list of a narrow window is another one, and it opens only from there.
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(resultPage).toBeVisible();
  await expect(screenshotList(page)).toBeHidden();
  await resultPage.getByRole("button", { name: "All 4 screenshots", exact: true }).click();
  await expect(screenshotList(page)).toBeVisible();
  await expect(resultPage).toBeHidden();
});

test("after the last decision, the result shows with Undo, and Undo brings the stage back", async ({
  page,
}) => {
  await open(page);
  await leaveOneChange(page);
  await expect(page.getByRole("link", { name: /^Solid\. Approved/ })).toBeVisible();
  await page.keyboard.press("a");
  const resultPage = result(page, "All approved");
  await expect(resultPage).toContainText("11 changes in 4 screenshots.");
  await expect(stage(page)).toHaveCount(0);
  await expect(reviewBar(page)).toHaveCount(0);
  // The Queue answers with no other run, so the main action is the Queue.
  await expect(
    resultPage.getByRole("link", { name: "Back to the Queue", exact: true }),
  ).toBeFocused();
  await callCount(page, 1);
  // A decision key does nothing while the result shows.
  await page.keyboard.press("x");
  await callCount(page, 1);

  await resultPage.getByRole("button", { name: "Undo the last decision", exact: true }).click();
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Needs review");
  await expect(stage(page)).toBeVisible();
  await expect(statusLine(page)).toHaveText(
    "Undo saved. The original selection and verdicts were restored.",
  );
  await expect(result(page, "All approved")).toHaveCount(0);
});

test("a step to a screenshot leaves the result, and Control+Z still undoes", async ({ page }) => {
  await open(page);
  await leaveOneChange(page);
  await expect(page.getByRole("link", { name: /^Solid\. Approved/ })).toBeVisible();
  await page.keyboard.press("x");
  const resultPage = result(page, "1 rejected");
  await expect(resultPage).toContainText(
    "10 approved and 1 rejected in 4 screenshots. The pull request waits for a new commit that corrects them.",
  );
  await page.keyboard.press("ArrowDown");
  await expect(stage(page)).toBeVisible();
  await expect(reviewBar(page)).toBeVisible();
  await expect(resultPage).toHaveCount(0);
  // The result stays away while nothing changes.
  await page.keyboard.press("ArrowUp");
  await expect(selectedVariant(page)).toBeVisible();
  await expect(resultPage).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Needs review");
  await callCount(page, 2);
});

test("the result of a rejection says that a commit is missing only while a pull request waits for it", async ({
  page,
}) => {
  await open(page);
  const showRejection = (run: { kind: "main" | "pull_request"; archived: boolean }) =>
    page.evaluate(({ kind, archived }) => {
      const model = window.reviewFixture.model();
      for (const item of model.items) {
        for (const variant of item.variants) {
          variant.verdict = variant.key === "React" ? "rejected" : "approved";
        }
      }
      model.run.kind = kind;
      model.archived = archived;
      window.reviewFixture.update(model);
    }, run);
  const sentence = result(page, "1 rejected").getByRole("paragraph");
  const counts = "10 approved and 1 rejected in 4 screenshots.";
  const waits = `${counts} The pull request waits for a new commit that corrects them.`;
  await showRejection({ kind: "pull_request", archived: false });
  await expect(sentence).toHaveText(waits);
  await showRejection({ kind: "main", archived: false });
  await expect(sentence).toHaveText(counts);
  await showRejection({ kind: "pull_request", archived: true });
  await expect(sentence).toHaveText(counts);
});

test("the result takes the room of the stage beside the list", async ({ page }) => {
  await page.goto("/src/review/__tests__/index.html?noChanges");
  const resultPage = result(page, "Nothing to review");
  await expect(resultPage).toBeVisible();
  const resultBox = await resultPage.boundingBox();
  const headerBox = await page.getByRole("banner").boundingBox();
  const workspaceBox = await page.getByLabel("Review workspace", { exact: true }).boundingBox();
  const listBox = await screenshotList(page).boundingBox();
  if (!resultBox || !headerBox || !workspaceBox || !listBox) {
    throw new Error("Expected the result, the header, the page, and the list.");
  }
  // The result is in the middle of the room that the list and the header leave.
  const left = listBox.x + listBox.width;
  const right = workspaceBox.x + workspaceBox.width;
  const top = headerBox.y + headerBox.height;
  const bottom = workspaceBox.y + workspaceBox.height;
  expect(resultBox.x + resultBox.width / 2).toBeCloseTo((left + right) / 2, 0);
  expect(Math.abs(resultBox.y + resultBox.height / 2 - (top + bottom) / 2)).toBeLessThan(2);
  expect(resultBox.y).toBeGreaterThanOrEqual(top);
});

// The last window is 1,440 by 900 px at 400% zoom.
for (const [width, height] of [
  [1440, 300],
  [360, 225],
] as const) {
  test(`at ${width} by ${height} px, each action of the result can come into view`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/src/review/__tests__/index.html?noChanges");
    const resultPage = result(page, "Nothing to review");
    for (const action of [
      resultPage.getByRole("button", { name: "All 4 screenshots", exact: true }),
      resultPage.getByRole("link", { name: "Back to the Queue", exact: true }),
      resultPage.getByRole("heading", { name: "Nothing to review" }),
    ]) {
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("the header says why a run closed, also with the result", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    for (const item of model.items) {
      for (const variant of item.variants) variant.verdict = "approved";
    }
    model.archived = true;
    model.run.closedReason = "pull-request-closed";
    window.reviewFixture.update(model);
  });
  await expect(result(page, "All approved")).toBeVisible();
  await expect(page.getByRole("banner").getByRole("status")).toContainText("Closed · All approved");
  await expect(
    result(page, "All approved").getByRole("button", { name: "Undo the last decision" }),
  ).toHaveCount(0);
});

// Points 4, 5, and 6 of #519: the result marks no screenshot in the list, and
// the run progress of the header shows it again.
test("the result marks no row and names no screenshot, and the run progress shows it again", async ({
  page,
}) => {
  await open(page);
  const list = screenshotList(page);
  const header = page.getByRole("banner");
  const screenshotName = page.getByRole("heading", { name: "Success dialog", exact: true });
  await expect(list.locator('[aria-current="true"]')).toHaveCount(1);
  await expect(screenshotName).toBeVisible();
  // A run with a change to review has no result to show.
  await expect(header.getByRole("button", { name: /^Show the result/ })).toHaveCount(0);
  await leaveOneChange(page);
  await expect(page.getByRole("link", { name: /^Solid\. Approved/ })).toBeVisible();
  await page.keyboard.press("a");
  const resultPage = result(page, "All approved");
  await expect(resultPage).toBeVisible();
  await expect(list.locator('[aria-current="true"]')).toHaveCount(0);
  await expect(screenshotName).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Next screenshot", exact: true })).toHaveCount(0);
  // The list keeps a Tab stop.
  await expect(list.locator('a[tabindex="0"]')).toHaveCount(1);

  await page.keyboard.press("ArrowDown");
  await expect(stage(page)).toBeVisible();
  await expect(resultPage).toHaveCount(0);
  await expect(list.locator('[aria-current="true"]')).toHaveCount(1);
  // The tooltip is not a description, so the name has the action, the
  // count, and the words of the review bar.
  const progress = header.getByRole("button", {
    name: "Show the result: All approved (11 approved, 0 rejected, 0 open)",
    exact: true,
  });
  await progress.hover();
  await expect(page.getByRole("tooltip", { name: "Show the result" })).toBeVisible();
  await progress.click();
  await expect(resultPage).toBeVisible();
  await expect(stage(page)).toHaveCount(0);
});

// Point 7 of #519: the result has the two ways of the lab result that the
// page has data for.
test("the result shows the rejected change and links to the pull request", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    model.run.title = "#7751 · Dialog focus styles";
    model.run.repository = "ariakit/ariakit";
    for (const item of model.items) {
      for (const variant of item.variants) {
        if (variant.key !== "React") variant.verdict = "approved";
      }
    }
    window.reviewFixture.update(model);
  });
  // The new model also renames the run, so the key waits for it.
  await expect(page.getByRole("button", { name: "Run #7751 Dialog focus styles" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Solid\. Approved/ })).toBeVisible();
  await page.keyboard.press("x");
  const resultPage = result(page, "1 rejected");
  await expect(resultPage).toBeVisible();
  await expect(resultPage.getByRole("link", { name: "Pull request" })).toHaveAttribute(
    "href",
    "https://github.com/ariakit/ariakit/pull/7751",
  );
  await resultPage.getByRole("button", { name: "Show the rejected changes", exact: true }).click();
  await expect(resultPage).toHaveCount(0);
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Rejected");
  // The button went with the result, so the page has the focus and its keys.
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  await expect(screenshotList(page).locator('[aria-current="true"]')).toHaveAccessibleName(
    /^dialog\/open\. 1 rejected/,
  );
  // In a narrow window, the way back to the result also closes the list.
  await page.setViewportSize({ width: 900, height: 800 });
  await page.getByRole("button", { name: "Show the list", exact: true }).click();
  await expect(screenshotList(page)).toBeVisible();
  await page.getByRole("button", { name: /^Show the result/ }).click();
  await expect(screenshotList(page)).toBeHidden();
  await expect(resultPage).toBeVisible();
});

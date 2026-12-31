import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type {} from "./fixture-api.ts";
import { openPopover } from "./popover.ts";
import { listRow, screenshotList } from "./review-page.ts";

// A run where each screenshot changed. The list renders only the rows in
// view, so one arrow key costs the same with 41 rows and with 1,000.
const count = 1000;

// The largest layout time of one ArrowDown with 1,000 rows, in Chrome.
// Measured: 3.6 to 6.0 ms on macOS (15 keys in 5 runs), about the cost with
// 41 rows, and 30.7 ms on the Linux runner of CI. Before the list rendered
// only the rows in view, it was 4,846 to 5,714 ms on macOS.
const layoutLimitMs = 100;

async function ready(page: Page) {
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
}

function row(page: Page, index: number) {
  return listRow(page, `item-${index}`);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/src/review/__tests__/index.html");
  await ready(page);
  await page.evaluate((count) => {
    const model = window.reviewFixture.model();
    const original = model.items[0];
    if (!original) throw new Error("Fixture item is missing.");
    model.run.id = "long-review";
    model.items = Array.from({ length: count }, (_, index) => ({
      key: `item-${index}`,
      name: `Item ${index + 1}`,
      variants: original.variants.slice(0, 2).map((variant) => ({
        ...variant,
        id: `item-${index}-${variant.key}`,
      })),
    }));
    window.reviewFixture.update(model);
  }, count);
  await ready(page);
});

test("one arrow key in a list of 1,000 changes lays out as fast as a short list", async ({
  page,
}) => {
  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const layoutMs = async () => {
    const { metrics } = await client.send("Performance.getMetrics");
    const layout = metrics.find((metric) => metric.name === "LayoutDuration");
    if (!layout) throw new Error("Chrome reports no LayoutDuration.");
    return layout.value * 1000;
  };
  // Two animation frames: the key renders, and the browser lays it out.
  const settle = () =>
    page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );
  await row(page, 0).click();
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await settle();
  const durations: number[] = [];
  for (let index = 1; index <= 3; index += 1) {
    const before = await layoutMs();
    await page.keyboard.press("ArrowDown");
    await expect(row(page, index)).toHaveAttribute("aria-current", "true");
    await settle();
    durations.push((await layoutMs()) - before);
  }
  expect(Math.max(...durations)).toBeLessThan(layoutLimitMs);
  // Only the rows in view are in the document.
  expect(await screenshotList(page).locator("a[data-row]").count()).toBeLessThan(60);
});

test("the list and the strip show the selected screenshot when they show again", async ({
  page,
}) => {
  const strip = page.locator('a[data-row="item-25"]').filter({ visible: true });
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("[");
  await expect(screenshotList(page)).toBeHidden();
  for (let index = 1; index <= 25; index += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(page.getByRole("heading", { name: "Item 26", exact: true })).toBeVisible();
  await page.keyboard.press("[");
  await expect(row(page, 25)).toBeInViewport({ ratio: 1 });
  // A narrow window has the strip, and its list is another one.
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(screenshotList(page)).toBeHidden();
  await expect(strip).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Show the list", exact: true }).click();
  await expect(row(page, 25)).toBeInViewport({ ratio: 1 });
  for (let index = 26; index <= 45; index += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(row(page, 45)).toHaveAttribute("aria-current", "true");
  await page.getByRole("button", { name: "Hide the list", exact: true }).click();
  await expect(page.locator('a[data-row="item-45"]').filter({ visible: true })).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(row(page, 45)).toBeInViewport({ ratio: 1 });
});

// The list scrolls to the selected row when its size changes, but not after the
// reviewer scrolled it.
test("a new window size keeps the place where the reviewer scrolled the list", async ({ page }) => {
  await expect(row(page, 0)).toBeInViewport({ ratio: 1 });
  await row(page, 0).hover();
  for (let step = 0; step < 5; step += 1) {
    await page.mouse.wheel(0, 1500);
    await expect(row(page, 0)).not.toBeInViewport();
  }
  await expect(row(page, 100)).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 700 });
  // Two animation frames: the browser reports the new size of the list.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await expect(row(page, 0)).not.toBeInViewport();
  await expect(row(page, 100)).toBeInViewport();
  // A key goes on from the selected screenshot.
  await page.keyboard.press("ArrowDown");
  await expect(row(page, 1)).toBeInViewport({ ratio: 1 });
});

test("the selected row is in view again after each search", async ({ page }) => {
  const search = page.getByRole("searchbox", { name: "Search screenshots", exact: true });
  // The page has a field above the app, so the end of the list is 24 px below
  // the window, and a row at its end is not complete there.
  const inView = { ratio: 0.7 };
  await row(page, 0).focus();
  for (let index = 1; index <= 40; index += 1) {
    await page.keyboard.press("ArrowDown");
  }
  await expect(row(page, 40)).toBeInViewport(inView);
  for (const query of ["Item 999", "Item 998"]) {
    await search.fill(query);
    await expect(row(page, 40)).toHaveCount(0);
    await search.fill("");
    await expect(row(page, 40)).toBeInViewport(inView);
  }
});

test("a group that opens above the selected row stays in view", async ({ page }) => {
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const [original] = model.items;
    if (!original) throw new Error("Fixture item is missing.");
    const unchanged = ["avatar", "button"].flatMap((family) =>
      Array.from({ length: 40 }, (_, index) => ({
        key: `${family}/item-${index}`,
        name: `${family} ${index + 1}`,
        variants: original.variants.slice(0, 2).map((variant) => ({
          ...variant,
          id: `${family}-${index}-${variant.key}`,
          kind: "unchanged" as const,
        })),
      })),
    );
    model.items = [original, ...unchanged];
    window.reviewFixture.update(model);
  });
  const list = screenshotList(page);
  await openPopover(list.getByRole("combobox", { name: /^Show: / }));
  await page.getByRole("option", { name: /^Unchanged/ }).click();
  await list.getByRole("button", { name: /^button/ }).click();
  await listRow(page, "button/item-0").click();
  await expect(listRow(page, "button/item-0")).toHaveAttribute("aria-current", "true");
  const group = list.getByRole("button", { name: /^avatar/ });
  await group.click();
  await expect(listRow(page, "avatar/item-0")).toBeVisible();
  // Two animation frames: the browser reports the new size of the list.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );
  await expect(group).toBeInViewport({ ratio: 1 });
  await expect(listRow(page, "avatar/item-0")).toBeInViewport({ ratio: 1 });
});

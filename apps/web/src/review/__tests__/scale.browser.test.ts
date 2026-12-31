import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { colorOf } from "./colors.ts";
import type {} from "./fixture-api.ts";
import { listRow, screenshotList, selectedVariant } from "./review-page.ts";

// 60 changed screenshots: more than a window shows. The list renders only the
// rows in view, and `long-list.browser.test.ts` has a run of 1,000 changes.
const count = 60;

async function ready(page: Page) {
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
}

function row(page: Page, index: number) {
  return listRow(page, `item-${index}`);
}

// A row out of view is not in the document, so the test scrolls the list to
// it with the wheel, as a person does.
async function scrollToRow(page: Page, index: number) {
  const target = row(page, index);
  await row(page, 0).hover();
  await expect(async () => {
    if (await target.count()) return;
    await page.mouse.wheel(0, 400);
    throw new Error(`Row ${index} is not in the document yet.`);
  }).toPass();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/src/review/__tests__/index.html");
  await ready(page);
  await page.evaluate((count) => {
    const model = window.reviewFixture.model();
    const original = model.items[0];
    if (!original) throw new Error("Fixture item is missing.");
    model.run.id = "virtual-review";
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

test("the list fills the sidebar, and the selected row has a fill of its own", async ({ page }) => {
  const sidebarBounds = await screenshotList(page).boundingBox();
  const first = row(page, 0);
  const lastRow = row(page, count - 1);
  const plain = await colorOf(row(page, 1), "backgroundColor");
  expect(await colorOf(first, "backgroundColor")).not.toEqual(plain);
  await lastRow.click();
  await expect(lastRow).toHaveAttribute("aria-current", "true");
  await expect(lastRow).toBeInViewport({ ratio: 1 });
  const lastBounds = await lastRow.boundingBox();
  if (!sidebarBounds || !lastBounds) throw new Error("Missing sidebar bounds");
  // The rows scroll inside the sidebar, and the last one reaches its bottom.
  expect(lastBounds.y + lastBounds.height).toBeGreaterThan(
    sidebarBounds.y + sidebarBounds.height - 48,
  );
  // The fill is on the selected row only. The first row stays in the document.
  await page.getByLabel("Review workspace", { exact: true }).hover({ position: { x: 640, y: 8 } });
  await expect.poll(() => colorOf(lastRow, "backgroundColor")).not.toEqual(plain);
  await expect.poll(() => colorOf(first, "backgroundColor")).toEqual(plain);
});

test("page-wide navigation remembers variants and keeps the focus on the workspace", async ({
  page,
}) => {
  await row(page, count - 1).click();
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("2");
  await expect(selectedVariant(page)).toHaveAccessibleName("Solid. Needs review");
  await page.keyboard.press("ArrowDown");
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Needs review");
  await page.keyboard.press("ArrowUp");
  await expect(selectedVariant(page)).toHaveAccessibleName("Solid. Needs review");
  await expect(row(page, count - 2)).toBeInViewport();
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
});

test("approval and Undo keep the place in a long list", async ({ page }) => {
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    for (const [index, item] of model.items.entries()) {
      for (const [variantIndex, variant] of item.variants.entries()) {
        variant.verdict = variantIndex === 0 && [0, 30, 59].includes(index) ? null : "approved";
      }
    }
    window.reviewFixture.update(model);
  });
  await scrollToRow(page, 30);
  await row(page, 30).click();
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await ready(page);
  await page.keyboard.press("a");
  await expect(page.getByRole("heading", { name: /Item 60$/ })).toBeVisible();
  await expect(row(page, 59)).toBeInViewport();
  await ready(page);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("heading", { name: /Item 31$/ })).toBeVisible();
  await expect(row(page, 30)).toBeInViewport();
});

test("a long name ends early in its row, and the rows do not overlap at browser zoom", async ({
  page,
}) => {
  const name =
    "Dialog with a long descriptive example name and multiple related interaction states";
  await page.evaluate((name) => {
    const model = window.reviewFixture.model();
    for (const item of model.items) {
      item.name = name;
    }
    window.reviewFixture.update(model);
    document.documentElement.style.zoom = "1.25";
  }, name);
  const first = row(page, 0);
  await expect(first).toBeVisible();
  const firstBounds = await first.boundingBox();
  const nextBounds = await row(page, 1).boundingBox();
  const label = await first.getByText(name, { exact: true }).boundingBox();
  if (!firstBounds || !nextBounds || !label) throw new Error("Expected two rows and a label.");
  expect(nextBounds.y).toBeGreaterThanOrEqual(firstBounds.y + firstBounds.height);
  expect(label.y + label.height).toBeLessThanOrEqual(firstBounds.y + firstBounds.height);
  expect(label.x + label.width).toBeLessThanOrEqual(firstBounds.x + firstBounds.width);
});

test("narrow layout keeps the list, the variants, and the image controls inside the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const show = page.getByRole("button", { name: "Show the list", exact: true });
  const hide = page.getByRole("button", { name: "Hide the list", exact: true });
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await show.click();
  // The list takes the place of the stage, and the focus follows.
  await expect(hide).toBeFocused();
  await expect(approve).toBeHidden();
  await expect(row(page, 0)).toBeVisible();
  await row(page, 0).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, 1)).toBeFocused();
  await expect(row(page, 1)).toBeInViewport();
  await hide.click();
  await expect(approve).toBeVisible();
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  // A choice in the list closes it too.
  await show.click();
  await row(page, 2).click();
  await expect(approve).toBeVisible();
  await expect(screenshotList(page)).toBeHidden();
  await expect(page.getByRole("heading", { name: "Item 3", exact: true })).toBeVisible();
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("the left bracket key does not hide the list of a wide page from a narrow one", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("[");
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(screenshotList(page)).toBeVisible();
  // On a wide page, the key hides it.
  await page.keyboard.press("[");
  await expect(screenshotList(page)).toBeHidden();
});

test("removing the full model leaves an empty list", async ({ page }) => {
  await row(page, 0).focus();
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    model.items = [];
    window.reviewFixture.update(model);
  });
  // A run with no screenshot has nothing to review: the result shows.
  await expect(page.getByRole("region", { name: "Nothing to review", exact: true })).toBeVisible();
  await expect(screenshotList(page).getByRole("status")).toHaveText("No screenshot changed");
});

import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { colorOf } from "./colors.ts";
import type {} from "./fixture-api.ts";
import { reviewBar, screenshotList, variantPicker } from "./review-page.ts";

// The layout of the review page: the list at the start side, and beside it one
// column with the name of the screenshot and its variants, the notices, the
// stage, and the bar.

async function open(page: Page) {
  await page.goto("/src/review/__tests__/index.html");
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  // The fixture has a label above the page, so the document scrolls by its
  // height. At the end of that scroll, the bar is where the page has it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
}

function stage(page: Page) {
  return page.getByRole("region", { name: "Selected variant", exact: true });
}

function workspace(page: Page) {
  return page.getByLabel("Review workspace", { exact: true });
}

/** The edges of an element, in whole pixels. */
async function box(locator: Locator) {
  const result = await locator.boundingBox();
  if (!result) throw new Error("Expected a box.");
  return {
    left: Math.round(result.x),
    right: Math.round(result.x + result.width),
    top: Math.round(result.y),
    bottom: Math.round(result.y + result.height),
    height: result.height,
  };
}

test("the variants, the stage, and the bar are one column beside the list, and the page does not scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const pageBox = await box(workspace(page));
  const headerBox = await box(page.getByRole("banner"));
  const listBox = await box(screenshotList(page));
  const variantsBox = await box(variantPicker(page));
  const stageBox = await box(stage(page));
  const barBox = await box(reviewBar(page));
  // The workspace has the height of the window. The fixture has a label
  // above it, so the document is that label taller.
  expect(Math.round(pageBox.height)).toBe(900);
  expect(listBox.top).toBeGreaterThanOrEqual(headerBox.bottom);
  expect(listBox.bottom).toBe(pageBox.bottom);
  // The column takes the width beside the list, with no gap.
  expect([stageBox.left, stageBox.right]).toEqual([listBox.right, pageBox.right]);
  expect([barBox.left, barBox.right]).toEqual([listBox.right, pageBox.right]);
  expect(variantsBox.top).toBeGreaterThanOrEqual(headerBox.bottom);
  expect(variantsBox.bottom).toBeLessThanOrEqual(stageBox.top);
  expect(stageBox.bottom).toBeLessThanOrEqual(barBox.top);
  expect(barBox.bottom).toBe(pageBox.bottom);
});

test("the picker is in the title row when it fits, and else in a row below the title and the steps", async ({
  page,
}) => {
  const getRows = async () => {
    const title = await box(page.getByRole("heading", { name: "Success dialog", exact: true }));
    const picker = await box(variantPicker(page));
    const step = await box(page.getByRole("button", { name: "Next screenshot", exact: true }));
    return { title, picker, step };
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const wide = await getRows();
  expect(wide.picker.top).toBeLessThan(wide.title.bottom);
  expect(wide.picker.right).toBeLessThanOrEqual(wide.step.left);
  // The list takes a part of this window, so the header is narrow.
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect
    .poll(async () => {
      const { title, picker } = await getRows();
      return picker.top >= title.bottom;
    })
    .toBe(true);
  const narrow = await getRows();
  expect(narrow.step.top).toBeLessThan(narrow.title.bottom);
  expect(narrow.picker.top).toBeGreaterThanOrEqual(narrow.step.bottom);
  // Without the list, the same window has room for one row.
  await page.keyboard.press("[");
  await expect(screenshotList(page)).toBeHidden();
  const closed = await getRows();
  expect(closed.picker.top).toBeLessThan(closed.title.bottom);
});

// The maintainer asked for one bar: the controls sit in the bottom row of the
// page, and the bar has no pill, no shadow, and no max width of its own.
for (const colorScheme of ["light", "dark"] as const) {
  test(`the bar has no surface of its own (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1600, height: 900 });
    await open(page);
    const bar = reviewBar(page);
    const style = await bar.evaluate((element) => {
      const { boxShadow, maxWidth, borderTopLeftRadius } = getComputedStyle(element);
      return { boxShadow, maxWidth, borderTopLeftRadius };
    });
    expect(style).toEqual({ boxShadow: "none", maxWidth: "none", borderTopLeftRadius: "0px" });
    // The color of the page shows through the row.
    const [, , , alpha] = await colorOf(bar, "backgroundColor");
    expect(alpha).toBe(0);
  });
}

test("the stage takes the height that is left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const tall = (await box(stage(page))).height;
  await page.setViewportSize({ width: 1440, height: 700 });
  await expect.poll(async () => (await box(stage(page))).height).toBeLessThan(tall - 150);
  expect(Math.round((await box(workspace(page))).height)).toBe(700);
  // A window that is too short for the controls scrolls, so the stage keeps
  // a height that shows an image.
  await page.setViewportSize({ width: 1440, height: 400 });
  await expect.poll(async () => (await box(stage(page))).height).toBeGreaterThan(150);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(400);
});

test("a phone has the pictures of the screenshots under the stage, and the page does not scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(screenshotList(page)).toBeHidden();
  const pageBox = await box(workspace(page));
  const variantsBox = await box(variantPicker(page));
  const stageBox = await box(stage(page));
  const barBox = await box(reviewBar(page));
  expect(Math.round(pageBox.height)).toBe(844);
  expect(variantsBox.bottom).toBeLessThanOrEqual(stageBox.top);
  expect([stageBox.left, stageBox.right]).toEqual([0, 390]);
  expect(barBox.bottom).toBe(pageBox.bottom);
  // The strip of pictures selects a screenshot, and it has its own scroll,
  // which brings the selected picture into view.
  const picture = page.locator('a[data-row="menu/open"]').filter({ visible: true });
  const pictureBox = await box(picture);
  expect(pictureBox.top).toBeGreaterThanOrEqual(stageBox.bottom);
  expect(pictureBox.bottom).toBeLessThanOrEqual(barBox.top);
  await picture.click();
  await expect(picture).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { name: "Open menu", exact: true })).toBeVisible();
  const last = page.locator('a[data-row="removed/open"]').filter({ visible: true });
  await last.click();
  await expect(last).toHaveAttribute("aria-current", "true");
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("the notice of a closed run is between the variants and the stage", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    model.archived = true;
    window.reviewFixture.update(model);
  });
  const notice = page.getByRole("status").filter({ hasText: "This run is read-only" });
  await expect(notice).toHaveText(
    "This run is read-onlyIt takes no more decisions. Its history stays here.",
  );
  const noticeBox = await box(notice);
  const stageBox = await box(stage(page));
  expect(noticeBox.top).toBeGreaterThanOrEqual((await box(variantPicker(page))).bottom);
  expect(noticeBox.bottom).toBeLessThanOrEqual(stageBox.top);
  expect(noticeBox.left).toBeGreaterThan((await box(screenshotList(page))).right);
  expect(stageBox.bottom).toBeLessThanOrEqual((await box(reviewBar(page))).top);
});

test("a run that is not ready says so in the place of the stage, over the bar", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    model.items = [];
    model.reviewReady = false;
    window.reviewFixture.update(model);
  });
  const heading = page.getByRole("heading", { name: "No screenshots yet", exact: true });
  await expect(heading).toBeVisible();
  await expect(stage(page)).toHaveCount(0);
  // The skip link of the page goes to the bar, so the bar stays.
  const barBox = await box(reviewBar(page));
  expect((await box(heading)).bottom).toBeLessThanOrEqual(barBox.top);
  expect(barBox.bottom).toBe((await box(workspace(page))).bottom);
});

test("a window that is too short for the stage scrolls to the bar, and the bar covers no image", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await open(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(360);
  await page.evaluate(() => window.scrollTo(0, 0));
  const approve = page.getByRole("button", { name: "Approve", exact: true });
  await approve.focus();
  await expect(approve).toBeInViewport({ ratio: 1 });
  const image = await box(page.getByRole("img", { name: /^Current: / }));
  expect(image.bottom).toBeLessThanOrEqual((await box(reviewBar(page))).top);
});

// The view controls of a narrow bar wrap, as in the lab, so each one is in
// the bar and in the window.
for (const colorScheme of ["light", "dark"] as const) {
  test(`each control of the bar is inside the bar at 390 px (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const bar = reviewBar(page);
    const barBox = await box(bar);
    const controls = await bar.getByRole("button").filter({ visible: true }).all();
    expect(controls.length).toBeGreaterThan(0);
    for (const control of controls) {
      const controlBox = await box(control);
      expect(controlBox.left).toBeGreaterThanOrEqual(barBox.left);
      expect(controlBox.right).toBeLessThanOrEqual(barBox.right);
    }
    await expect(bar.getByRole("button", { name: "Zoom in" })).toBeInViewport({ ratio: 1 });
  });
}

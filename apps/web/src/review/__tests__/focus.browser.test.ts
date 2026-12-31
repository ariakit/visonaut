import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type {} from "./fixture-api.ts";
import { screenshotList, selectedVariant, variantLinks } from "./review-page.ts";

async function ready(page: Page) {
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/src/review/__tests__/index.html");
  await ready(page);
});

test("the first Tab stop is the skip link to the decision bar, not the page root", async ({
  page,
}) => {
  const root = page.getByRole("group", { name: "Review workspace", exact: true });
  await expect(root).toHaveAttribute("tabindex", "-1");
  // The fixture has a text field before the page.
  await page.getByRole("textbox", { name: "Outside search" }).focus();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to review actions", exact: true });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Review actions", exact: true })).toBeFocused();
  // The skip link does not add an entry to the history.
  expect(await page.evaluate(() => location.hash)).toBe("");
  // The keys of the page work from the bar.
  await page.keyboard.press("ArrowRight");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Solid\./);
});

test("each Tab stop up to the decision bar is a control", async ({ page }) => {
  await page.getByRole("textbox", { name: "Outside search" }).focus();
  const stops: string[] = [];
  for (let index = 0; index < 40; index += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const active = document.activeElement;
      if (!active) return { tag: "", control: false, bar: false };
      const control = active.matches("a[href], button, input, [role=combobox], [role=tab]");
      const bar = active.closest('[aria-label="Review actions"]') != null;
      return { tag: active.tagName, control, bar };
    });
    if (stop.bar) break;
    if (!stop.control) {
      stops.push(stop.tag);
    }
  }
  expect(stops).toEqual([]);
});

// #519: the 7 variants and the boxes of the changed regions were one Tab
// stop each. Each group is one Tab stop now, and the arrow keys move inside.
test("the variants and the region boxes are one Tab stop each", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const diff = model.items[0]?.variants[0]?.diff;
    if (!diff) throw new Error("Expected a mask.");
    // Two small changes far apart, so the stage has two boxes.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect x="150" y="120" width="40" height="24" fill="#f33"/><rect x="320" y="250" width="125" height="35" fill="#f33"/></svg>`;
    diff.url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    window.reviewFixture.update(model);
  });
  await ready(page);
  const boxes = page.getByRole("button", { name: /^Changed region / });
  await expect(boxes).toHaveCount(2);
  await page.getByRole("textbox", { name: "Outside search" }).focus();
  const stops = { variants: 0, regions: 0 };
  for (let index = 0; index < 60; index += 1) {
    await page.keyboard.press("Tab");
    const stop = await page.evaluate(() => {
      const active = document.activeElement;
      return {
        variants: active?.closest('[aria-label="Variants"]') != null,
        regions: active?.getAttribute("aria-label")?.startsWith("Changed region ") === true,
        bar: active?.closest('[aria-label="Review actions"]') != null,
      };
    });
    if (stop.bar) break;
    if (stop.variants) stops.variants += 1;
    if (stop.regions) stops.regions += 1;
  }
  // Soft, so a failure names both counts.
  expect.soft(stops.variants).toBe(1);
  expect.soft(stops.regions).toBe(1);
  // The arrow keys move between the boxes, and do not change the variant.
  await boxes.first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(boxes.nth(1)).toBeFocused();
  // At the last box, the keys loop and do not reach the keys of the page.
  await page.keyboard.press("ArrowRight");
  await expect(boxes.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(boxes.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(boxes.nth(0)).toBeFocused();
  await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
  // With one box, the arrow keys do not reach the keys of the page either.
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const diff = model.items[0]?.variants[0]?.diff;
    if (!diff) throw new Error("Expected a mask.");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect x="150" y="120" width="40" height="24" fill="#f33"/></svg>`;
    diff.url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    window.reviewFixture.update(model);
  });
  await expect(boxes).toHaveCount(1);
  await boxes.first().focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(boxes.first()).toBeFocused();
  await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
  await expect(page.getByRole("heading", { name: /Success dialog$/ }).first()).toBeVisible();
  // The arrow keys on a variant select another one, and the focus follows.
  await variantLinks(page).nth(0).focus();
  await page.keyboard.press("ArrowRight");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Solid\./);
  await expect(variantLinks(page).nth(1)).toBeFocused();
  // A link is a Tab stop without a tabindex. The other variants have -1.
  await expect(variantLinks(page).nth(1)).not.toHaveAttribute("tabindex");
  await expect(variantLinks(page).nth(0)).toHaveAttribute("tabindex", "-1");
  // A held key does not repeat the selection.
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Dark\./);
  await expect(variantLinks(page).nth(2)).toBeFocused();
});

test("Home and End on a variant select the first and the last variant", async ({ page }) => {
  await variantLinks(page).nth(2).click();
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Dark\./);
  await variantLinks(page).nth(2).focus();
  await page.keyboard.press("End");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Wide\./);
  await expect(variantLinks(page).nth(6)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
  await expect(variantLinks(page).nth(0)).toBeFocused();
  // The memory of Up and Down holds the variant of Home and End.
  await page.keyboard.press("End");
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^Wide\./);
});

// The toolbar of a screenshot with many variants has its own scroll, so the
// stage keeps its room.
test("Home and End reach the ends of many variants, and only the toolbar scrolls", async ({
  page,
}) => {
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const item = model.items[0];
    const [source] = item?.variants ?? [];
    if (!item || !source) throw new Error("Expected a screenshot.");
    item.variants = Array.from({ length: 24 }, (_, index) => ({
      ...structuredClone(source),
      id: `row-many-${index}`,
      key: `dialog-with-a-long-descriptive-variant-name-${index}`,
      label: `Dialog with a long descriptive variant name ${index}`,
    }));
    window.reviewFixture.update(model);
  });
  const toolbar = page.getByRole("toolbar", { name: "Variants", exact: true });
  const variants = variantLinks(page);
  await expect(variants).toHaveCount(24);
  const [box, stage] = await Promise.all([
    toolbar.boundingBox(),
    page.getByRole("region", { name: "Selected variant", exact: true }).boundingBox(),
  ]);
  expect(box?.height).toBeLessThanOrEqual(112);
  expect(stage?.height).toBeGreaterThan(400);
  // The name on screen ends early, and the accessible name is complete.
  const first = variants.first();
  await expect(first).toHaveAccessibleName(
    "dialog-with-a-long-descriptive-variant-name-0. Needs review",
  );
  expect((await first.boundingBox())?.width).toBeLessThan(230);
  const scrollTop = () => toolbar.evaluate((element) => element.scrollTop);
  // The label of the fixture is above the page, so the page can scroll.
  await page.getByLabel("Review workspace", { exact: true }).focus();
  const pageScroll = await page.evaluate(() => window.scrollY);
  await first.focus();
  await page.keyboard.press("End");
  await expect(variants.nth(23)).toBeFocused();
  await expect(variants.nth(23)).toHaveAttribute("aria-current", "true");
  await expect(variants.nth(23)).toBeInViewport({ ratio: 1 });
  expect(await scrollTop()).toBeGreaterThan(0);
  await page.keyboard.press("Home");
  await expect(variants.nth(0)).toBeFocused();
  await expect(variants.nth(0)).toBeInViewport({ ratio: 1 });
  expect(await scrollTop()).toBe(0);
  // The keys of the page scroll it too, with the focus outside the toolbar.
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await expect(variants).toHaveCount(24);
  for (let index = 1; index < 24; index += 1) {
    await page.keyboard.press("ArrowRight");
    await expect(variants.nth(index)).toHaveAttribute("aria-current", "true");
  }
  await expect(variants.nth(23)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(pageScroll);
});

test("the shortcut switch and the sidebar stay as the reviewer left them after a reload", async ({
  page,
}) => {
  const approve = page.getByRole("button", { name: /^Approve$/ });
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  // The key hint is hidden from the name, so the test counts it.
  await expect(approve.locator("kbd")).toHaveCount(1);
  await expect(approve).toHaveAttribute("aria-keyshortcuts", "A");
  await expect(undo).toHaveAttribute("aria-keyshortcuts", "Meta+Z Control+Z");
  // The keyboard switch is in the dialog with the keys.
  const keys = page.getByRole("button", { name: "Keyboard shortcuts", exact: true });
  const shortcuts = page
    .getByRole("dialog", { name: "Keyboard shortcuts", exact: true })
    .getByRole("switch", { name: "Use shortcuts" });
  await keys.click();
  await expect(shortcuts).toBeChecked();
  await shortcuts.click();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);
  // The key hints hide while the switch is off, and no control names a key
  // that the page ignores.
  await expect(approve.locator("kbd")).toHaveCount(0);
  await expect(approve).not.toHaveAttribute("aria-keyshortcuts");
  await expect(undo).not.toHaveAttribute("aria-keyshortcuts");
  await expect(page.getByRole("button", { name: "Current", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide the list", exact: true }).click();
  await expect(screenshotList(page)).toBeHidden();
  await page.reload();
  await ready(page);
  await keys.click();
  await expect(shortcuts).not.toBeChecked();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toHaveCount(0);
  await expect(approve.locator("kbd")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show the list", exact: true })).toBeVisible();
  await expect(screenshotList(page)).toBeHidden();
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
});

// The placeholder is the only text that says what the field is for.
for (const colorScheme of ["light", "dark"] as const) {
  test(`the search placeholder has a contrast of 4.5 to 1 (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const contrast = await page
      .getByRole("searchbox", { name: "Search screenshots" })
      .evaluate((input) => {
        const context = document.createElement("canvas").getContext("2d");
        if (!context) throw new Error("Canvas unavailable");
        const paint = (color: string) => {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
          const [red = 0, green = 0, blue = 0] = Array.from(
            context.getImageData(0, 0, 1, 1).data,
            (channel) => {
              const value = channel / 255;
              return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
            },
          );
          return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        };
        // Each surface from the page to the field, and then the text on them.
        const surfaces: Element[] = [];
        for (let element: Element | null = input; element; element = element.parentElement) {
          surfaces.unshift(element);
        }
        let surface = 1;
        for (const element of surfaces) {
          surface = paint(getComputedStyle(element).backgroundColor);
        }
        const text = paint(getComputedStyle(input, "::placeholder").color);
        return (Math.max(surface, text) + 0.05) / (Math.min(surface, text) + 0.05);
      });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  });
}

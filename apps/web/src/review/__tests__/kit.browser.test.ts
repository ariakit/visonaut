import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { FixtureVariant } from "./kit-fixture.tsx";
import { openVariants, selectedVariant, variantLinks } from "./review-page.ts";

const fixture = "/src/review/__tests__/kit-fixture.html";

declare global {
  interface Window {
    /** The tooltip portals that were added to the page after the observer started. */
    addedTooltips: number;
  }
}

test("a screenshot with other variant keys adds no tooltip portal to the page", async ({
  page,
}) => {
  await page.goto(fixture);
  await openVariants(page);
  const links = variantLinks(page);
  await expect(links).toHaveCount(3);
  // A tooltip has a portal of its own only while it shows. The popup has one too.
  const portals = page
    .getByRole("tooltip")
    .locator("xpath=ancestor::*[starts-with(@id, 'portal/')][1]");
  await expect(portals).toHaveCount(0);
  await links.first().hover();
  await expect(page.getByRole("tooltip")).toHaveText(/first-a/);
  await expect(portals).toHaveCount(1);
  // The same node after the change shows that the same portal stays.
  await portals.evaluate((element) => element.setAttribute("data-kept", ""));
  await page.evaluate(() => {
    window.addedTooltips = 0;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[id^='portal/']")) {
            window.addedTooltips += 1;
          }
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.kitFixture.setVariants([{ key: "second-a" }, { key: "second-b" }, { key: "second-c" }]);
  });
  await expect(links.first()).toHaveAccessibleName("second-a. Needs review");
  // The tooltip stays open, with the name of the new variant.
  await expect(page.getByRole("tooltip")).toHaveText(/second-a/);
  expect(await page.evaluate(() => window.addedTooltips)).toBe(0);
  await expect(portals).toHaveCount(1);
  await expect(page.locator("[data-kept]")).toHaveCount(1);
});

const viewFixture = `${fixture}?part=view`;
const viewKey = "visonaut.review.view";

test("the stored view starts as the current image with the mask on and survives a reload", async ({
  page,
}) => {
  await page.goto(viewFixture);
  const view = page.getByRole("status");
  await expect(view).toHaveText("new mask");
  await page.getByRole("button", { name: "Side by side" }).click();
  await page.getByRole("button", { name: "Switch the mask" }).click();
  await expect(view).toHaveText("side no mask");
  expect(await page.evaluate((key) => localStorage.getItem(key), viewKey)).toBe(
    JSON.stringify({ mode: "side", mask: false }),
  );
  await page.reload();
  await expect(view).toHaveText("side no mask");
});

test("a stored value that the page cannot read falls back to the first view for that field", async ({
  page,
}) => {
  await page.goto(viewFixture);
  await page.evaluate((key) => localStorage.setItem(key, "not json"), viewKey);
  await page.reload();
  await expect(page.getByRole("status")).toHaveText("new mask");
  await page.evaluate(
    (key) => localStorage.setItem(key, JSON.stringify({ mode: "blink", mask: false })),
    viewKey,
  );
  await page.reload();
  // The mode `blink` is not one of the five modes, and the mask is kept.
  await expect(page.getByRole("status")).toHaveText("new no mask");
});

test("resetting the stored view forgets the mode and the mask", async ({ page }) => {
  await page.goto(viewFixture);
  await page.getByRole("button", { name: "Side by side" }).click();
  await page.getByRole("button", { name: "Switch the mask" }).click();
  await expect(page.getByRole("status")).toHaveText("side no mask");
  await page.getByRole("button", { name: "Reset the view" }).click();
  await expect(page.getByRole("status")).toHaveText("new mask");
  expect(await page.evaluate((key) => localStorage.getItem(key), viewKey)).toBeNull();
});

test("a variant links to its place, keeps the other search parameters, and selects on a plain click", async ({
  page,
}) => {
  await page.goto(fixture);
  await openVariants(page);
  const second = page.getByRole("link", { name: "first-b. Needs review", exact: true });
  await expect(second).toHaveAttribute(
    "href",
    "/?comparison=comparison-1&item=screenshot&variant=first-b",
  );
  await second.click();
  // The choice closes the popup.
  await expect(second).toHaveCount(0);
  await expect(selectedVariant(page)).toHaveAccessibleName("first-b. Needs review");
  // The page selects the variant, so the link starts no navigation.
  expect(await page.evaluate(() => window.kitRouter.state.location.search)).toEqual({
    comparison: "comparison-1",
  });
});

async function setVariants(page: Page, variants: FixtureVariant[]) {
  await page.evaluate((variants) => window.kitFixture.setVariants(variants), variants);
}

/** The labels of the open popup, and the names of its variants, in reading order. */
async function getPopup(page: Page) {
  const toolbar = page.getByRole("toolbar", { name: "Variants", exact: true });
  const names = await variantLinks(page).evaluateAll((links) =>
    links.map((link) => link.getAttribute("aria-label")),
  );
  return { labels: (await toolbar.innerText()).split("\n").filter(Boolean), names };
}

test("a row of variants has a column for each browser, light before dark, and the arrow keys follow the screen", async ({
  page,
}) => {
  await page.goto(fixture);
  await setVariants(page, [
    { key: "Chromium · Light" },
    { key: "Chromium · Dark", axes: { colorScheme: "dark" } },
    { key: "Firefox · Light", axes: { browser: "firefox" } },
    { key: "WebKit · Light", axes: { browser: "webkit" }, unchanged: true },
  ]);
  await openVariants(page);
  const names = [
    "Chromium, Light. Needs review",
    "Chromium, Dark. Needs review",
    "Firefox, Light. Needs review",
    "WebKit, Light. Unchanged",
  ];
  expect(await getPopup(page)).toEqual({ labels: ["Chromium", "Firefox", "WebKit"], names });
  for (const [index, name] of names.entries()) {
    if (index) await page.keyboard.press("ArrowRight");
    await expect(selectedVariant(page)).toHaveAccessibleName(name);
    await expect(variantLinks(page).nth(index)).toBeFocused();
  }
});

test("variants with other axes are a table, and Up and Down stay in the column", async ({
  page,
}) => {
  await page.goto(fixture);
  // Each variant has the light scheme: only the style of the preview differs.
  const cell = (browser: "chromium" | "firefox", viewport: string, style: string) => ({
    key: `${browser} · ${viewport} · ${style}`,
    axes: { browser, viewport, style },
  });
  await setVariants(page, [
    cell("chromium", "desktop", "light"),
    cell("chromium", "desktop", "dark"),
    cell("firefox", "desktop", "light"),
    cell("firefox", "desktop", "dark"),
    // Chromium has no tablet, so the column has a gap.
    cell("firefox", "tablet", "dark"),
    cell("chromium", "mobile", "dark"),
    cell("firefox", "mobile", "dark"),
  ]);
  await openVariants(page);
  const { labels } = await getPopup(page);
  expect(labels).toEqual(["Chromium", "Firefox", "Desktop", "Tablet", "Mobile"]);
  const links = variantLinks(page);
  await expect(links).toHaveCount(7);
  await page.keyboard.press("ArrowRight");
  await expect(links.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(links.nth(5)).toBeFocused();
  // The last row has nothing below it.
  await page.keyboard.press("ArrowDown");
  await expect(links.nth(5)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(links.nth(1)).toBeFocused();
  // A cell without the light variant gives its dark one.
  await page.keyboard.press("ArrowLeft");
  await expect(links.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(links.nth(5)).toBeFocused();
  // The number keys work in the popup too.
  await page.keyboard.press("4");
  await expect(links.nth(3)).toBeFocused();
  await expect(links.nth(3)).toHaveAttribute("aria-current", "true");
});

test("the steps beside the name select the variant before and after, and stop at the ends", async ({
  page,
}) => {
  await page.goto(fixture);
  const previous = page.getByRole("button", { name: "Previous variant", exact: true });
  const next = page.getByRole("button", { name: "Next variant", exact: true });
  const picker = selectedVariant(page);
  await expect(picker).toHaveAccessibleDescription("1 of 3");
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(picker).toHaveAccessibleName("first-b. Needs review");
  await expect(previous).toBeEnabled();
  await next.click();
  await expect(picker).toHaveAccessibleDescription("3 of 3");
  await expect(next).toBeDisabled();
  await previous.click();
  await expect(picker).toHaveAccessibleName("first-b. Needs review");
});

test("variants that the axes cannot tell apart show their names", async ({ page }) => {
  await page.goto(fixture);
  await openVariants(page);
  // The three variants of the fixture have the same axes.
  expect(await getPopup(page)).toEqual({
    labels: ["first-a", "first-b", "first-c"],
    names: ["first-a. Needs review", "first-b. Needs review", "first-c. Needs review"],
  });
});

// Chrome 159 and some older versions drop the hue of a mix with an OKLCH chroma
// of 0.02 or less. A newer browser keeps it, so this test reads the chroma.
for (const colorScheme of ["light", "dark"] as const) {
  test(`each tinted surface keeps its hue in an older Chrome, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.goto(`${fixture}?part=surfaces`);
    const surfaces = page.locator('[class*="ak-layer-mix"]');
    await expect(surfaces).toHaveCount(5);
    const colors = await surfaces.evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).backgroundColor),
    );
    for (const color of colors) {
      const [, chroma] = /^oklch\([\d.]+ ([\d.]+) /.exec(color) ?? [];
      expect(Number(chroma), color).toBeGreaterThan(0.02);
    }
  });
}

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { FixtureVariant } from "./kit-fixture.tsx";
import { selectedVariant, variantLinks } from "./review-page.ts";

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
  const links = variantLinks(page);
  await expect(links).toHaveCount(3);
  // A tooltip has a portal of its own, a direct child of the body, only while
  // it shows.
  const portals = page.locator("body > [id^='portal/']");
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
  await expect(page.locator("body > [data-kept]")).toHaveCount(1);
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
  const second = page.getByRole("link", { name: "first-b. Needs review", exact: true });
  await expect(second).toHaveAttribute(
    "href",
    "/?comparison=comparison-1&item=screenshot&variant=first-b",
  );
  await second.click();
  await expect(second).toHaveAttribute("aria-current", "true");
  await expect(selectedVariant(page)).toHaveCount(1);
  // The page selects the variant, so the link starts no navigation.
  expect(await page.evaluate(() => window.kitRouter.state.location.search)).toEqual({
    comparison: "comparison-1",
  });
});

async function setVariants(page: Page, variants: FixtureVariant[]) {
  await page.evaluate((variants) => window.kitFixture.setVariants(variants), variants);
}

/** The text of each row of the picker, and the names of its variants. */
function getRows(page: Page) {
  return page.getByRole("toolbar", { name: "Variants" }).evaluate((toolbar) =>
    Array.from(toolbar.children, (row) => ({
      text: row.textContent,
      variants: Array.from(row.querySelectorAll("a"), (link) => link.getAttribute("aria-label")),
    })),
  );
}

test("the variants have a row for each browser, light before dark, and the arrow keys follow the screen", async ({
  page,
}) => {
  await page.goto(fixture);
  await expect(variantLinks(page)).toHaveCount(3);
  await setVariants(page, [
    { key: "Chromium · Light" },
    { key: "Chromium · Dark", axes: { colorScheme: "dark" } },
    { key: "Firefox · Light", axes: { browser: "firefox" } },
    { key: "WebKit · Light", axes: { browser: "webkit" }, unchanged: true },
  ]);
  await expect(variantLinks(page)).toHaveCount(3);
  // A row with no change shows only while its variant is the selected one.
  const changed = [
    {
      text: "Chromium",
      variants: ["Chromium, Light. Needs review", "Chromium, Dark. Needs review"],
    },
    { text: "Firefox", variants: ["Firefox, Light. Needs review"] },
  ];
  expect(await getRows(page)).toEqual(changed);
  await selectedVariant(page).focus();
  for (const name of [
    "Chromium, Dark. Needs review",
    "Firefox, Light. Needs review",
    "WebKit, Light. Unchanged",
  ]) {
    await page.keyboard.press("ArrowRight");
    await expect(selectedVariant(page)).toHaveAccessibleName(name);
    await expect(selectedVariant(page)).toBeFocused();
  }
  expect(await getRows(page)).toEqual([
    ...changed,
    { text: "WebKit", variants: ["WebKit, Light. Unchanged"] },
  ]);
});

test("variants that the axes cannot tell apart show their names", async ({ page }) => {
  await page.goto(fixture);
  await expect(variantLinks(page)).toHaveCount(3);
  // The three variants of the fixture have the same axes.
  expect(await getRows(page)).toEqual([
    {
      text: "first-afirst-bfirst-c",
      variants: ["first-a. Needs review", "first-b. Needs review", "first-c. Needs review"],
    },
  ]);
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

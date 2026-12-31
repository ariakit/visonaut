import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

// Headless Chrome hides the scrollbars. A classic scrollbar takes its width
// from the page and not from the window, so this file shows them (audit
// decision D-RES-04).
test.use({
  launchOptions: [
    // The options of the config stay, such as the path of the browser.
    async ({ launchOptions }, use) => {
      await use({ ...launchOptions, ignoreDefaultArgs: ["--hide-scrollbars"] });
    },
    { scope: "worker" },
  ],
});

declare global {
  interface Window {
    layoutLoops: number;
  }
}

/** Waits for a number of animation frames. */
function frames(page: Page, count: number) {
  return page.evaluate(async (count) => {
    for (let index = 0; index < count; index += 1) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, count);
}

// From 1,024 to 1,038 px, a media query of the window says wide, and the page
// is narrower than 64rem: the band where a condition on the width of the page
// does not agree with the media query.
const widths = Array.from({ length: 15 }, (_, index) => 1024 + index);

for (const width of widths) {
  test(`with a classic scrollbar at ${width.toLocaleString("en-US")} px, the list opens and stays open`, async ({
    page,
  }) => {
    // Chrome reports a layout that changes back and forth in each frame as a
    // resize observer loop.
    await page.addInitScript(() => {
      window.layoutLoops = 0;
      window.addEventListener("error", (event) => {
        if (!String(event.message).includes("ResizeObserver loop")) return;
        window.layoutLoops += 1;
      });
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/src/review/__tests__/index.html");
    await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
    // A styled scrollbar is a classic one on each system.
    await page.addStyleTag({
      content: "html { overflow-y: scroll; } ::-webkit-scrollbar { width: 15px; }",
    });
    // A media query reads the window. The page has 15 px less, less than the
    // 64rem of a wide window.
    await expect
      .poll(() =>
        page.evaluate(() => ({ window: innerWidth, page: document.documentElement.clientWidth })),
      )
      .toEqual({ window: width, page: width - 15 });
    // The window is wide, so the page has the list at its side, and one button
    // for it. A narrow page has the list in the place of the stage.
    const list = page.getByRole("navigation", { name: "Screenshots" });
    const stage = page.getByRole("region", { name: "Selected variant", exact: true });
    const show = page.getByRole("button", { name: "Show the list", exact: true });
    const hide = page.getByRole("button", { name: "Hide the list", exact: true });
    await expect(list).toBeVisible();
    await hide.click();
    await expect(list).toBeHidden();
    await frames(page, 20);
    await expect(show).toBeVisible();
    await expect(list).toBeHidden();
    expect(await page.evaluate(() => window.layoutLoops)).toBe(0);
    await show.click();
    await expect(list).toBeVisible();
    await expect(list.locator("a[data-row]").first()).toBeVisible();
    await frames(page, 20);
    await expect(hide).toBeVisible();
    await expect(list).toBeVisible();
    await expect(stage).toBeVisible();
    expect(await page.evaluate(() => window.layoutLoops)).toBe(0);
  });
}

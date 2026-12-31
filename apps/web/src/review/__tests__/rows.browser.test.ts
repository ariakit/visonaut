import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { listDisplayScript } from "../../components/kit/list/list-display.ts";
import { compactReviewModel } from "../compact-model.ts";
import { colorOf } from "./colors.ts";
import type {} from "./fixture-api.ts";
import { fixtureModel } from "./fixture-model.ts";
import { openPopover } from "./popover.ts";
import {
  listRow,
  openVariants,
  screenshotList,
  selectedVariant,
  variantLinks,
} from "./review-page.ts";

const fixture = "/src/review/__tests__/route-fixture.html";

async function expectColoredText(
  page: Page,
  target: Locator,
  hue: "danger" | "warning" | "success",
) {
  const [red = 0, green = 0, blue = 0] = await colorOf(target);
  const body = await colorOf(page.locator("body"));
  // A color-named ink class matches no rule, so the text kept the body color.
  expect([red, green, blue]).not.toEqual(body.slice(0, 3));
  if (hue === "danger") {
    expect(red).toBeGreaterThan(green + 30);
    expect(red).toBeGreaterThan(blue + 30);
  } else if (hue === "warning") {
    expect(red).toBeGreaterThan(blue + 30);
    expect(green).toBeGreaterThan(blue + 30);
  } else {
    expect(green).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue);
  }
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    test("the sign-in error of the dashboard is not the body color", async ({ page }) => {
      // A later route runs first, so the specific route comes after the catch-all.
      await page.route("**/api/**", (route) =>
        route.fulfill({ status: 401, json: { error: { code: "sign_in_required" } } }),
      );
      await page.route("**/api/auth/sign-in/social", (route) =>
        route.fulfill({ status: 400, json: { code: "TEST", message: "Sign-in fixture" } }),
      );
      await page.goto(`${fixture}?entry=%2F`);
      await page.getByRole("button", { name: "Sign in with GitHub" }).click();
      const error = page.getByRole("alert");
      await expect(error).toHaveText("Sign-in could not start. Please try again.");
      await expectColoredText(page, error, "danger");
    });

    test("the sign-out error of the account menu is not the body color", async ({ page }) => {
      await page.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/api/auth/sign-out") {
          return route.fulfill({ status: 503, json: { code: "SERVICE_UNAVAILABLE" } });
        }
        if (path === "/api/runs") {
          return route.fulfill({
            json: {
              runs: [],
              actionable: [],
              project: { repository: "ariakit/ariakit", baselineRevision: 1 },
            },
          });
        }
        if (path === "/api/operations") {
          return route.fulfill({ json: { events: [], checkedAt: 1, hasMore: false } });
        }
        return route.fulfill({ status: 404, json: { error: { code: "not_found" } } });
      });
      await page.goto(`${fixture}?entry=%2F`);
      await openPopover(page.getByRole("button", { name: /^Account menu/ }));
      const menu = page.getByRole("menu", { name: "Account", exact: true });
      await menu.getByRole("menuitem", { name: "Sign out", exact: true }).click();
      const error = menu.getByRole("alert");
      await expect(error).toHaveText("Sign-out failed. Please try again.");
      await expectColoredText(page, error, "danger");
    });

    test("the icon of a run list that cannot load is danger colored", async ({ page }) => {
      await page.route("**/api/**", (route) => route.fulfill({ status: 500, json: {} }));
      await page.goto(`${fixture}?entry=%2F`);
      await expect(page.getByRole("alert")).toContainText("The runs did not load");
      const icon = page.getByRole("main").locator("svg").first();
      await expectColoredText(page, icon, "danger");
    });

    test("the icon of a finished review queue is success colored", async ({ page }) => {
      await page.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/api/runs") {
          return route.fulfill({
            json: {
              runs: [],
              actionable: [],
              project: { repository: "ariakit/ariakit", baselineRevision: 1 },
            },
          });
        }
        return route.fulfill({ json: { events: [], checkedAt: 1, hasMore: false } });
      });
      await page.goto(`${fixture}?entry=%2F`);
      await expect(page.getByRole("heading", { name: "Everything is reviewed" })).toBeVisible();
      const icon = page.getByRole("main").locator("svg").first();
      await expectColoredText(page, icon, "success");
    });

    test("the icon of a status that cannot load is danger colored", async ({ page }) => {
      await page.route("**/api/operations", (route) => route.fulfill({ status: 500, json: {} }));
      await page.goto(`${fixture}?entry=%2Fstatus`);
      await expect(page.getByRole("alert")).toContainText("The status did not load");
      const icon = page.getByRole("main").locator("svg").first();
      await expectColoredText(page, icon, "danger");
    });
  });
}

test("only the selected variant has a fill, and the fill is a rounded square", async ({ page }) => {
  await page.goto("/src/review/__tests__/index.html");
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  /** The names of the variants with a fill of their own. */
  const filled = async () => {
    const names: Array<string | null> = [];
    for (const link of await variantLinks(page).all()) {
      const [, , , alpha = 0] = await colorOf(link, "backgroundColor");
      if (alpha > 0) {
        names.push(await link.getAttribute("aria-label"));
      }
    }
    return names;
  };
  await openVariants(page);
  expect(await filled()).toEqual(["React. Needs review"]);
  const { height, radius } = await variantLinks(page)
    .first()
    .evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      radius: Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
    }));
  expect(radius).toBeGreaterThan(0);
  expect(radius).toBeLessThan(height / 2);
  await variantLinks(page).filter({ hasText: "Dark" }).click();
  await expect(selectedVariant(page)).toHaveAccessibleName("Dark. Needs review");
  await openVariants(page);
  await page.mouse.move(0, 0);
  await expect.poll(filled).toEqual(["Dark. Needs review"]);
});

async function expectPill(locator: Locator) {
  await expect(locator).toBeVisible();
  const { height, radius } = await locator.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    radius: Number.parseFloat(getComputedStyle(element).borderTopLeftRadius),
  }));
  expect(radius).toBeGreaterThanOrEqual(height / 2);
}

// A guard, not a regression proof: the unforced radius of this badge is also
// large, so this test passes without `$forceRounded` today. The run header has
// no alert count, so the count is checked on the Queue.
test("the alert count stays fully rounded", async ({ page }) => {
  await page.route("**/api/runs", (route) =>
    route.fulfill({
      json: {
        runs: [],
        actionable: [],
        project: { repository: "ariakit/ariakit", baselineRevision: 1 },
        alertCount: 3,
      },
    }),
  );
  await page.goto("/src/review/__tests__/route-fixture.html?entry=%2F");
  await expectPill(page.getByRole("link", { name: "Status" }).getByLabel("3 open alerts"));
});

// The browser keeps the style of the rows and the open list. A script in the
// head of the run page reads both before the first paint, so that the loading
// shape of the server has them too.
/**
 * Opens the run page with the script in the head of its document, as the
 * server sends it. The run loads when the test calls the result.
 */
async function openRunWithHeldModel(page: Page) {
  await page.route(`**${fixture}`, async (route) => {
    const response = await route.fetch();
    const document = await response.text();
    await route.fulfill({
      response,
      body: document.replace("<head>", `<head><script>${listDisplayScript}</script>`),
    });
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/runs/run-42*", async (route) => {
    await held;
    await route.fulfill({ json: compactReviewModel(fixtureModel()) });
  });
  await page.goto(fixture);
  await expect(page.getByRole("heading", { name: "Loading the run" })).toBeAttached();
  return release;
}

/** The part of the loading shape that shows for a style of the rows. */
function rowShape(page: Page, style: "pictures" | "gallery" | "names") {
  const selectors = {
    pictures: String.raw`.rows-gallery\:hidden.rows-names\:hidden`,
    gallery: String.raw`.rows-gallery\:grid`,
    names: String.raw`.rows-names\:grid`,
  };
  return page.getByRole("main").locator(selectors[style]);
}

test("the browser keeps the style of the rows, and the loading shape has the same style", async ({
  page,
}) => {
  const ready = async () => {
    await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  };
  const row = listRow(page, "dialog/open");
  const release = await openRunWithHeldModel(page);
  // Pictures and facts are the style of a browser with no stored value.
  await expect(rowShape(page, "pictures")).toBeVisible();
  await expect(rowShape(page, "gallery")).toBeHidden();
  await expect(rowShape(page, "names")).toBeHidden();
  release();
  await ready();
  // The root route puts the script in the head of each document.
  const headScripts = await page.evaluate(() =>
    window.fixtureRouter.state.matches.flatMap((match) =>
      (match.headScripts ?? []).map((script) => script?.children),
    ),
  );
  expect(headScripts).toContain(listDisplayScript);
  const pictureWidth = async () => (await row.locator("img").first().boundingBox())?.width ?? 0;
  const facts = row.getByText("dialog · 0.05%", { exact: true });
  await expect(facts).toBeVisible();
  const smallPicture = await pictureWidth();
  expect(smallPicture).toBeGreaterThan(0);
  const choose = async (label: string) => {
    await openPopover(page.getByRole("button", { name: /^Display: / }));
    await page.getByRole("menuitemradio", { name: label, exact: true }).click();
    await expect(
      page.getByRole("button", { name: `Display: ${label}`, exact: true }),
    ).toBeVisible();
  };
  await choose("Large pictures");
  await expect(facts).toHaveCount(0);
  expect(await pictureWidth()).toBeGreaterThan(smallPicture * 2);
  await choose("Names only");
  await expect(row).toBeVisible();
  await expect(row.locator("img")).toHaveCount(0);
  await expect(row.getByText("Success dialog", { exact: true })).toBeVisible();

  await page.unrouteAll();
  const releaseAgain = await openRunWithHeldModel(page);
  await expect(rowShape(page, "names")).toBeVisible();
  await expect(rowShape(page, "pictures")).toBeHidden();
  releaseAgain();
  await ready();
  await expect(row).toBeVisible();
  await expect(row.locator("img")).toHaveCount(0);
  await openPopover(page.getByRole("button", { name: "Display: Names only", exact: true }));
  await expect(page.getByRole("menuitemradio", { checked: true })).toHaveText("Names only");
});

test("a hidden list stays hidden after a reload, also in the loading shape", async ({ page }) => {
  const release = await openRunWithHeldModel(page);
  await expect(rowShape(page, "pictures")).toBeVisible();
  release();
  await page.getByRole("button", { name: "Hide the list", exact: true }).click();
  await expect(screenshotList(page)).toBeHidden();
  await page.unrouteAll();
  const releaseAgain = await openRunWithHeldModel(page);
  await expect(rowShape(page, "pictures")).toBeHidden();
  releaseAgain();
  await expect(page.getByRole("button", { name: "Show the list", exact: true })).toBeVisible();
  await expect(screenshotList(page)).toBeHidden();
});

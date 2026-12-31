import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { colorOf } from "./colors.ts";
import type {} from "./fixture-api.ts";

const fixture = "/src/review/__tests__/route-fixture.html";
// The brand color with the layer offset that Ariakit UI gives a colored bevel.
const brand = [0, 104, 184];
const white = [255, 255, 255];

async function signedOut(page: Page, status: 401 | 403) {
  await page.route("**/api/**", (route) =>
    route.fulfill({ status, json: { error: { code: "sign_in_required" } } }),
  );
}

const schemes = ["light", "dark"] as const;

for (const scheme of schemes) {
  test.describe(`${scheme} scheme`, () => {
    test.use({ colorScheme: scheme });

    // One sign-in page and one no access page serve each page of the app.
    for (const path of ["/", "/pulls/7", "/runs/run-42"]) {
      test(`the sign-in button of ${path} is the brand color`, async ({ page }) => {
        await signedOut(page, 401);
        await page.goto(`${fixture}?entry=${encodeURIComponent(path)}`);
        const button = page.getByRole("button", { name: "Sign in with GitHub" });
        await expect(button).toBeVisible();
        expect(await colorOf(button, "backgroundColor")).toEqual([...brand, 255]);
        expect(await colorOf(button.getByText("Sign in with GitHub"), "color")).toEqual([
          ...white,
          255,
        ]);
      });

      test(`the account button of ${path} without access is the brand color`, async ({ page }) => {
        await signedOut(page, 403);
        await page.goto(`${fixture}?entry=${encodeURIComponent(path)}`);
        const button = page.getByRole("button", { name: "Use another account" });
        await expect(button).toBeVisible();
        expect(await colorOf(button, "backgroundColor")).toEqual([...brand, 255]);
        expect(await colorOf(button.getByText("Use another account"), "color")).toEqual([
          ...white,
          255,
        ]);
      });
    }

    test("the review link of a ready run is the brand color", async ({ page }) => {
      await page.route("**/api/runs", (route) =>
        route.fulfill({
          json: {
            runs: [],
            actionable: [
              {
                id: "pending-run",
                kind: "pull_request",
                testedSha: "0123456789abcdef",
                state: "needs-review",
                attempt: 1,
                createdAt: Date.parse("2026-01-01"),
                pullRequestNumber: 104,
                title: "Dialog focus styles",
                pending: 3,
                rejected: 0,
              },
            ],
            project: { repository: "ariakit/ariakit", baselineRevision: 3 },
          },
        }),
      );
      await page.route("**/api/operations", (route) =>
        route.fulfill({ json: { events: [], checkedAt: 1, hasMore: false } }),
      );
      await page.goto(`${fixture}?entry=%2F`);
      const link = page.getByRole("link", { name: "Review 3 changes", exact: true });
      await expect(link).toBeVisible();
      expect(await colorOf(link, "backgroundColor")).toEqual([...brand, 255]);
      expect(await colorOf(link.getByText("Review 3 changes"), "color")).toEqual([...white, 255]);
    });
  });
}

// A notice is a surface: it paints a background that is not the page color.
async function expectSurface(page: Page, notice: Locator, tone: "neutral" | "warning") {
  await expect(notice).toBeVisible();
  const surface = await colorOf(notice, "backgroundColor");
  const canvas = await colorOf(page.locator("body"), "backgroundColor");
  expect(surface[3]).toBe(255);
  expect(surface).not.toEqual(canvas);
  const [red = 0, green = 0, blue = 0] = surface;
  if (tone === "warning") {
    // A warning is yellow: the red and the green channel lead the blue one.
    expect(Math.min(red, green)).toBeGreaterThan(blue);
  } else {
    expect(Math.max(red, green, blue) - Math.min(red, green, blue)).toBeLessThan(16);
  }
  // The text stays readable on the surface (WCAG AA for body text).
  const text = await colorOf(notice, "color");
  // The contrast below ignores alpha, so the text must be opaque.
  expect(text[3]).toBe(255);
  expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
}

function luminance([red = 0, green = 0, blue = 0]: number[]) {
  const [r = 0, g = 0, b = 0] = [red, green, blue].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first: number[], second: number[]) {
  const [light = 0, dark = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

for (const scheme of schemes) {
  test.describe(`${scheme} scheme notices`, () => {
    test.use({ colorScheme: scheme });

    test.beforeEach(async ({ page }) => {
      await page.goto("/src/review/__tests__/index.html");
      await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
    });

    test("the error of a run is a warning surface", async ({ page }) => {
      await page.evaluate(() => {
        const model = window.reviewFixture.model();
        model.run.error = "The comparison cannot use these stored images.";
        window.reviewFixture.update(model);
      });
      const notice = page.getByRole("alert").filter({ hasText: "cannot use these stored images" });
      await expectSurface(page, notice, "warning");
    });

    test("the notice of a closed run is a neutral surface", async ({ page }) => {
      await page.evaluate(() => {
        const model = window.reviewFixture.model();
        model.archived = true;
        model.reviewReady = false;
        model.readOnlyReason =
          "This closed run is read-only. Its review history remains available.";
        window.reviewFixture.update(model);
      });
      const notice = page.getByRole("status").filter({ hasText: "closed run is read-only" });
      await expectSurface(page, notice, "neutral");
    });

    test("the notice of a run that still compares is a neutral surface", async ({ page }) => {
      await page.evaluate(() => {
        const model = window.reviewFixture.model();
        model.reviewReady = false;
        window.reviewFixture.update(model);
      });
      const notice = page
        .getByRole("status")
        .filter({ hasText: "You can decide when each comparison is ready." });
      await expectSurface(page, notice, "neutral");
    });
  });
}

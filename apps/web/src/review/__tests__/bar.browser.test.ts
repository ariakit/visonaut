import { expect, test } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { compactReviewModel } from "../compact-model.ts";
import { colorOf } from "./colors.ts";
import type {} from "./fixture-api.ts";
import { fixtureModel } from "./fixture-model.ts";
import { openPopover } from "./popover.ts";
import {
  chooseDecision,
  decisionArrow,
  reviewBar,
  screenshotList,
  selectedVariant,
  statusLine,
} from "./review-page.ts";

// The decision bar with one status line (#275, step 1).

async function open(page: Page) {
  await page.goto("/src/review/__tests__/index.html");
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  // A font that loads later changes the width of a label.
  await page.evaluate(() => document.fonts.ready);
  await page.getByLabel("Review workspace", { exact: true }).focus();
}

function approveButton(page: Page) {
  return page.getByRole("button", { name: "Approve", exact: true });
}

function undoButton(page: Page) {
  return page.getByRole("button", { name: "Undo", exact: true });
}

async function visibleBox(locator: Locator) {
  const value = await locator.boundingBox();
  if (!value) throw new Error("The element has no box.");
  return value;
}

function box(page: Page) {
  return visibleBox(approveButton(page));
}

for (const [width, height] of [
  [1280, 800],
  [390, 844],
] as const) {
  test(`at ${width} px, Approve keeps its place when the first status line shows`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(statusLine(page)).toHaveText("");
    const before = await box(page);
    // The save waits, so the first text is the save state.
    await page.evaluate(() => window.reviewFixture.setBehavior("delay"));
    await page.keyboard.press("a");
    await expect(statusLine(page)).toHaveText("Saving…");
    // The decision selects the next variant: measure after its images are on
    // screen.
    await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
    expect(await box(page)).toEqual(before);
    await page.evaluate(() => window.reviewFixture.resolve());
    await expect(statusLine(page)).toHaveText("Saved. 1 variant approved.");
    expect(await box(page)).toEqual(before);
    // The whole text is on screen, beside the controls or above them.
    const line = await visibleBox(statusLine(page));
    expect(
      await statusLine(page).evaluate((element) => element.scrollHeight - element.clientHeight),
    ).toBe(0);
    const undo = await visibleBox(undoButton(page));
    const above = line.y + line.height <= undo.y;
    const beside = line.x + line.width <= undo.x;
    expect(above || beside).toBe(true);
  });
}

test("a refused Shift+X prints its reason in the visible status line", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const variants = model.items[0]?.variants.slice(0, 2) ?? [];
    if (variants.length < 2) throw new Error("Missing the second variant.");
    for (const variant of variants) {
      variant.rejectDisabledReason = "This acceptance is protected.";
    }
    window.reviewFixture.update(model);
  });
  // The selected variant is protected too, so a disabled Reject shows that
  // the page has the new model before the key.
  await expect(page.getByRole("button", { name: "Reject", exact: true })).toBeDisabled();
  await page.keyboard.press("Shift+X");
  const line = statusLine(page);
  await expect(line).toHaveText(
    "This acceptance is protected. No variants were changed. Select an eligible variant and review it individually.",
  );
  // The text is on screen, not in a live region of 1 by 1 px.
  await expect(line).toBeVisible();
  const size = await line.boundingBox();
  expect(size?.width).toBeGreaterThan(100);
  expect(size?.height).toBeGreaterThan(10);
  await expect(line).toHaveAttribute("role", "status");
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(0);
  // The refusal is about the protected variant: it goes with a move to
  // another variant, and it does not come back after a return.
  await page.keyboard.press("ArrowRight");
  await expect(line).toHaveText("");
  await page.keyboard.press("ArrowLeft");
  await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
  await expect(line).toHaveText("");
});

// The whole screenshot (#275, step 2): the key and the menu item save at once,
// with no dialog.
for (const path of ["Shift+A", "menu item"] as const) {
  test(`${path} saves the whole screenshot at once, and one Undo reverses it`, async ({ page }) => {
    await open(page);
    const targets = ["React", "Solid", "Dark", "Contrast", "Firefox", "WebKit", "Wide"];
    if (path === "Shift+A") {
      await page.keyboard.press("Shift+A");
    } else {
      await chooseDecision(page, "Approve", "Approve the screenshot, 7 variants");
    }
    await expect(statusLine(page)).toHaveText("Saved. 7 variants approved.");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await page.evaluate(() => window.reviewFixture.calls)).toMatchObject([
      {
        wholeItemKey: "dialog/open",
        verdict: "approved",
        targets: targets.map((key) => ({ id: `row-${key}` })),
      },
    ]);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(statusLine(page)).toHaveText(
      "Undo saved. The original selection and verdicts were restored.",
    );
    await expect(selectedVariant(page)).toHaveAccessibleName(/^React\./);
    for (const key of targets) {
      await expect(
        page.getByRole("link", { name: new RegExp(`^${key}\\. Needs review`) }),
      ).toBeVisible();
    }
    // One command, and one Undo of it.
    const calls = await page.evaluate(() => window.reviewFixture.calls);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ commandId: calls[0]?.commandId });
  });
}

test("a decision key while the images load prints why nothing changed, until they are on screen", async ({
  page,
}) => {
  await open(page);
  // The reference of the second variant waits until the test releases it.
  let release: (() => void) | undefined;
  await page.route("**/slow-bar.svg", async (route) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"/>',
    });
  });
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const reference = model.items[0]?.variants[1]?.reference;
    if (!reference) throw new Error("Missing the second reference.");
    reference.url = "/slow-bar.svg";
    window.reviewFixture.update(model);
  });
  await page.keyboard.press("ArrowRight");
  await expect(page.locator('[data-evidence="loading"]')).toBeVisible();
  // The request of the slow reference shows that the stage has the new model.
  await expect.poll(() => release !== undefined).toBe(true);
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText("Nothing changed. The images are not on screen yet.");
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(0);
  release?.();
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  await expect(statusLine(page)).toHaveText("");
});

test("an approval of the whole screenshot keeps a copied approval and counts the others", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const copied = model.items[0]?.variants[0];
    if (!copied) throw new Error("Missing the first variant.");
    Object.assign(copied, {
      verdict: "approved",
      source: "human",
      revision: 1,
      reviewer: "Aiko Tanaka",
      copiedFrom: { runId: "run-7", pullRequestNumber: 7999 },
    });
    window.reviewFixture.update(model);
  });
  // A copy has the mark of an automatic approval, and the details name the
  // pull request and link the run where a person approved it.
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Auto-approved");
  await openPopover(page.getByRole("button", { name: "Capture details", exact: true }));
  const details = page.getByRole("dialog", { name: "Capture details", exact: true });
  await expect(details).toContainText("Approved by Aiko Tanaka, copied from #7999");
  await expect(details.getByRole("link", { name: "#7999", exact: true })).toHaveAttribute(
    "href",
    "/runs/run-7",
  );
  await page.keyboard.press("Escape");
  await expect(details).toHaveCount(0);
  await page.getByLabel("Review workspace", { exact: true }).focus();
  await page.keyboard.press("Shift+A");
  await expect(statusLine(page)).toHaveText("Saved. 6 variants approved.");
  expect(
    await page.evaluate(() => window.reviewFixture.model().items[0]?.variants[0]?.copiedFrom),
  ).toEqual({ runId: "run-7", pullRequestNumber: 7999 });
});

test("an approval of a whole screenshot whose variants are each approved saves nothing", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    for (const variant of model.items[0]?.variants ?? []) {
      Object.assign(variant, { verdict: "approved", source: "automatic", revision: 1 });
    }
    window.reviewFixture.update(model);
  });
  await expect(selectedVariant(page)).toHaveAccessibleName("React. Auto-approved");
  await page.keyboard.press("Shift+A");
  await expect(statusLine(page)).toHaveText(
    "Nothing changed. Each variant of this screenshot is approved.",
  );
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(0);
});

test("a decision key on a variant with no change prints why nothing changed", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const item = model.items[0];
    if (!item) throw new Error("Missing the first screenshot.");
    // Each variant of the screenshot is unchanged: nothing to decide.
    for (const variant of item.variants) {
      variant.kind = "unchanged";
    }
    window.reviewFixture.update(model);
  });
  // An unchanged variant has a disabled Approve: the page has the new model.
  await expect(approveButton(page)).toBeDisabled();
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText(
    "Nothing changed. This variant has no change to review.",
  );
  await page.keyboard.press("Shift+A");
  await expect(statusLine(page)).toHaveText(
    "Nothing changed. This screenshot has no change to review.",
  );
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(0);
});

// The rule D-PRE-07 "the states of the bar": a conflict keeps the controls,
// and a failed save takes the bar over. The live region is one element in
// each state, so that a screen reader hears each text.
test("a conflict keeps the controls under its message, and a failed save has only its recovery buttons", async ({
  page,
}) => {
  await open(page);
  const line = statusLine(page);
  const liveRegion = await line.elementHandle();
  const isSameRegion = () => line.evaluate((element, first) => element === first, liveRegion);
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  const before = await box(page);
  await page.evaluate(() => window.reviewFixture.setBehavior("other-conflict"));
  await page.keyboard.press("a");
  await expect(line).toHaveText(
    "Conflict. Kenji Mori rejected this variant. Your approval was not saved.",
  );
  await expect(line).toHaveAttribute("role", "alert");
  // The mark of the message has the color of a warning.
  const [red = 0, , blue = 0] = await colorOf(line.locator("xpath=..").locator("svg"));
  expect(red).toBeGreaterThan(blue + 30);
  // The message has a row of its own, so each control keeps its place.
  await expect(approveButton(page)).toBeEnabled();
  await expect(zoomIn).toBeVisible();
  expect(await box(page)).toEqual(before);
  const refresh = page.getByRole("button", { name: "Refresh current state", exact: true });
  const refreshBox = await visibleBox(refresh);
  expect(refreshBox.y + refreshBox.height).toBeLessThanOrEqual(before.y);
  expect(await isSameRegion()).toBe(true);

  await page.evaluate(() => window.reviewFixture.setBehavior("offline"));
  await page.keyboard.press("a");
  await expect(line).toHaveText("Not saved. Connection lost.");
  await expect(reviewBar(page).getByRole("button")).toHaveText([
    "Retry same command",
    "Refresh current state",
  ]);
  expect(await isSameRegion()).toBe(true);
  // The controls come back with the save.
  await page.evaluate(() => window.reviewFixture.setBehavior("normal"));
  await page.getByRole("button", { name: "Retry same command", exact: true }).click();
  await expect(line).toHaveText("Saved. 1 variant approved.");
  await expect(zoomIn).toBeVisible();
  expect(await box(page)).toEqual(before);
  expect(await isSameRegion()).toBe(true);
});

test("a disabled Approve loses its brand fill", async ({ page }) => {
  await open(page);
  const approve = approveButton(page);
  await expect(approve).toBeEnabled();
  const brand = await colorOf(approve, "backgroundColor");
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const variant = model.items[0]?.variants[0];
    if (!variant) throw new Error("Missing the first variant.");
    variant.approveDisabledReason = "This rejection is protected.";
    window.reviewFixture.update(model);
  });
  await expect(approve).toBeDisabled();
  // The fill fades into the bar, so the button does not look active.
  const surface = await colorOf(page.locator("body"), "backgroundColor");
  const distance = (color: number[]) =>
    Math.hypot(...color.slice(0, 3).map((channel, index) => channel - (surface[index] ?? 0)));
  await expect
    .poll(async () => distance(await colorOf(approve, "backgroundColor")))
    .toBeLessThan(distance(brand) / 3);
});

test("a read-only run keeps the view controls and has no control for a decision", async ({
  page,
}) => {
  await open(page);
  const decisions = [
    undoButton(page),
    page.getByRole("button", { name: "Reject", exact: true }),
    decisionArrow(page, "Reject"),
    approveButton(page),
    decisionArrow(page, "Approve"),
  ];
  for (const decision of decisions) {
    await expect(decision).toBeVisible();
  }
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    model.archived = true;
    window.reviewFixture.update(model);
  });
  await expect(page.getByRole("status").filter({ hasText: "This run is read-only" })).toBeVisible();
  for (const decision of decisions) {
    await expect(decision).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toBeVisible();
  // A decision key says why it does nothing.
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText("Nothing changed. This run is read-only.");
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(0);
});

/**
 * The colors of the pixels in a row across the edge between two buttons that
 * touch, from 6 px before the edge to 6 px after it.
 */
async function pixelsAcrossEdge(page: Page, end: Locator, height: number) {
  const box = await visibleBox(end);
  const image = await page.screenshot({
    clip: {
      x: Math.round(box.x) - 6,
      y: Math.round(box.y + box.height * height),
      width: 12,
      height: 1,
    },
  });
  return page.evaluate(async (data) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${data}`;
    await picture.decode();
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(picture, 0, 0);
    return Array.from({ length: picture.width }, (_, x) =>
      Array.from(context.getImageData(x, 0, 1, 1).data).join(" "),
    );
  }, image.toString("base64"));
}

for (const { verb, items } of [
  {
    verb: "Approve",
    items: [
      "Approve this variant",
      "Approve the screenshot, 7 variants",
      "Approve the rest of the run, 9 changes…",
    ],
  },
  { verb: "Reject", items: ["Reject this variant", "Reject the screenshot, 7 variants"] },
] as const) {
  test(`the arrow of ${verb} has the decisions of the verb, and a line separates it from the button`, async ({
    page,
  }) => {
    await open(page);
    const button = page.getByRole("button", { name: verb, exact: true });
    const arrow = decisionArrow(page, verb);
    // Only the line is between the two halves, and none of them covers it.
    const buttonBox = await visibleBox(button);
    const gap = (await visibleBox(arrow)).x - (buttonBox.x + buttonBox.width);
    expect(gap).toBeLessThanOrEqual(1);
    for (const height of [0.1, 0.5, 0.9]) {
      const pixels = await pixelsAcrossEdge(page, arrow, height);
      const surface = pixels[0];
      expect(pixels.at(-1)).toBe(surface);
      expect(pixels.filter((pixel) => pixel !== surface).length).toBeGreaterThan(0);
    }
    await openPopover(arrow);
    const menu = page.getByRole("menu", { name: `${verb} more`, exact: true });
    const names = await menu
      .getByRole("menuitem")
      .evaluateAll((elements) => elements.map((element) => element.textContent));
    // A key follows the name of an item, and the approval of the run has none.
    const key = verb === "Approve" ? "A" : "X";
    expect(names).toEqual(items.map((item, index) => `${item}${[key, `⇧${key}`, ""][index]}`));
  });
}

test("the first item of each arrow decides for the selected variant only", async ({ page }) => {
  await open(page);
  await chooseDecision(page, "Reject", "Reject this variant");
  await expect(statusLine(page)).toHaveText("Saved. 1 variant rejected.");
  await chooseDecision(page, "Approve", "Approve this variant");
  await expect(statusLine(page)).toHaveText("Saved. 1 variant approved.");
  // The menu goes, and the page has its keys again.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.keyboard.press("a");
  await expect(page.getByRole("link", { name: "Dark. Approved", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.reviewFixture.calls)).toMatchObject([
    { verdict: "rejected", targets: [{ id: "row-React" }] },
    { verdict: "approved", targets: [{ id: "row-Solid" }] },
    { verdict: "approved", targets: [{ id: "row-Dark" }] },
  ]);
});

test("a recovery button is outside the live region, and the focus returns to the page after it", async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => window.reviewFixture.setBehavior("offline"));
  await page.keyboard.press("a");
  const line = statusLine(page);
  await expect(line).toHaveAttribute("role", "alert");
  await expect(line).toContainText("Not saved.");
  const retry = page.getByRole("button", { name: "Retry same command", exact: true });
  await expect(retry).toBeVisible();
  await expect(line.getByRole("button")).toHaveCount(0);
  // A refused key adds its reason and keeps the cause of the failure.
  await page.keyboard.press("x");
  await expect(line).toHaveText(
    "Not saved. Connection lost. Resolve the unsaved command before saving another review.",
  );
  await expect(line).toHaveAttribute("role", "alert");
  // Refresh current state moves no focus of its own: the bar gives it back to
  // the page. The read fails offline, so the command still waits.
  await page.getByRole("button", { name: "Refresh current state", exact: true }).click();
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  await expect(retry).toBeVisible();
  await page.evaluate(() => window.reviewFixture.setBehavior("normal"));
  await retry.click();
  await expect(line).toHaveText("Saved. 1 variant approved.");
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
});

test("a failed Undo gives the focus to the page when the bar shows its recovery", async ({
  page,
}) => {
  await open(page);
  await approveButton(page).click();
  const line = statusLine(page);
  await expect(line).toHaveText("Saved. 1 variant approved.");
  await page.evaluate(() => window.reviewFixture.setBehavior("offline"));
  const undo = undoButton(page);
  await undo.click();
  await expect(page.getByRole("button", { name: "Retry Undo", exact: true })).toBeVisible();
  // The failed save takes the bar over, and Undo goes with the controls.
  await expect(undo).toHaveCount(0);
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
});

test("a failed save gives the focus to the page when the bar control that had it goes", async ({
  page,
}) => {
  await open(page);
  // The save waits, and the reviewer goes on with a view control of the bar.
  await page.evaluate(() => window.reviewFixture.setBehavior("delay"));
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText("Saving…");
  const baseline = page.getByRole("button", { name: "Baseline", exact: true });
  await baseline.click();
  await expect(baseline).toBeFocused();
  await page.evaluate(() => {
    window.reviewFixture.setBehavior("offline");
    window.reviewFixture.resolve();
  });
  await expect(page.getByRole("button", { name: "Retry same command", exact: true })).toBeVisible();
  await expect(baseline).toHaveCount(0);
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
});

// The open list of a narrow window covers the stage and the bar, so a decision
// there would be about an image that is not on screen.
test("the open list of a narrow window takes no decision key, and Undo closes it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await open(page);
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText("Saved. 1 variant approved.");
  await page.getByRole("button", { name: "Show the list", exact: true }).click();
  await expect(screenshotList(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Skip to review actions" })).toBeHidden();
  await page.keyboard.press("a");
  await page.keyboard.press("Shift+X");
  await expect(screenshotList(page)).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(screenshotList(page)).toBeHidden();
  await expect(statusLine(page)).toHaveText(
    "Undo saved. The original selection and verdicts were restored.",
  );
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  // The approval and its Undo, and nothing between them.
  expect(await page.evaluate(() => window.reviewFixture.calls.length)).toBe(2);
});

test("a failed save closes the open list of a narrow window, so its recovery is on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await open(page);
  await page.evaluate(() => window.reviewFixture.setBehavior("delay"));
  await page.keyboard.press("a");
  await expect(statusLine(page)).toHaveText("Saving…");
  const show = page.getByRole("button", { name: "Show the list", exact: true });
  await show.click();
  await expect(screenshotList(page)).toBeVisible();
  await page.evaluate(() => {
    window.reviewFixture.setBehavior("offline");
    window.reviewFixture.resolve();
  });
  await expect(page.getByRole("button", { name: "Retry same command", exact: true })).toBeVisible();
  await expect(screenshotList(page)).toBeHidden();
  await expect(page.getByLabel("Review workspace", { exact: true })).toBeFocused();
  // The reviewer can still open the list.
  await show.click();
  await expect(screenshotList(page)).toBeVisible();
});

// The region stepper of the bar. The stage also has a group named `Changed
// regions`, so the stepper is the one inside the bar.
function stepper(page: Page) {
  return reviewBar(page).getByRole("group", { name: "Changed regions", exact: true });
}

/** Two small changes far apart: the title and the button. */
async function useTwoRegions(page: Page) {
  await page.evaluate(() => {
    const model = window.reviewFixture.model();
    const diff = model.items[0]?.variants[0]?.diff;
    if (!diff) throw new Error("Expected a mask.");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect x="150" y="120" width="40" height="24" fill="#f33"/><rect x="320" y="250" width="125" height="35" fill="#f33"/></svg>`;
    diff.url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    window.reviewFixture.update(model);
  });
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
}

test("Next difference zooms the stage to the first region, and the counter and the box agree", async ({
  page,
}) => {
  // The stepper is in a wide bar only.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await useTwoRegions(page);
  const marks = page.getByRole("button", { name: /^Changed region / });
  await expect(marks).toHaveCount(2);
  const counter = stepper(page).getByRole("status");
  // Before the first step, the counter has the number of the regions.
  await expect(counter).toHaveText("2");
  await expect(marks.first()).not.toHaveAttribute("aria-current");
  const image = page.getByRole("img", { name: /^Current: / });
  const before = await image.boundingBox();
  await stepper(page).getByRole("button", { name: "Next difference", exact: true }).click();
  await expect(counter).toHaveText("1 of 2");
  await expect(counter).toHaveAccessibleName("Difference 1 of 2");
  await expect
    .poll(async () => (await image.boundingBox())?.width)
    .toBeGreaterThan(before?.width ?? 0);
  // The box that is current is the box of the step.
  await expect(marks.first()).toHaveAttribute("aria-current", "true");
  // The step wraps around the end, and Previous difference goes back.
  await stepper(page).getByRole("button", { name: "Previous difference", exact: true }).click();
  await expect(counter).toHaveText("2 of 2");
  await expect(counter).toHaveAccessibleName("Difference 2 of 2");
  await expect(page.getByRole("button", { name: "Changed region 2 of 2" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  // A click on a box moves the counter to its region.
  await page.getByRole("button", { name: "Changed region 2 of 2" }).click();
  await stepper(page).getByRole("button", { name: "Next difference", exact: true }).click();
  await expect(counter).toHaveText("1 of 2");
});

test("the stepper is off for a variant with no region, and the decisions keep their place", async ({
  page,
}) => {
  // The stepper is in a wide bar only.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await useTwoRegions(page);
  const next = stepper(page).getByRole("button", { name: "Next difference", exact: true });
  const previous = stepper(page).getByRole("button", { name: "Previous difference", exact: true });
  await expect(next).not.toHaveAttribute("aria-disabled", "true");
  const before = await box(page);
  // The third screenshot is an added variant: it has no mask, so no region.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
  await expect(page.getByText("Added", { exact: true })).toBeVisible();
  await expect(next).toHaveAttribute("aria-disabled", "true");
  await expect(previous).toHaveAttribute("aria-disabled", "true");
  await expect(stepper(page).getByRole("status")).toHaveText("–");
  expect(await box(page)).toEqual(before);
});

// A bar that is less than 67rem wide leaves the stepper out, so that the
// status line keeps its room in a window of 1280 or 1366 px. In a wide bar the
// stepper is in the row of the view controls.
for (const [width, shown] of [
  [390, false],
  [700, false],
  [1280, false],
  [1366, false],
  [1400, true],
  [1440, true],
] as const) {
  test(`at ${width} px, the stepper is ${shown ? "in the row of the view controls" : "out of the bar"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    const next = stepper(page).getByRole("button", { name: "Next difference", exact: true });
    // Every other view control stays on screen, with or without the stepper.
    await expect(page.getByRole("button", { name: "Zoom in", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Zoom out", exact: true })).toBeVisible();
    expect(await next.isVisible()).toBe(shown);
    if (!shown) return;
    const differences = page.getByRole("button", { name: "Differences", exact: true });
    expect((await visibleBox(next)).y).toBe((await visibleBox(differences)).y);
  });
}

test("a window of 1280 px keeps the bar in one row, with room for the status line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await expect(screenshotList(page)).toBeVisible();
  const zoomIn = await visibleBox(page.getByRole("button", { name: "Zoom in", exact: true }));
  const undo = await visibleBox(undoButton(page));
  expect((await box(page)).y).toBe(zoomIn.y);
  // The room between the view controls and the decisions: 251 px at this width.
  expect(undo.x - (zoomIn.x + zoomIn.width)).toBeGreaterThan(200);
});

// A11Y-14 at 400% zoom: the window of 1,440 by 900 px is 360 by 225 CSS px.
// The page scrolls there, so the bar does not take the room of the image. The
// header sticks to the top, and the image has the rest of the window: 176 px,
// and 207 px at 320 by 256. Before the page could grow, the filmstrip and the
// bar lay over the image and left 25 and 0 px. The floors are the ones of the
// old bar, which left 56.5 and 87.5 px.
for (const [width, height, floor] of [
  [360, 225, 48],
  [320, 256, 79],
] as const) {
  test(`at ${width} by ${height} px, the image has at least ${floor} px, and nothing covers it or the controls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const image = page.getByRole("img", { name: /^Current: / });
    const filmstrip = page.locator('a[data-row="dialog/open"]').filter({ visible: true });
    /** The part of the image that a person can see at the best scroll position. */
    const freeHeight = async () => {
      await image.evaluate((element) => {
        const header = document.querySelector("header");
        if (!header) throw new Error("Missing the header.");
        window.scrollBy(
          0,
          element.getBoundingClientRect().top - header.getBoundingClientRect().height,
        );
      });
      const top = (await visibleBox(page.getByRole("banner"))).height;
      const imageBox = await visibleBox(image);
      const next = await visibleBox(filmstrip);
      const bottom = Math.min(height, imageBox.y + imageBox.height, next.y);
      return bottom - Math.max(top, imageBox.y);
    };
    /** The rows of the page follow each other, so that none covers another. */
    const expectNoOverlap = async () => {
      const variants = await visibleBox(page.getByRole("toolbar", { name: "Variants" }));
      const imageBox = await visibleBox(image);
      const pictures = await visibleBox(filmstrip);
      const bar = await visibleBox(reviewBar(page));
      expect(variants.y + variants.height).toBeLessThanOrEqual(imageBox.y);
      expect(imageBox.y + imageBox.height).toBeLessThanOrEqual(pictures.y);
      expect(pictures.y + pictures.height).toBeLessThanOrEqual(bar.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    };
    expect(await freeHeight()).toBeGreaterThanOrEqual(floor);
    await expectNoOverlap();
    for (const control of await reviewBar(page).getByRole("button").all()) {
      if (!(await control.isVisible())) continue;
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    // The tallest message: a save that the end of the session stopped, with
    // its three recovery buttons, and a refusal after it. The route fixture
    // has the sign-in.
    const initial = { ...fixtureModel(), viewerId: "first-account" };
    await page.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/review-sessions" || path.endsWith("/commands")) {
        return route.fulfill({ status: 401, json: { error: { code: "sign_in_required" } } });
      }
      return route.fulfill({ json: compactReviewModel(initial) });
    });
    await page.goto("/src/review/__tests__/route-fixture.html");
    await expect(page.locator('[data-evidence="ready"]')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.getByLabel("Review workspace", { exact: true }).focus();
    await page.keyboard.press("a");
    await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible();
    await page.keyboard.press("x");
    await expect(page.getByRole("alert")).toContainText("Resolve the unsaved command");
    expect(await freeHeight()).toBeGreaterThanOrEqual(floor);
    await expectNoOverlap();
  });
}

import type { Locator, Page } from "@playwright/test";
import { openPopover } from "./popover.ts";

/** The bar with the view controls, the status line, and the decisions. */
export function reviewBar(page: Page) {
  return page.getByRole("region", { name: "Review actions", exact: true });
}

/** The live region of the bar: a status, or an alert for a failed save and a conflict. */
export function statusLine(page: Page) {
  return reviewBar(page).locator("p[aria-live]");
}

/** The links to the variants of the screenshot on the stage. */
export function variantLinks(page: Page) {
  return page.getByRole("toolbar", { name: "Variants", exact: true }).getByRole("link");
}

/** The link of the variant on the stage: `Solid. Needs review`. */
export function selectedVariant(page: Page) {
  return page
    .getByRole("toolbar", { name: "Variants", exact: true })
    .locator('a[aria-current="true"]');
}

/** The list of the screenshots. A narrow page has it only while it is open. */
export function screenshotList(page: Page) {
  return page.getByRole("navigation", { name: "Screenshots", exact: true });
}

/** The row of a screenshot in the list, and not its picture in the filmstrip. */
export function listRow(page: Page, key: string): Locator {
  return screenshotList(page).locator(`a[data-row="${key}"]`);
}

/** The arrow of a split button, which opens the menu with its decisions. */
export function decisionArrow(page: Page, verb: "Approve" | "Reject") {
  return reviewBar(page).getByRole("button", { name: `${verb} more`, exact: true });
}

/** Selects a decision in the menu of a split button. */
export async function chooseDecision(page: Page, verb: "Approve" | "Reject", name: string) {
  await openPopover(decisionArrow(page, verb));
  await page
    .getByRole("menu", { name: `${verb} more`, exact: true })
    .getByRole("menuitem", { name, exact: true })
    .click();
}

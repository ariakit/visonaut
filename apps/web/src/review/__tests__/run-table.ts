import type { Locator, Page } from "@playwright/test";

/**
 * One group of the run table by its heading: `To review` on the Queue, or a day
 * such as `Today` on History. The heading also has the number of its runs.
 */
export function getRunGroup(page: Page, label: string) {
  const heading = page.getByRole("rowheader", { name: new RegExp(`^${label} \\d+$`) });
  return page.getByRole("rowgroup").filter({ has: heading });
}

/** The rows of the runs in a part of the run table, without the headings. */
export function getRunRows(table: Locator) {
  return table.getByRole("row").filter({ has: table.page().getByRole("link") });
}

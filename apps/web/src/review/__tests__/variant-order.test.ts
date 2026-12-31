import { expect, test } from "vitest";
import { getVariantTable } from "../../components/kit/session.ts";
import type { ReviewVariant } from "../model.ts";
import { withUnchangedItems } from "../navigation.ts";
import { getVariantAxes, orderVariants } from "../variant-order.ts";

/** A variant with a key such as `chromium-dark`. Another key has no axes. */
function variant(key: string): ReviewVariant {
  const [browser, colorScheme] = key.split("-");
  return {
    id: key,
    key,
    label: key,
    labelParts:
      browser && colorScheme
        ? [
            { kind: "browser", value: browser },
            { kind: "colorScheme", value: colorScheme },
          ]
        : undefined,
    kind: "changed",
    revision: 0,
    verdict: null,
    source: null,
    reference: null,
    candidate: null,
    diff: null,
  };
}

function keys(variants: readonly ReviewVariant[]) {
  return variants.map((entry) => entry.key);
}

test("light comes before dark in each browser, and the browsers keep their order", () => {
  const sorted = ["chromium-dark", "chromium-light", "firefox-dark", "firefox-light"];
  expect(keys(orderVariants(sorted.map(variant)))).toEqual([
    "chromium-light",
    "chromium-dark",
    "firefox-light",
    "firefox-dark",
  ]);
});

test("the two variants of a browser stay together when the service mixes the browsers", () => {
  const mixed = ["chromium-dark", "firefox-dark", "chromium-light", "firefox-light"];
  expect(keys(orderVariants(mixed.map(variant)))).toEqual([
    "chromium-light",
    "chromium-dark",
    "firefox-light",
    "firefox-dark",
  ]);
});

/** A variant with a real key. The color scheme is light, as in a preview with its own style. */
function preview(browser: string, viewport: string, style: string): ReviewVariant {
  return {
    ...variant(`${browser}-light`),
    key: `react-${browser}-${viewport}-${style}-light-no-preference-none`,
    labelParts: [
      { kind: "framework", value: "react" },
      { kind: "browser", value: browser },
      { kind: "colorScheme", value: "light" },
      { kind: "contrast", value: "no-preference" },
      { kind: "forcedColors", value: "none" },
    ],
  };
}

/** `firefox mobile dark`, for a variant of `preview`. */
function names(variants: readonly ReviewVariant[]) {
  return keys(variants).map((key) => key.split("-").slice(1, 4).join(" "));
}

function getTable(variants: readonly ReviewVariant[]) {
  const entries = variants.map((entry) => ({ variant: entry, axes: getVariantAxes(entry) }));
  const table = getVariantTable(entries);
  if (!table) throw new Error("Expected a table.");
  return table;
}

test("the variants of each size are one row, also when only the style tells light from dark", () => {
  // The service sorts by name, so dark comes before light.
  const sorted = ["chromium", "firefox"].flatMap((browser) =>
    ["desktop", "mobile"].flatMap((viewport) =>
      ["dark", "light"].map((style) => preview(browser, viewport, style)),
    ),
  );
  expect(names(orderVariants(sorted))).toEqual([
    "chromium desktop light",
    "chromium desktop dark",
    "firefox desktop light",
    "firefox desktop dark",
    "chromium mobile light",
    "chromium mobile dark",
    "firefox mobile light",
    "firefox mobile dark",
  ]);
});

test("the order is the reading order of the table when the first row lacks a browser", () => {
  const ordered = orderVariants([
    preview("chromium", "desktop", "light"),
    preview("chromium", "mobile", "light"),
    preview("firefox", "mobile", "light"),
    preview("webkit", "desktop", "light"),
    preview("webkit", "mobile", "light"),
  ]);
  expect(names(ordered)).toEqual([
    "chromium desktop light",
    "webkit desktop light",
    "chromium mobile light",
    "firefox mobile light",
    "webkit mobile light",
  ]);
  // The picker builds the table from the ordered variants.
  const { columns, rows } = getTable(ordered);
  expect(columns).toEqual(["Chromium", "Firefox", "WebKit"]);
  expect(rows.flatMap((row) => row.cells.flat().map((entry) => entry.variant))).toEqual(ordered);
});

test("a style that is not light or dark has a row with its name", () => {
  const { rows, tone } = getTable([
    preview("chromium", "desktop", "compact"),
    preview("chromium", "desktop", "default"),
  ]);
  expect(tone).toBeUndefined();
  expect(rows.map((row) => row.label)).toEqual(["Compact", "Default"]);
});

test("variants that the axes cannot tell apart keep the order of the service", () => {
  expect(keys(orderVariants(["Wide", "Narrow", "Contrast"].map(variant)))).toEqual([
    "Wide",
    "Narrow",
    "Contrast",
  ]);
});

test("an unchanged variant that loads later takes its place in the order", () => {
  const name = "button/page";
  const [merged] = withUnchangedItems(
    [{ key: name, name, variants: ["chromium-dark", "firefox-light"].map(variant) }],
    new Map([[0, [{ key: name, name, variants: [variant("chromium-light")] }]]]),
  );
  expect(keys(merged?.variants ?? [])).toEqual([
    "chromium-light",
    "chromium-dark",
    "firefox-light",
  ]);
});

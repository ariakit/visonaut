import { expect, test } from "vitest";
import type { ReviewVariant } from "../model.ts";
import { withUnchangedItems } from "../navigation.ts";
import { orderVariants } from "../variant-order.ts";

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

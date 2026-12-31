import { expect, test } from "vitest";
import { parseCapturePage, parseReviewModel } from "../client.ts";
import { compactReviewItems, compactReviewModel } from "../compact-model.ts";
import { fixtureModel } from "./fixture-model.ts";

test("a capture page keeps its items in the compact form", () => {
  const items = fixtureModel().items;
  const page = {
    format: "review-captures-2" as const,
    page: 1,
    pages: 3,
    ...compactReviewItems(items),
  };
  expect(parseCapturePage(page)).toEqual({ page: 1, pages: 3, items });
  expect(() => parseCapturePage({ ...page, format: "compact-review-3" })).toThrow(
    "Refresh before reviewing",
  );
});

test("one compact complete model retains variant-specific evidence and diagnostics", () => {
  const model = fixtureModel();
  const first = model.items[0]?.variants[0];
  const second = model.items[0]?.variants[1];
  if (!first || !second) throw new Error("Missing fixture variants.");
  second.reference = first.reference;
  second.cli = "different-cli";
  const compact = compactReviewModel(model);
  expect(parseReviewModel(compact)).toEqual(model);
  expect(compact.items[0]?.variants[0]?.reference).toBe(compact.items[0]?.variants[1]?.reference);
  expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(model).length);
});

test("unsupported formats and invalid shared references cannot become actionable evidence", () => {
  const model = fixtureModel();
  expect(() => parseReviewModel(model)).toThrow("Refresh before reviewing");
  const compact = compactReviewModel(model);
  const item = compact.items[0];
  const variant = item?.variants[0];
  if (!item || !variant) throw new Error("Missing fixture variant.");
  for (const invalid of [-1, 0.5, compact.images.length, "0"]) {
    expect(() =>
      parseReviewModel({
        ...compact,
        items: [{ ...item, variants: [{ ...variant, candidate: invalid }] }],
      }),
    ).toThrow();
  }
  expect(() =>
    parseReviewModel({
      ...compact,
      items: [{ ...item, variants: [{ ...variant, metadata: compact.metadata.length }] }],
    }),
  ).toThrow("invalid review metadata");
});

test("a compact answer sends each shared fact one time and no address of a stored image", () => {
  const model = fixtureModel();
  const source = model.items[0]?.variants[0];
  if (!source) throw new Error("Missing fixture variant.");
  const stored = (id: string) => ({ id, url: `/images/${id}`, width: 1280, height: 800 });
  const variant = (id: string) => ({
    ...source,
    id,
    key: "react-light",
    label: "react · light",
    labelParts: [
      { kind: "framework" as const, value: "react" },
      { kind: "colorScheme" as const, value: "light" },
    ],
    reference: stored(`${id}-reference`),
    candidate: stored(`${id}-candidate`),
    diff: null,
    // A profile is almost never the same for two variants.
    referenceProfile: `${id}-before`,
    candidateProfile: `${id}-after`,
  });
  model.items = ["one", "two", "three"].map((id) => ({
    key: id,
    name: id,
    variants: [variant(id)],
  }));
  const compact = compactReviewModel(model);
  expect(compact.metadata).toEqual([
    {
      label: "react · light",
      labelParts: [
        { kind: "framework", value: "react" },
        { kind: "colorScheme", value: "light" },
      ],
      cli: source.cli,
      policy: source.policy,
      threshold: source.threshold,
    },
  ]);
  expect(compact.images).toHaveLength(6);
  expect(compact.images[0]).toEqual({ id: "one-reference", width: 1280, height: 800 });
  expect(compact.items[2]?.variants[0]).toMatchObject({
    metadata: 0,
    referenceProfile: "three-before",
    candidateProfile: "three-after",
  });
  expect(parseReviewModel(compact)).toEqual(model);
});

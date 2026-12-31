import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const source = fileURLToPath(new URL(".", import.meta.url));

// The Ariakit UI components have their own sizes and colors.
const files = globSync("**/*.{ts,tsx,css}", { cwd: source }).filter(
  (file) => !file.startsWith("components/ui/") && file !== "ui-sizes.test.ts",
);

function find(pattern: RegExp) {
  return files.filter((file) => pattern.test(readFileSync(join(source, file), "utf8")));
}

test("no class sets a fixed text size", () => {
  expect(find(/\btext-\[(length:)?[\d.]+(px|rem|em)\]|\[font-size:|fontSize:/)).toEqual([]);
});

test("each page takes its text size from the shell", () => {
  // The shell sets the size and the spacing that follows it. No other file
  // renders a shell root.
  expect(find(/<Shell\b/).toSorted()).toEqual([
    "components/kit/shell.tsx",
    "review/review-workspace.tsx",
    "review/run-loading.tsx",
  ]);
  expect(find(/<Shell\b[^>]*\$size=/s)).toEqual([]);
});

test("the style sheet that has the theme is imported once", () => {
  expect(find(/["']tailwindcss["']|\/ui\.css["']/)).toEqual(["styles.css"]);
});

test("text and icons take their color from the text system", () => {
  // opacity-N dims the whole element. ak-ink-N changes only the text color.
  // The start state of a fade (`starting:opacity-0`) is motion, not a color.
  // The fade of a picture is the other motion. The row picture of the
  // screenshot list has the two states of it: `data-[state=pending]:opacity-0`
  // and `data-[state=faded]:opacity-50`. A fixed, a hover, or another state
  // `opacity-N` still fails.
  expect(find(/(?<!starting:)(?<!(?<![\w-])data-\[state=(?:pending|faded)\]:)\bopacity-/)).toEqual(
    [],
  );
  // A color-named ink class is not a rule: use $text. Only ak-ink-N exists.
  expect(find(/\bak-ink-[a-z]/)).toEqual([]);
});

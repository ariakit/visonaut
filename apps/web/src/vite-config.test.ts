import { expect, test } from "vitest";
import viteConfig from "../vite.config.ts";

// Vite inlines a small asset as a `data:` URL. The policy of the document has
// `font-src 'self'`, so the browser blocks an inlined font. Vite inlines a file
// under 4 KB by default, and a font can have a subset that small.
test.each(["preview", "live"])("the %s build inlines no font", (mode) => {
  const config = viteConfig({ command: "build", mode });
  const limit = config.build?.assetsInlineLimit;
  const content = Buffer.alloc(10);
  if (typeof limit !== "function") throw new Error("The build has no rule for inlined assets.");
  for (const file of ["inter-latin-wght-normal.woff2", "mono.woff", "/assets/a.ttf"]) {
    expect(limit(file, content)).toBe(false);
  }
  // `undefined` leaves the decision to the default limit of Vite.
  expect(limit("/assets/icon.svg", content)).toBeUndefined();
});

import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Images } from "lucide-react";
import { createRoot } from "react-dom/client";
import "../../styles.css";
import { EmptyState, Notice } from "../../components/kit/notice.tsx";
import type { SessionItem, SessionVariant, VariantAxes } from "../../components/kit/session.ts";
import { VariantPicker } from "../../components/kit/variants/variant-picker.tsx";
import { resetStoredView, useStoredView } from "../../components/kit/view-store.ts";

/** A variant of the fixture: its key, and the axes that are not the usual ones. */
export interface FixtureVariant {
  key: string;
  axes?: Partial<VariantAxes>;
  unchanged?: boolean;
}

declare global {
  interface Window {
    /** Gives the picker another screenshot with these variants. A test calls it. */
    kitFixture: { setVariants(variants: FixtureVariant[]): void };
    /** The router of the fixture. A test reads the location of the memory history from it. */
    kitRouter: { state: { location: { search: unknown; href: string } } };
  }
}

function createVariant({ key, axes, unchanged }: FixtureVariant, index: number): SessionVariant {
  return {
    id: `variant-${key}`,
    key,
    label: key,
    kind: unchanged ? "unchanged" : "changed",
    revision: 0,
    verdict: null,
    source: null,
    reference: null,
    candidate: null,
    diff: null,
    itemKey: "screenshot",
    index,
    name: key,
    axes: {
      framework: "react",
      browser: "chromium",
      colorScheme: "light",
      contrast: "no-preference",
      forcedColors: "none",
      ...axes,
    },
    status: unchanged ? "unchanged" : "needs-review",
    automatic: false,
  };
}

function createItem(variants: FixtureVariant[]): SessionItem {
  return {
    key: "screenshot",
    name: "screenshot",
    label: "Screenshot",
    family: "screenshot",
    status: "needs-review",
    variants: variants.map(createVariant),
  };
}

function Harness() {
  const [variants, setVariants] = useState<FixtureVariant[]>([
    { key: "first-a" },
    { key: "first-b" },
    { key: "first-c" },
  ]);
  const [selected, setSelected] = useState(0);
  useEffect(() => {
    window.kitFixture = { setVariants };
  }, []);
  const item = createItem(variants);
  const variant = item.variants[selected];
  if (!variant) return null;
  return <VariantPicker item={item} variant={variant} onSelect={setSelected} />;
}

function ViewHarness() {
  const stored = useStoredView();
  return (
    <div>
      <output aria-label="View">{`${stored.mode} ${stored.mask ? "mask" : "no mask"}`}</output>
      <button onClick={() => stored.setMode("side")}>Side by side</button>
      <button onClick={() => stored.setMask(!stored.mask)}>Switch the mask</button>
      <button onClick={resetStoredView}>Reset the view</button>
    </div>
  );
}

function SurfaceHarness() {
  return (
    <div>
      {(["warning", "danger", "success"] as const).map((tone) => (
        <Notice key={tone} tone={tone} title={tone} />
      ))}
      {(["brand", "success"] as const).map((tone) => (
        <EmptyState key={tone} tone={tone} icon={Images} title={tone} />
      ))}
    </div>
  );
}

const harnesses: Record<string, () => ReactNode> = {
  view: ViewHarness,
  surfaces: SurfaceHarness,
};

const element = document.getElementById("root");
if (!element) throw new Error("Fixture root is missing.");
// `?part=view` renders the stored view in place of the picker, and
// `?part=surfaces` the tinted surfaces.
const part = new URLSearchParams(window.location.search).get("part") ?? "";
const router = createRouter({
  routeTree: createRootRoute({ component: harnesses[part] ?? Harness }),
  history: createMemoryHistory({ initialEntries: ["/?comparison=comparison-1"] }),
});
window.kitRouter = router;
createRoot(element).render(<RouterProvider router={router} />);

// The controls of the stage: the view, the differences, the zoom, and the
// steps through the changed regions.

import * as ak from "@ariakit/react";
import { cx } from "clava";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Diff,
  History,
  Image,
  Layers,
  Minus,
  Plus,
  SquareSplitHorizontal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ButtonGroup } from "../../ui/button-group.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../../ui/button.tsx";
import { Text } from "../../ui/text.tsx";
import { Hint, IconButton, Menu, MenuRadioItem, MenuSeparator } from "../controls.tsx";
import { formatCount } from "../format.ts";
import { hasMaskLayer, modeNames } from "../stage/model.ts";
import type { StageSubject } from "../stage/model.ts";
import type { StageEngine } from "../stage/view.ts";
import { zoomSteps } from "../view-types.ts";
import type { StageView, StoredView, ViewMode, ZoomLevel } from "../view-types.ts";

interface ModeEntry {
  id: ViewMode;
  key: string;
  icon: LucideIcon;
}

/** The modes of the stage, each with its key. */
export const viewModes: readonly ModeEntry[] = [
  { id: "new", key: "F", icon: Image },
  { id: "original", key: "G", icon: History },
  { id: "side", key: "S", icon: Columns2 },
  { id: "swipe", key: "W", icon: SquareSplitHorizontal },
  { id: "overlay", key: "O", icon: Layers },
];

type ModeSubject = Pick<StageSubject, "baseline" | "current">;

/** True when the images of a subject can show a mode, as in `getStageMode`. */
export function canShowMode(mode: ViewMode, subject: ModeSubject) {
  const { baseline, current } = subject;
  if (mode === "new") return !!current;
  if (!baseline) return false;
  if (!current) return mode === "original";
  // One image for both sides has nothing to compare.
  return baseline.url !== current.url;
}

/** The view of the stage that the controls change. */
export interface BarView {
  /** The mode and the mask switch, which the browser remembers. */
  stored: StoredView;
  /** The view on screen: the subject, the mode, and the zoom. */
  engine: StageEngine;
}

// They are buttons and not radios: a radio group keeps the arrow keys, which
// belong to the list and to the variants.
function ModeButtons({ view }: { view: BarView }) {
  const { stored, engine } = view;
  return (
    <ButtonGroup aria-label="View" $kind="segmented">
      {viewModes.map((mode) => (
        <Hint key={mode.id} label={modeNames[mode.id]} shortcut={[mode.key]}>
          <Button
            $kind="segmented"
            aria-label={modeNames[mode.id]}
            aria-current={mode.id === engine.mode ? "true" : undefined}
            aria-keyshortcuts={mode.key}
            disabled={!canShowMode(mode.id, engine.subject)}
            accessibleWhenDisabled
            onClick={() => stored.setMode(mode.id)}
          >
            <ButtonSlot>
              <mode.icon />
            </ButtonSlot>
          </Button>
        </Hint>
      ))}
    </ButtonGroup>
  );
}

function DifferencesToggle({ view }: { view: BarView }) {
  const { stored, engine } = view;
  const available = hasMaskLayer(engine.subject);
  return (
    <Hint label={stored.mask ? "Hide the differences" : "Show the differences"} shortcut={["D"]}>
      <Button
        aria-label="Differences"
        aria-pressed={stored.mask && available}
        aria-keyshortcuts="D"
        $selectedOffset={2}
        disabled={!available}
        accessibleWhenDisabled
        onClick={() => stored.setMask(!stored.mask)}
      >
        <ButtonSlot>
          <Diff />
        </ButtonSlot>
      </Button>
    </Hint>
  );
}

function formatPercent(scale: number) {
  return `${Math.round(scale * 100)}%`;
}

interface Preset {
  id: string;
  label: string;
  level: ZoomLevel | "actual";
}

const presetGroups: Preset[][] = [
  [
    { id: "fit", label: "Fit", level: "fit" },
    { id: "width", label: "Fit width", level: "width" },
    { id: "actual", label: "Actual pixels", level: "actual" },
  ],
  zoomSteps.map((step) => ({ id: String(step), label: formatPercent(step), level: step })),
];

/** The preset of a level. Empty for a level between two presets. */
function getPresetId(level: ZoomLevel) {
  if (typeof level === "string") return level;
  if (zoomSteps.includes(level)) return String(level);
  return level === 1 / (window.devicePixelRatio || 1) ? "actual" : "";
}

function ZoomControl({ view }: { view: StageView }) {
  const percent = view.scale == null ? "" : formatPercent(view.scale);
  return (
    <ButtonGroup aria-label="Zoom" $p="none" $gap="xs">
      <IconButton
        label="Zoom out"
        icon={<Minus />}
        disabled={!view.canZoomOut}
        accessibleWhenDisabled
        onClick={() => view.zoomOut()}
      />
      <ak.MenuProvider placement="top" values={{ zoom: getPresetId(view.level) }}>
        <ak.MenuButton render={<Button aria-label={percent ? `Zoom, ${percent}` : "Zoom"} />}>
          {/* The width of `100%`, so nothing moves at a step. */}
          <ButtonLabel className="min-w-[4.5ch] text-center tabular-nums">
            {percent || " "}
          </ButtonLabel>
          <ButtonSlot $size="sm">
            <ChevronDown />
          </ButtonSlot>
        </ak.MenuButton>
        <Menu aria-label="Zoom" className="min-w-40">
          {presetGroups.map((group, index) => (
            <div key={group[0]?.label} role="presentation">
              {index > 0 && <MenuSeparator />}
              {group.map((preset) => (
                <MenuRadioItem
                  key={preset.id}
                  name="zoom"
                  value={preset.id}
                  hideOnClick
                  onClick={() => view.setLevel(preset.level)}
                >
                  {preset.label}
                </MenuRadioItem>
              ))}
            </div>
          ))}
        </Menu>
      </ak.MenuProvider>
      <IconButton
        label="Zoom in"
        icon={<Plus />}
        disabled={!view.canZoomIn}
        accessibleWhenDisabled
        onClick={() => view.zoomIn()}
      />
    </ButtonGroup>
  );
}

function RegionStepper({ view, className }: { view: StageView; className?: string }) {
  const { region, regionCount } = view;
  const none = regionCount === 0;
  const text = region == null ? `${regionCount}` : `${region + 1} of ${regionCount}`;
  // Before the first step, `2` is the number of the differences and not the second one.
  const name = region == null ? formatCount(regionCount, "difference") : `Difference ${text}`;
  return (
    <ButtonGroup aria-label="Changed regions" $p="none" $gap="xs" className={className}>
      <IconButton
        label="Previous difference"
        icon={<ChevronLeft />}
        disabled={none}
        accessibleWhenDisabled
        onClick={() => view.goToRegion(-1)}
      />
      <Text
        $ink={70}
        role="status"
        aria-label={name}
        className="min-w-[6ch] self-center text-center tabular-nums"
      >
        {none ? "–" : text}
      </Text>
      <IconButton
        label="Next difference"
        icon={<ChevronRight />}
        disabled={none}
        accessibleWhenDisabled
        onClick={() => view.goToRegion(1)}
      />
    </ButtonGroup>
  );
}

export interface ViewControlsProps {
  view: BarView;
  className?: string;
}

/** Each control of the stage, in the order of use: view, differences, zoom. */
export function ViewControls({ view, className }: ViewControlsProps) {
  return (
    <div className={cx("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <div className="flex items-center gap-1">
        <ModeButtons view={view} />
        <DifferencesToggle view={view} />
      </div>
      <ZoomControl view={view.engine} />
      {/* A bar that is not wide has no room for it. A box on the image still
          zooms. */}
      <RegionStepper view={view.engine} className="@max-[67rem]/bar:hidden" />
    </div>
  );
}

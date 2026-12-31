// The decisions of the review: approve, reject, and undo. Each one saves at
// once, and Undo takes it back.

import * as ak from "@ariakit/react";
import { Check, CheckCheck, ChevronDown, Undo2, X } from "lucide-react";
import { ButtonGroup } from "../../ui/button-group.tsx";
import { Button, ButtonLabel, ButtonSlot } from "../../ui/button.tsx";
import { IconButton, KeySlot, Menu, MenuItem } from "../controls.tsx";
import { formatCount } from "../format.ts";
import { useShortcuts } from "../keys.tsx";

export interface BarControl {
  disabled: boolean;
  /** Why the control is off, for its tooltip. */
  reason?: string;
  onClick(): void;
}

/** The decisions for each change of the screenshot. */
export interface WholeItemCommand {
  count: number;
  disabled: boolean;
  onApprove(): void;
  onReject(): void;
}

/** The approval of each change of the run that has no decision. */
export interface RunCommand {
  count: number;
  disabled: boolean;
  /** Opens the confirmation. */
  onOpen(): void;
}

export interface Decisions {
  undo: BarControl;
  approve: BarControl;
  reject: BarControl;
  /** Null for a screenshot with one change, and for a run that is read-only. */
  wholeItem: WholeItemCommand | null;
  /** Null for a run that is read-only. */
  run: RunCommand | null;
}

export interface DecisionsProps {
  decisions: Decisions;
}

type Verb = "approve" | "reject";

interface DecisionButtonProps {
  verb: Verb;
  control: BarControl;
}

function DecisionButton({ verb, control }: DecisionButtonProps) {
  const { enabled } = useShortcuts();
  const approves = verb === "approve";
  const key = approves ? "A" : "X";
  return (
    <Button
      $layer={approves ? "brand" : undefined}
      $lightnessPush={approves ? undefined : true}
      aria-keyshortcuts={enabled ? key : undefined}
      disabled={control.disabled}
      accessibleWhenDisabled
      title={control.reason}
      onClick={control.onClick}
      className="rounded-e-none"
    >
      <ButtonSlot>{approves ? <Check strokeWidth={2.5} /> : <X strokeWidth={2.5} />}</ButtonSlot>
      <ButtonLabel>{approves ? "Approve" : "Reject"}</ButtonLabel>
      {/* The narrowest bar has no room for the keys: the arrow of Approve
          would leave the window. */}
      <KeySlot keys={[key]} className="@max-[21.5rem]/bar:hidden" />
    </Button>
  );
}

function UndoButton({ control }: { control: BarControl }) {
  const { enabled } = useShortcuts();
  return (
    <IconButton
      label="Undo"
      shortcut={["⌘", "Z"]}
      icon={<Undo2 />}
      aria-keyshortcuts={enabled ? "Meta+Z Control+Z" : undefined}
      disabled={control.disabled}
      accessibleWhenDisabled
      onClick={control.onClick}
    />
  );
}

interface SplitButtonProps extends DecisionsProps {
  verb: Verb;
}

function SplitButton({ decisions, verb }: SplitButtonProps) {
  const { wholeItem, run } = decisions;
  const approves = verb === "approve";
  const Icon = approves ? Check : X;
  const word = approves ? "Approve" : "Reject";
  const layer = approves ? "brand" : undefined;
  const available = [decisions[verb], wholeItem, approves ? run : null];
  const disabled = available.every((command) => !command || command.disabled);
  return (
    <ButtonGroup aria-label={word} $p="none" $gap="none" $joined>
      <DecisionButton verb={verb} control={decisions[verb]} />
      <ak.MenuProvider placement="top-end">
        <ak.MenuButton
          render={
            <Button
              $layer={layer}
              $lightnessPush={approves ? undefined : true}
              aria-label={`${word} more`}
              disabled={disabled}
              // The arrow can turn off while it has the focus, and it takes the
              // focus back after the menu and the confirmation.
              accessibleWhenDisabled
              // The halves have no gap, so they would cover any other size.
              separator={{ $size: "full", className: approves ? undefined : "ak-edge-20" }}
              className="rounded-s-none"
            />
          }
        >
          <ButtonSlot>
            <ChevronDown />
          </ButtonSlot>
        </ak.MenuButton>
        <Menu aria-label={`${word} more`}>
          <MenuItem
            icon={<Icon />}
            shortcut={[approves ? "A" : "X"]}
            disabled={decisions[verb].disabled}
            onClick={decisions[verb].onClick}
          >
            {`${word} this variant`}
          </MenuItem>
          {wholeItem && (
            <MenuItem
              icon={<Icon />}
              shortcut={["⇧", approves ? "A" : "X"]}
              disabled={wholeItem.disabled}
              onClick={approves ? wholeItem.onApprove : wholeItem.onReject}
            >
              {`${word} the screenshot, ${formatCount(wholeItem.count)} variants`}
            </MenuItem>
          )}
          {approves && run && (
            <MenuItem icon={<CheckCheck />} disabled={run.disabled} onClick={run.onOpen}>
              {`Approve the rest of the run, ${formatCount(run.count, "change")}…`}
            </MenuItem>
          )}
        </Menu>
      </ak.MenuProvider>
    </ButtonGroup>
  );
}

/** Undo, Reject, and Approve. */
export function DecisionControls({ decisions }: DecisionsProps) {
  return (
    <div className="flex items-center gap-2">
      <UndoButton control={decisions.undo} />
      <SplitButton verb="reject" decisions={decisions} />
      <SplitButton verb="approve" decisions={decisions} />
    </div>
  );
}

import { cx } from "clava";
import { useState } from "react";
import {
  Dialog,
  DialogDescription,
  DialogDismiss,
  DialogHeading,
  DialogProvider,
} from "../../ui/dialog.tsx";
import { formatCount } from "../format.ts";
import { overlayText } from "../tokens.ts";

/** The numbers of the confirmation, at the moment the reviewer asks for it. */
export interface RunApprovalCounts {
  /** The changes with no decision: what the approval covers. */
  changes: number;
  /** How many of them the reviewer did not open on this page. */
  unopened: number;
  /** The rejected variants. The approval leaves them out. */
  rejected: number;
}

function getApprovalNote({ unopened, rejected }: RunApprovalCounts) {
  const sentences: string[] = [];
  if (unopened > 0) {
    sentences.push(`You did not open ${formatCount(unopened)} of them.`);
  }
  if (rejected > 0) {
    const stays = rejected === 1 ? "stays" : "stay";
    sentences.push(`${formatCount(rejected, "rejected change")} ${stays} rejected.`);
  }
  sentences.push("One Undo takes all of it back.");
  return sentences.join(" ");
}

export interface RunApprovalDialogProps {
  /** The numbers to confirm. Null closes the dialog. */
  counts: RunApprovalCounts | null;
  onClose(): void;
  onApprove(): void;
}

/** The confirmation of a run approval. Cancel has the focus, so Enter approves nothing. */
export function RunApprovalDialog({ counts, onClose, onApprove }: RunApprovalDialogProps) {
  // The dialog keeps its numbers while it closes.
  const [shown, setShown] = useState(counts);
  if (counts && counts !== shown) {
    setShown(counts);
  }
  const numbers = counts ?? shown;
  const label = `Approve ${formatCount(numbers?.changes ?? 0, "change")}`;
  return (
    <DialogProvider
      open={!!counts}
      setOpen={(open) => {
        if (open) return;
        onClose();
      }}
    >
      <Dialog unmountOnHide className={cx(overlayText, "grid max-w-96 gap-5")}>
        <div className="grid gap-1.5">
          <DialogHeading>{`${label}?`}</DialogHeading>
          {numbers && <DialogDescription>{getApprovalNote(numbers)}</DialogDescription>}
        </div>
        <div className="flex justify-end gap-2">
          <DialogDismiss autoFocus>Cancel</DialogDismiss>
          <DialogDismiss $layer="brand" onClick={onApprove}>
            {label}
          </DialogDismiss>
        </div>
      </Dialog>
    </DialogProvider>
  );
}

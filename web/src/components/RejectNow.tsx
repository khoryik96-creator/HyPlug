// Rejected in one press (1.268.0, the owner's ask): a button left of the one
// that moves a candidate on, for going down a list. No reason is asked (the
// "Move to…" menu's Rejected still asks for an optional one), and the line
// above the list says who was rejected, with Undo.
import { useState } from "react";

import type { Application } from "../api/client";
import { type Column, columnOf } from "./stages/columns";
import type { useMoveApplication } from "./useMoveApplication";

/** The button in a candidate's row; not once placed (that is backed out from "Move to…"). */
export function RejectButton({ app, busy, onReject }: { app: Application; busy: boolean; onReject: (a: Application) => void }) {
  if (app.stage === "placed" || app.stage === "rejected" || app.stage === "withdrawn") return null;
  return (
    <button type="button" className="secondary danger" disabled={busy} title={`Reject ${app.candidateName} (no reason asked; you can undo it)`}
      onClick={(e) => {
        // Their row goes and the next one takes its place: a double-click must not reject that one too.
        if (e.detail > 1) return;
        onReject(app);
      }}>Rejected</button>
  );
}

/** Rejecting through the board's own move (its errors and waiting show as for any move), and the line that says it, with Undo. */
export function useRejectNow(move: ReturnType<typeof useMoveApplication>, columns: Column[], apps: Application[], onRejected: (id: string) => void) {
  const [last, setLast] = useState<{ was: Application; now: Application } | null>(null);
  const reject = (app: Application) => {
    move.mutate({ app, stage: "rejected" }, { onSuccess: (moved) => { setLast({ was: app, now: moved }); onRejected(app.id); } });
  };
  // Moved again since (from the list of those rejected, or by a colleague): nothing left to undo.
  const shown = last && apps.find((a) => a.id === last.now.id);
  const undoable = last && (!shown || shown.version <= last.now.version);
  const said = undoable ? (
    <span className="rejected-line" role="status">
      {last.was.candidateName} is rejected.{" "}
      <button type="button" className="link" aria-label={`Undo: put ${last.was.candidateName} back`} disabled={move.isPending}
        onClick={() => {
          const from = columnOf(last.was, columns);
          move.mutate({ app: last.now, stage: last.was.stage, step: from?.step }, { onSuccess: () => { setLast(null); } });
        }}>Undo</button>
    </span>
  ) : null;
  return { reject, said };
}

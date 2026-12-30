// The candidate's call notes beside a formatted CV being edited (1.129.0):
// the CV on the left, what was said on the screening, update and reference
// calls on the right, newest first, to write the CV from. Read only. With
// salary and notice at the top, and the salary given on each screening call
// (1.133.5) and update call (1.257.0).
// A recorded call's AI summary among them (1.245.0), as on Notes and activity,
// never the whole call: its salary was taken out before the AI read it.
// What colleagues replied under a note is read there too (1.305.0).
// Bola has a tab of its own there (1.268.0), to help with the CV being edited.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Note, type Permission, type Schemas, unwrap } from "../../api/client";
import { notesKey } from "../../api/keys";
import { formatDay, NOTE_KIND } from "../../labels";
import { BolaOrb } from "../bola/BolaBall";
import { BolaBeside } from "../bola/BolaBeside";
import { CallQA, callHeld, callWhenWho } from "../callLines";
import { CallSummary } from "../CallSummary";
import { ErrorMessage } from "../ErrorMessage";
import { repliesUnder, ReplyLines } from "../NoteReplies";
import { ScreeningSalarySnapshot } from "../ScreeningSalarySnapshot";
import { SalaryNow, useCallSalaries } from "./CallSalary";
import { shortWhen } from "../when";

/** The calls written up as notes, and recorded calls' summaries, in the order they are offered. */
const KINDS = ["screening", "update_call", "internal_interview", "reference", "transcript"] as const;
type Kind = (typeof KINDS)[number];
/** A recorded call (a full call) is shown by its AI summary alone: offered as Call summary, each one an AI summary. */
const CHOICE = (k: Kind) => (k === "transcript" ? "Call summary" : NOTE_KIND[k]);
const ENTRY = (k: Kind) => (k === "transcript" ? "AI summary" : NOTE_KIND[k]);
// One with nothing to read or ask for (no AI provider set up) is left out: Notes and activity says so.
const shownHere = (n: Note): n is Note & { kind: Kind } =>
  (KINDS as readonly string[]).includes(n.kind) && (n.kind !== "transcript" || (n.summary !== undefined && n.summary.status !== "ai_off"));

/** What the signed-in person may do (from /v1/me), read defensively: an answer of another shape grants nothing. */
function useMyPermissions(): readonly Permission[] {
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 5 * 60_000 });
  const permissions: unknown = me.data?.permissions;
  return Array.isArray(permissions) ? (permissions as Permission[]) : [];
}

export function CallNotesAside({ candidateId, cvId }: { candidateId: string; cvId: string }) {
  const [kind, setKind] = useState<Kind | "all" | "bola">("all");
  const [bolaMet, setBolaMet] = useState(false); // once opened it stays, hidden: what was typed to it is kept
  const withBola = kind === "bola";
  const notes = useQuery({
    queryKey: notesKey("candidate", candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType: "candidate", subjectId: candidateId } } })),
  });
  const permissions = useMyPermissions(); // Summarize on a call with no summary (notes:create), as on Notes and activity
  const canAsk = permissions.includes("assistant:use");
  const calls = (notes.data?.items ?? []).filter(shownHere);
  const shown = calls.filter((n) => kind === "all" || n.kind === kind);
  // Asked for once a call that may have a salary of its own is shown (each answer with a salary is counted as a
  // salary view): not for reference calls alone, and not again when the calls shown are switched away and back.
  const salaryCallShown = shown.some((n) => n.kind === "screening" || n.kind === "update_call");
  const [askedFor, setAskedFor] = useState<string | null>(null);
  if (salaryCallShown && askedFor !== candidateId) setAskedFor(candidateId);
  const salaries = useCallSalaries(candidateId, salaryCallShown || askedFor === candidateId);
  return (
    <aside className={`cv-editor-calls${withBola ? " with-bola" : ""}`} aria-label="Call notes">
      <h3>{withBola ? <><BolaOrb size="s" /> Bola</> : "Call notes"}</h3>
      {(calls.length > 0 || canAsk) && (
        <div className="choice cv-editor-call-kinds" role="radiogroup" aria-label="What to show">
          {(["all", ...KINDS, "bola"] as const).filter((k) => k === "all" || (k === "bola" ? canAsk : calls.some((n) => n.kind === k))).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "chosen" : undefined}
              onClick={() => { setKind(k); if (k === "bola") setBolaMet(true); }}>{k === "all" ? (calls.length > 0 ? "All" : "Call notes") : k === "bola" ? "Bola" : CHOICE(k)}</button>
          ))}
        </div>
      )}
      {bolaMet && canAsk && <BolaBeside candidateId={candidateId} cvId={cvId} permissions={permissions} hidden={!withBola} />}
      {!withBola && <>
        <SalaryNow candidateId={candidateId} />
        <ErrorMessage error={notes.error} />
        {notes.data && calls.length === 0 && <p className="muted small">No screening, update, interview or reference notes, or call summaries, yet.</p>}
        {shown.map((n) => {
          // When it was and who made it: a call logged later, or by someone else, says so in its first line.
          const held = callHeld(n.body), when = callWhenWho(n);
          return (
            <article key={n.id} className="cv-editor-call" aria-label={`${ENTRY(n.kind)}, ${held ? formatDay(held.on) : shortWhen(n.createdAt)}`}>
              <header>
                <strong>{ENTRY(n.kind)}{n.sensitive && " 🔒"}</strong>
                <span className="muted small" title={when.title}>{when.text}</span>
              </header>
              {n.kind === "transcript" ? n.summary && <CallSummary noteId={n.id} summary={n.summary} permissions={permissions} inEditor />
                : n.kind === "reference" ? <p className="pre">{n.body}</p> : <CallQA body={n.body} />}
              {n.replies && n.replies.length > 0 && <ReplyLines replies={repliesUnder(n)} />}
              {salaries.get(n.id) && <ScreeningSalarySnapshot value={salaries.get(n.id) as Schemas["ScreeningSalarySnapshot"]} />}
            </article>
          );
        })}
      </>}
    </aside>
  );
}

const SHOWN_KEY = "hyplug.cvEditor.callNotes";

/** Whether the call notes show beside the editor: on unless hidden (remembered in this browser),
 *  and only for those who may read notes (canRead false: never). */
export function useCallNotesShown(): [boolean, (shown: boolean) => void, boolean] {
  const canRead = useMyPermissions().includes("notes:read");
  const [shown, setShown] = useState(() => {
    try { return localStorage.getItem(SHOWN_KEY) !== "hidden"; } catch { return true; }
  });
  const set = (next: boolean) => {
    setShown(next);
    try { localStorage.setItem(SHOWN_KEY, next ? "shown" : "hidden"); } catch { /* private window: this time only */ }
  };
  return [shown && canRead, set, canRead];
}

/** Shows or hides the call notes beside the editor. */
export function CallNotesToggle({ shown, onToggle }: { shown: boolean; onToggle: (shown: boolean) => void }) {
  return (
    <button type="button" className="doc-btn" aria-pressed={shown} onClick={() => { onToggle(!shown); }}>
      {shown ? "Hide call notes" : "Call notes"}
    </button>
  );
}

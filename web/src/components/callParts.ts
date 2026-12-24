// A candidate's recorded calls joined to their notes in Notes and activity:
// each call's note gets the salary given on that call (for who sees salaries)
// and its full call, read as tabs (CallTabs); the full call then has no row of
// its own. A call kept with only its full call shows its salary under that;
// one with neither (a salary given and nothing written: an update call's, often)
// is a row of its own for who sees salaries, so the salary history stays whole.
import type { Schemas } from "../api/client";
import type { CallParts } from "./CallTabs";

type Note = Schemas["Note"];
type Call = Schemas["ScreeningCallSummary"];

export function callPartsOf(calls: readonly Call[] | undefined, notes: readonly Note[], seesSalary: boolean) {
  const byId = new Map(notes.map((n) => [n.id, n]));
  /** A call's parts, by the note they are shown under. */
  const parts = new Map<string, CallParts>();
  /** A full call shown under its call: the call's note, by the full call's id. */
  const under = new Map<string, string>();
  /** Calls with a salary shown and no note of theirs to show it under. */
  const alone: Call[] = [];
  for (const c of calls ?? []) {
    const salary = seesSalary ? c.salarySnapshot ?? null : null;
    const own = c.noteId ? byId.get(c.noteId) : undefined;
    const full = c.transcriptNoteId ? byId.get(c.transcriptNoteId) : undefined;
    if (own) {
      if (salary || full) parts.set(own.id, { salary, salaryRecorded: c.salaryRecorded, transcript: full });
      if (full) under.set(full.id, own.id);
    } else if (full && salary) {
      parts.set(full.id, { salary, salaryRecorded: c.salaryRecorded });
    } else if (!full && salary) {
      alone.push(c);
    }
  }
  return { parts, under, alone };
}

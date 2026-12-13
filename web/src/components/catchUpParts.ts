import type { Schemas } from "../api/client";
import { CALL_OUTCOME, formatDay, formatWhen, NOTE_KIND, STAGE } from "../labels";

type CatchUp = Schemas["AssistantCatchUp"];
type OnJob = { candidateName: string; jobTitle: string; companyName: string };
/** What the viewer may read (their permissions): what they may not is never said to be none. */
export type Sees = { notes: boolean; pipeline: boolean };

/** Catch me up's four parts, in order, as the AI answers them too (1.189.0). */
export const CATCH_UP_PARTS = ["Where things stand", "Who we are waiting on", "Risks", "Next step"] as const;

/** Days with no note or call before the quiet counts as a risk. */
export const QUIET_DAYS = 14;

const DAY = 86_400_000;

/** "3 Dec 2026" in the viewer's time zone. */
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Catch me up without the AI (it is off): the four parts filled from the
 * record's history as data, with no wording of the AI's: the latest stage
 * moves, the last contact, the next interview, the client's answers on
 * shortlist links and the open tasks. On a candidate an item names the job;
 * on a job, the candidate. No note or call is a risk only to one who may read
 * them.
 */
export function plainParts(c: CatchUp, about: "candidate" | "job", sees: Sees = { notes: true, pipeline: true }, now = Date.now()): string[][] {
  const who = (o: OnJob) => (about === "candidate" ? `${o.jobTitle} at ${o.companyName}` : `${o.candidateName}, ${o.jobTitle}`);
  const stand = c.moves.map((m) => `${who(m)}: ${STAGE[m.toStage]} since ${day(m.at)}`);
  const ended = c.lastContact?.outcome ? ` (${CALL_OUTCOME[c.lastContact.outcome]})` : ""; // how the call ended (1.195.0)
  if (c.lastContact) stand.push(`Last contact: ${NOTE_KIND[c.lastContact.kind]}${ended}, ${day(c.lastContact.at)}`);
  const verdict = { approved: "approved", rejected: "turned down", question: "asked a question about" } as const;
  for (const a of c.clientAnswers) stand.push(`The client ${verdict[a.decision]} ${who(a)}, ${day(a.at)}`);

  const waiting: string[] = [];
  for (const m of c.moves) {
    if (m.toStage === "submitted") waiting.push(`The client, on ${who(m)} (submitted ${day(m.at)})`);
    if (m.toStage === "offer") waiting.push(`The candidate, on the offer for ${who(m)} (since ${day(m.at)})`);
  }
  const iv = c.nextInterview;
  if (iv) waiting.push(`The interview: ${iv.title}, ${formatWhen(iv.startsAt)} (${who(iv)})`);

  const risks = c.tasks.filter((t) => t.overdue).map((t) => `Overdue: ${t.title} (due ${formatDay(t.dueOn)})`);
  const quiet = c.lastContact ? Math.floor((now - new Date(c.lastContact.at).getTime()) / DAY) : null;
  if (sees.notes && quiet === null) risks.push("No note or call in the last 90 days");
  else if (quiet !== null && quiet >= QUIET_DAYS) risks.push(`No note or call for ${quiet} days`);
  for (const a of c.clientAnswers) if (a.decision === "rejected") risks.push(`The client turned down ${who(a)}`);
  for (const m of c.moves) if (m.toStage === "rejected" || m.toStage === "withdrawn") risks.push(`${who(m)}: ${STAGE[m.toStage]} ${day(m.at)}`);

  const next = c.tasks.slice(0, 2).map((t) => `${t.title} (due ${formatDay(t.dueOn)})`);
  return [
    stand.length ? stand : [sees.notes && sees.pipeline ? "No stage move or contact in the last 90 days" : "Nothing you may see from the last 90 days"],
    waiting.length ? waiting : ["Nobody, from what was read"],
    risks.length ? risks : ["None seen"],
    next.length ? next : ["No open task or reminder: add one for what comes next"],
  ];
}

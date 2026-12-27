// What Bola offers to do (1.232.0) and where a move lands. Bola only offers:
// the recruiter presses the button, and the move goes through the pipeline's
// own endpoint as them (their permissions, their audit entry).
import type { Application, Schemas } from "../../api/client";
import { OPEN_STAGES, STAGE } from "../../labels";
import { type OpenStage, ownStages } from "../stages/columns";
import { withNames } from "./bolaNames";

type Step = Schemas["StageStep"];

/** An application the candidate is on now: not closed, on a job not filled or closed. */
const onNow = (a: Application) => a.stage !== "rejected" && a.stage !== "withdrawn" && a.jobStatus !== "filled" && a.jobStatus !== "closed";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The application a move is for: the one on the job Bola named (its title,
 * else a title holding the words), or the only one the candidate is on now.
 * "none" when they are on no such job, "several" when it cannot tell which.
 */
export function pickApplication(apps: Application[], job?: string | null): Application | "none" | "several" {
  const open = apps.filter(onNow);
  let found = open;
  if (job?.trim()) {
    found = open.filter((a) => same(a.jobTitle, job));
    if (found.length === 0) found = open.filter((a) => a.jobTitle.toLowerCase().includes(job.trim().toLowerCase()));
  }
  if (found.length === 1 && found[0]) return found[0];
  return found.length === 0 ? "none" : "several";
}

/**
 * Where "move to {stage}" lands on a job: its own stage of that name, else
 * the first of the standard kind of that name ("Interview" on a job whose
 * stages are "1st interview", "Final interview"). Undefined for a name that is
 * neither, or a closed stage (Bola never rejects anyone).
 */
export function pickStage(steps: Step[], source: Schemas["JobStages"]["source"] | undefined, stage: string):
  { stage: OpenStage; step?: string; label: string } | undefined {
  const own = ownStages(source);
  const at = (s: Step) => ({ stage: s.stage, label: s.label, ...(own ? { step: s.key } : {}) });
  const named = steps.find((s) => same(s.label, stage));
  if (named) return at(named);
  const kind = OPEN_STAGES.find((k) => same(k, stage) || same(STAGE[k], stage));
  if (!kind) return undefined;
  const first = steps.find((s) => s.stage === kind);
  return first ? at(first) : { stage: kind, label: STAGE[kind] };
}

/**
 * What a move to Offer or Placed asks for first on the candidate's page (the
 * offered salary and terms, or the placement report: StagePrompt), which a
 * card cannot give, so Bola's move does not go there; undefined when the move
 * needs nothing more (already at that kind of stage, or any other stage).
 */
export function withForm(app: Pick<Application, "stage">, to: OpenStage): string | undefined {
  if (app.stage === to || app.stage === "placed") return undefined;
  if (to === "offer") return "the offered salary and terms";
  if (to === "placed") return "the placement report";
  return undefined;
}

/**
 * An offer in words, for where it cannot be a card (the LinkedIn companion
 * shows the chat as text): "Add a note to Dana Lim: Keen on hybrid work."
 */
export function offerWords(a: Schemas["AssistantAction"], people: Schemas["AssistantPerson"][]): string {
  if (a.kind === "remind_me") return `Remind you on ${a.due ?? ""}${a.at ? ` at ${a.at}` : ""}: ${withNames(a.text, people)}`;
  // 1.250.0: who a search found shows in Bola in HyPlug, where it runs as the recruiter.
  if (a.kind === "search") return `Search HyPlug for ${[a.search?.boolean, a.search?.location ? `in ${a.search.location}` : ""].filter(Boolean).join(" ")} (open Bola in HyPlug to see who and save them to a folder)`;
  const name = people.find((p) => p.candidateId === a.candidateId)?.name ?? "a candidate";
  if (a.kind === "pitch") return `Pitch ${name} to ${a.company ?? "a company"}${a.job ? ` for ${a.job}` : ""} (the email is written: open it from Bola in HyPlug)`;
  if (a.kind === "folder") return `Add ${name} to ${a.folder ?? "that folder"}`;
  if (a.kind === "move") return `Move ${name} to ${a.stage ?? ""}${a.job ? ` on ${a.job}` : ""}`;
  const text = withNames(a.text, people);
  return a.kind === "remind" ? `Remind you on ${a.due ?? ""}${a.at ? ` at ${a.at}` : ""} about ${name}: ${text}` : `Add a note to ${name}: ${text}`;
}

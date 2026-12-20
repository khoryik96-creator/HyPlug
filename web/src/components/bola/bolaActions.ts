// What Bola offers to do (1.232.0) and where a move lands. Bola only offers:
// the recruiter presses the button, and the move goes through the pipeline's
// own endpoint as them (their permissions, their audit entry).
import type { Application, Schemas } from "../../api/client";
import { OPEN_STAGES, STAGE } from "../../labels";
import { type OpenStage, ownStages } from "../stages/columns";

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

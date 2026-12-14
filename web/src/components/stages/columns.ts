// A job's own stages as the board's columns. Each stage is of one standard
// kind (applied ... placed): reports, automations, offers and placements go
// by the kind. A candidate is in the stage they were moved to, else the
// first stage of their kind; with none of their kind left (stages changed
// since), a column of that kind is shown so nobody is hidden.
import { useQueries, useQuery } from "@tanstack/react-query";

import { api, type Application, type Schemas, unwrap } from "../../api/client";
import { jobStagesKey } from "../../api/keys";
import { OPEN_STAGES, STAGE } from "../../labels";
import { type Category, stageName } from "./categories";

export type OpenStage = Schemas["OpenStage"];
export type Step = Schemas["StageStep"];

export interface Column {
  key: string;
  label: string;
  stage: OpenStage;
  /** The job's stage to move to (undefined: a column of a kind the job no longer has). */
  step?: string;
}

/** The standard stages, one of each kind (until the company's, one per category, are loaded). */
export const STANDARD: Step[] = OPEN_STAGES.map((st) => ({ key: st, label: STAGE[st], stage: st, category: st }));

const jobStagesQuery = (jobId: string, enabled = true) => ({
  queryKey: jobStagesKey(jobId),
  queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}/stages", { params: { path: { jobId } } })),
  enabled,
});

export function useJobStages(jobId: string) {
  return useQuery(jobStagesQuery(jobId));
}

type OnJob = Pick<Application, "jobId" | "stage">;

/**
 * The columns of each job some applications are on (a candidate's page), as
 * each job's board has them: its own stages, in its order. Undefined while
 * the job's stages load or when they cannot be read (then the company's
 * category names, and the standard stages to move to).
 */
export function useColumnsOfJobs(apps: OnJob[] | undefined, enabled = true): (jobId: string) => Column[] | undefined {
  return useColumnsOf([...new Set((apps ?? []).map((a) => a.jobId))], apps, enabled);
}

/** One job's columns (its client link and email lists), as useColumnsOfJobs; none without a job. */
export function useJobColumns(jobId: string | undefined, apps: Pick<Application, "stage">[] = []): Column[] | undefined {
  const onJob = jobId === undefined ? [] : apps.map((a) => ({ jobId, stage: a.stage }));
  return useColumnsOf(jobId === undefined ? [] : [jobId], onJob, jobId !== undefined)(jobId ?? "");
}

function useColumnsOf(jobs: string[], apps: OnJob[] | undefined, enabled: boolean): (jobId: string) => Column[] | undefined {
  const stages = useQueries({ queries: jobs.map((id) => jobStagesQuery(id, enabled)) });
  return (jobId) => {
    const read = stages[jobs.indexOf(jobId)];
    if (!read?.data?.steps) return undefined;
    const open = (apps ?? []).filter((a) => a.jobId === jobId && a.stage !== "rejected" && a.stage !== "withdrawn");
    return columnsFor(read.data.steps, open);
  };
}

const kindIndex = (st: OpenStage) => OPEN_STAGES.indexOf(st);

/**
 * The board's columns: the job's stages, and one for each kind someone is in
 * that the job no longer has. With the standard stages (own: false) a move
 * names only the stage, as it always did.
 */
export function columnsFor(steps: Step[], apps: Pick<Application, "stage">[], own = true): Column[] {
  const out: Column[] = steps.map((s) => ({ key: s.key, label: s.label, stage: s.stage, step: own ? s.key : undefined }));
  for (const st of OPEN_STAGES) {
    if (out.some((c) => c.stage === st) || !apps.some((a) => a.stage === st)) continue;
    const at = out.findIndex((c) => kindIndex(c.stage) > kindIndex(st));
    out.splice(at < 0 ? out.length : at, 0, { key: `kind:${st}`, label: STAGE[st], stage: st });
  }
  return out;
}

/** The column a candidate is in (undefined when rejected or withdrawn). */
export function columnOf(a: Pick<Application, "stage" | "step">, columns: Column[]): Column | undefined {
  if (a.stage === "rejected" || a.stage === "withdrawn") return undefined;
  return columns.find((c) => c.step !== undefined && c.step === a.step && c.stage === a.stage) ?? columns.find((c) => c.stage === a.stage);
}

/**
 * What a candidate's stage on a job is called: the job's own stage they are
 * in (their column on its board), else (closed, or its stages loading) their
 * category's name.
 */
export function stageLabel(a: { stage: Schemas["Stage"]; step?: string | null; category?: string | null }, columns: Column[] | undefined,
  cats: Category[] | undefined): string {
  const here = columns ? columnOf({ stage: a.stage, step: a.step ?? null }, columns) : undefined;
  return here?.label ?? stageName(a.stage, a.category, cats);
}

/** Whether a job has stages of its own (not the standard ones). */
export const ownStages = (source: Schemas["JobStages"]["source"] | undefined) => source !== undefined && source !== "standard";

/** The column after the candidate's (their usual next step), if any. */
export function nextColumn(a: Application, columns: Column[]): Column | undefined {
  const here = columnOf(a, columns);
  if (!here) return undefined;
  return columns[columns.indexOf(here) + 1];
}

// The LinkedIn companion's own asks (companion 1.21.0, HyPlug 1.187.0),
// answered with this page's sign-in (the companion holds none): where things
// are on LinkedIn's pages and the actions an owner or admin turned off, how
// its reads went (counts only), and the open jobs Add to HyPlug may put the
// new person on; and putting them on the job chosen.
import { ApiError, api, unwrap } from "../../api/client";
import type { CompanionOwnAsk } from "../../companion";

/** An open job for the side panel's picker. */
export type OpenJob = { id: string; title: string; company: string };
/** What became of the job asked for: put on it, or why not. */
export type JobOutcome = { added: boolean; title: string; why: string };

/** A job's id (the contract's JobOrderId). */
const JOB = /^jo_[0-9a-hjkmnp-tv-z]{26}$/;

/** The open jobs the user may put someone on (none without pipeline:update, so the panel shows no picker). */
export async function openJobs(): Promise<{ jobs: OpenJob[] }> {
  const me = unwrap(await api.GET("/v1/me"));
  if (!me.permissions.includes("pipeline:update") || !me.permissions.includes("jobs:read")) return { jobs: [] };
  const found = unwrap(await api.GET("/v1/jobs", { params: { query: { status: "open", limit: 100 } } }));
  return { jobs: found.items.map((j) => ({ id: j.id, title: j.title, company: j.companyName })) };
}

/** Puts the candidate on the job chosen in the side panel, with the user's own permissions. */
export async function putOnJob(jobId: string, candidateId: string): Promise<JobOutcome> {
  if (!JOB.test(jobId)) return { added: false, title: "", why: "Choose the job again." };
  let title = "";
  try {
    title = unwrap(await api.GET("/v1/jobs/{jobId}", { params: { path: { jobId } } })).title;
    unwrap(await api.POST("/v1/jobs/{jobId}/applications", { params: { path: { jobId } }, body: { candidateId } }));
    return { added: true, title, why: "" };
  } catch (e) {
    const why = e instanceof ApiError && e.code === "APPLICATION_EXISTS" ? "They are on it already."
      : e instanceof ApiError && e.code === "FORBIDDEN" ? "Your role cannot put candidates on jobs."
        : e instanceof ApiError && e.code === "NOT_FOUND" ? "The job was not found: it may be closed or deleted."
          : e instanceof Error ? e.message : "HyPlug could not put them on the job.";
    return { added: false, title, why };
  }
}

/** The answer to one of the companion's own asks. */
export async function answerCompanionAsk(ask: CompanionOwnAsk): Promise<object> {
  if (ask.step === "pageLocations") return unwrap(await api.GET("/v1/companion/page-locations"));
  if (ask.step === "openJobs") return openJobs();
  unwrap(await api.POST("/v1/companion/reads", { body: ask.report }));
  return { ok: true };
}

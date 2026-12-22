// The archive's CV check (1.206.0): each archive person's newest résumé read
// before anyone is brought in, and what it says sorted against JobAdder's
// fields. These are the words, links and calls the review page and an
// archive person's page share (hp jobadder-read-cvs prints the same group
// names, backend/cmd/hp/jobadder_read_cvs.go).
import { api, type Schemas, unwrap } from "../../api/client";
import { jobadderKey } from "../../api/keys";

export type CvFix = Schemas["JobadderCvFix"];
export type CvGroup = Schemas["JobadderCvGroup"];
export type CvField = Schemas["JobadderCvField"];
export type CvDecision = Schemas["JobadderCvDecision"];

/** Where the review is. */
export const CV_CHECK_HREF = "#/jobadder/cv-check";

/** The check's queries, all under the archive's (bringing someone in refreshes them too). */
export const cvCheckKey = [...jobadderKey, "cv-check"] as const;

const FIELDS: Record<CvField, [one: string, many: string]> = {
  name: ["name", "names"], title: ["job title", "job titles"], employer: ["employer", "employers"],
  location: ["location", "locations"], email: ["email", "emails"], phone: ["phone number", "phone numbers"],
};

/** Fields in the order they are shown: the name first. */
export const byField = (a: { field: CvField }, b: { field: CvField }) => Object.keys(FIELDS).indexOf(a.field) - Object.keys(FIELDS).indexOf(b.field);

/** A field, as a column says it: Name, Job title. */
export const fieldLabel = (f: CvField) => FIELDS[f][0].charAt(0).toUpperCase() + FIELDS[f][0].slice(1);

/** A group with its count: "212 names that don't match their CV", "380 names fixed from the CV". */
export function groupLabel(g: Pick<CvGroup, "field" | "kind" | "state" | "count">): string {
  const one = g.count === 1;
  const what = `${String(g.count)} ${FIELDS[g.field][one ? 0 : 1]}`;
  if (g.kind === "conflict") {
    if (g.state === "pending") return `${what} that ${one ? "doesn't" : "don't"} match their CV`;
    return `${what} that didn't match: ${g.state === "accepted" ? "the CV's taken" : "JobAdder's kept"}`;
  }
  return g.state === "accepted" ? `${what} fixed from the CV` : `${what} ${one ? "fix" : "fixes"} undone: JobAdder's kept`;
}

/** Why a value was sorted as it was, in plain words. */
export const REASONS: Record<Schemas["JobadderCvReason"], string> = {
  empty: "JobAdder had none",
  junk: "JobAdder's is not a name (a file name, a placeholder or an email)",
  fuller: "the CV's is fuller",
  style: "only capitals or spacing differ",
  newer: "the CV is newer than JobAdder's last update",
  mismatch: "not the same name: someone else's CV, or a different name?",
};

/** The groups in the order to work through them: conflicts first, then fixes in use, then the rest. */
export function orderGroups(groups: CvGroup[]): CvGroup[] {
  const rank = (g: CvGroup) => (g.kind === "conflict" ? 0 : 2) + (g.state === "pending" || (g.kind === "fix" && g.state === "accepted") ? 0 : 1);
  return [...groups].sort((a, b) => rank(a) - rank(b) || byField(a, b));
}

export async function getCvCheck(): Promise<Schemas["JobadderCvCheck"]> {
  return unwrap(await api.GET("/v1/jobadder/cv-check"));
}

/** Queues reading the archive: the free rules, and the paid AI for aiCvs of them (none unless given). */
export async function readArchiveCvs(again: boolean, aiCvs?: number): Promise<Schemas["JobadderCvReadQueued"]> {
  return unwrap(await api.POST("/v1/jobadder/cv-check/read", { body: aiCvs === undefined ? { again } : { again, aiCvs } }));
}

export async function listCvFixes(g: Pick<CvGroup, "field" | "kind" | "state">, after?: string): Promise<Schemas["JobadderCvFixList"]> {
  return unwrap(await api.GET("/v1/jobadder/cv-check/fixes", { params: { query: { field: g.field, kind: g.kind, state: g.state, after, limit: 50 } } }));
}

export async function decideCvFixes(d: CvDecision): Promise<number> {
  return unwrap(await api.POST("/v1/jobadder/cv-check/decide", { body: d })).changed;
}

export async function getPersonCvCheck(personId: string): Promise<Schemas["JobadderPersonCvCheck"]> {
  return unwrap(await api.GET("/v1/jobadder/people/{personId}/cv-check", { params: { path: { personId } } }));
}

/** The query of an archive person's check (their page's panel and header share it). */
export const personCvCheckQuery = (personId: string) => ({
  queryKey: [...cvCheckKey, "person", personId] as const,
  queryFn: () => getPersonCvCheck(personId),
});

/** The name they are (or will be) brought in by: their CV's, when that fix is in use. */
export function nameFromCv(check: Schemas["JobadderPersonCvCheck"] | undefined): string | undefined {
  return check?.fixes.find((f) => f.field === "name" && f.state === "accepted")?.cvValue;
}

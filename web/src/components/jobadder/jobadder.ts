// The JobAdder archive (1.196.0): an agency's history in JobAdder, kept as
// it was extracted, found beside candidates and opened read-only. These are
// the words and links every place that lists an archive person shares.
import { api, type Schemas, unwrap } from "../../api/client";

export type ArchiveFound = Schemas["JobadderPersonFound"];

/** Where an archive person's page is. */
export const archiveHref = (id: string) => `#/jobadder/${id}`;

/** The badge an archive person carries wherever they are listed. */
export function archiveBadge(lastActiveAt: string | null): string {
  return lastActiveAt ? `From JobAdder · last active ${String(new Date(lastActiveAt).getUTCFullYear())}` : "From JobAdder";
}

/**
 * Where a found archive person opens: their archive page, or the candidate they
 * became (found by JobAdder's name after their CV's name was used, 1.206.0).
 */
export const foundHref = (p: ArchiveFound) => (p.candidateId ? `#/candidates/${p.candidateId}` : archiveHref(p.id));

/** JobAdder's name beside the one shown, when their CV's name is shown (the CV check, 1.206.0). */
export const jobadderAlias = (p: ArchiveFound) => (p.jobadderName ? `JobAdder: ${p.jobadderName}` : "");

/** Archive people (not brought into HyPlug yet, or brought in under their CV's name) a search finds. */
export async function findArchive(q: string, limit: number): Promise<Schemas["JobadderPersonList"]> {
  return unwrap(await api.GET("/v1/jobadder/people", { params: { query: { q, limit } } }));
}

/** The records someone in HyPlug came from (1.262.0). */
export async function recordsOf(candidateId: string): Promise<ArchiveFound[]> {
  return unwrap(await api.GET("/v1/jobadder/people", { params: { query: { candidateId } } })).items;
}

/** A day as the archive shows it: 1 Feb 2023. */
export const archiveDay = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A field's place in the record, as a line: employment › current › position. */
export const fieldPath = (path: string[]) => path.join(" › ");

export type ArchiveShow = "all" | "new" | "in_hyplug" | "possible";

/** One page of the archive list (1.205.0): a search, a filter, and where the last page ended. */
export async function listArchive(q: string, show: ArchiveShow, after: number, limit: number): Promise<Schemas["JobadderPersonList"]> {
  return unwrap(await api.GET("/v1/jobadder/people", { params: { query: { q, show, after, limit } } }));
}

/** What showed someone in the archive is a candidate already, in words. */
export const MATCHED_BY: Record<string, string> = { email: "same email", linkedin: "same LinkedIn profile", phone: "same phone and name" };

/** "Already in HyPlug (same email)", or "Possible match (same phone, another name)". */
export function matchText(m: Schemas["JobadderMatch"]): string {
  const by = MATCHED_BY[m.by] ?? "same details";
  return m.possible ? `Possible match (${m.by === "phone" ? "same phone" : by}, another name)` : `Already in HyPlug (${by})`;
}

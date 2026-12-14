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

/** Archive people (not brought into HyPlug yet) a search finds. */
export async function findArchive(q: string, limit: number): Promise<Schemas["JobadderPersonList"]> {
  return unwrap(await api.GET("/v1/jobadder/people", { params: { query: { q, limit } } }));
}

/** A day as the archive shows it: 1 Feb 2023. */
export const archiveDay = (at: string) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A field's place in the record, as a line: employment › current › position. */
export const fieldPath = (path: string[]) => path.join(" › ");

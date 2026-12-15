// What the search for everything in the top bar (GlobalSearch) looks in:
// candidates by Kano's /find rules (several searches split on commas; each a
// name, an email or a whole phone number, optionally "name - company");
// companies; contacts; jobs by title, location or client; people kept in the
// JobAdder archive (1.196.0), badged. For people, names alike are offered too
// (for typos). The dashboard had a box for each until the top bar's took over
// (1.129.0).
import { useEffect, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { candidatesKey, companiesKey, contactsKey, jobadderKey, jobsKey } from "../api/keys";
import { archiveBadge, findArchive, foundHref, jobadderAlias } from "./jobadder/jobadder";

/** One result: where it opens, its name and a line about it. */
export type Hit = { id: string; href: string; name: string; detail: string; status?: Schemas["JobStatus"]; /** Where it is from, beside the name. */ badge?: string };
/** What one search found; a box with several searches shows a block for each, titled. */
export type Block = { title?: string; error?: string; note?: string; hits: Hit[]; similar: Hit[]; more: boolean };
export type Found = { blocks: Block[]; skipped: number };

export const SHOWN = 5;
const line = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");
const one = (hits: Hit[], similar: Hit[] = []): Found => ({ blocks: [{ hits, similar, more: hits.length === SHOWN }], skipped: 0 });

/** Names alike are worth asking for when the words found few people and the query has letters. */
const wantsSimilar = (q: string, found: number) => found < 3 && /\p{L}{3}/u.test(q);

function candidateHit(c: Schemas["CandidateFound"]): Hit {
  const e = c.employer;
  const where = e ? `${line(e.title, e.company)} (${e.current ? "works there now" : "worked there"})` : line(c.currentTitle, c.currentCompany);
  const score = c.score != null ? `${String(Math.round(c.score * 100))}% name match` : null;
  return { id: c.id, href: `#/candidates/${c.id}`, name: c.fullName, detail: line(score, where, c.email ?? c.phone) };
}

async function findCandidates(q: string): Promise<Found> {
  const found = unwrap(await api.GET("/v1/candidates/find", { params: { query: { q } } }));
  const several = found.searches.length > 1;
  return {
    skipped: found.skipped,
    blocks: found.searches.map((s) => ({
      title: several ? s.text : undefined,
      error: s.error ?? undefined, note: s.note ?? undefined, more: s.more,
      hits: s.items.map(candidateHit), similar: s.similar.map(candidateHit),
    })),
  };
}

async function findContacts(q: string): Promise<Found> {
  const get = async (similar: boolean) => unwrap(await api.GET("/v1/contacts", { params: { query: { q, limit: SHOWN, ...(similar ? { similar } : {}) } } })).items
    .map((c): Hit => ({ id: c.id, href: `#/contacts/${c.id}`, name: c.fullName, detail: line(line(c.title, c.companyName), c.email ?? c.mobile ?? c.phone) }));
  const hits = await get(false);
  return one(hits, wantsSimilar(q, hits.length) ? await get(true) : []);
}

async function findCompanies(q: string): Promise<Found> {
  const page = unwrap(await api.GET("/v1/companies", { params: { query: { q, limit: SHOWN } } }));
  return one(page.items.map((c) => ({ id: c.id, href: `#/companies/${c.id}`, name: c.name, detail: line(c.industry, c.city, c.website) })));
}

async function findJobs(q: string): Promise<Found> {
  const page = unwrap(await api.GET("/v1/jobs", { params: { query: { q, limit: SHOWN } } }));
  return one(page.items.map((j) => ({ id: j.id, href: `#/jobs/${j.id}`, name: j.title, detail: line(j.companyName, j.location), status: j.status })));
}

async function findArchived(q: string): Promise<Found> {
  const page = await findArchive(q, SHOWN);
  return one(page.items.map((p) => ({ id: p.id, href: foundHref(p), name: p.fullName, badge: p.candidateId ? "In HyPlug" : archiveBadge(p.lastActiveAt),
    detail: line(jobadderAlias(p), line(p.currentTitle, p.currentEmployer), p.email ?? p.phone) })));
}

export type Box = { label: string; list: string; key: readonly unknown[]; find: (q: string) => Promise<Found>; hint: string; tip?: string };

export const BOXES: { permission: Permission; box: Box }[] = [
  { permission: "candidates:read", box: { label: "Candidates", list: "#/candidates", key: candidatesKey, find: findCandidates, hint: "Name, email or phone", tip: "Several at once: separate them with commas" } },
  { permission: "candidates:read", box: { label: "From JobAdder", list: "#/candidates", key: jobadderKey, find: findArchived, hint: "Name, email or phone" } },
  { permission: "jobs:read", box: { label: "Jobs", list: "#/jobs", key: jobsKey, find: findJobs, hint: "Title, location or client" } },
  { permission: "companies:read", box: { label: "Companies", list: "#/companies", key: companiesKey, find: findCompanies, hint: "Name or phone" } },
  { permission: "contacts:read", box: { label: "Contacts", list: "#/contacts", key: contactsKey, find: findContacts, hint: "Name, email or phone" } },
];

/** text once it has stopped changing for ms (a search as typed, not each key). */
export function useSettled(text: string, ms = 250): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => { setSettled(text); }, ms);
    return () => { clearTimeout(timer); };
  }, [text, ms]);
  return settled;
}

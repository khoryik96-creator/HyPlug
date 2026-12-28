// The names likely to be said on a call: who it is with, where they worked,
// the clients of the jobs they are on, or a client's candidates and contacts,
// and who calls. They go with each part of the recording, so its words have
// them as HyPlug spells them, in English and beside Malay words (1.292.0).
// They are for that one reading: the server keeps them nowhere. A name that
// is not among them is written as it was heard, as before.
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { loadApplications } from "../../api/applications";
import { api, type Candidate, type JobOrder, type Permission, type Schemas, unwrap } from "../../api/client";
import { candidateApplicationsKey, candidateKey, contactKey, jobApplicationsKey, jobKey } from "../../api/keys";
import { companyQuery, contactsQuery, openJobsQuery } from "../ofCompany";
import { liveApplications } from "../whereNowRules";

type Application = Schemas["Application"];
type Name = string | null | undefined;

/** The record a call or a note is about; name: what the page calls it, for one it has not loaded. */
export interface CallAbout { type: Schemas["NoteSubjectType"]; id: string; name?: string | undefined }
/** Reads the names of a call. */
export type AskNames = () => Promise<string[]>;

/** As many names as the server takes with a recording, each of at most so many letters. */
export const MAX_NAMES = 60;
export const MAX_LETTERS = 80;
/** A client's jobs whose candidates may be talked about: its latest. */
const JOBS = 5;

/** Tidied, each once, a long one cut at a word; the first ones when there are too many. */
export function namesOf(names: readonly Name[]): string[] {
  const tidy = names.map((n) => (n ?? "").trim().replace(/\s+/g, " "))
    .map((n) => (n.length <= MAX_LETTERS ? n : n.slice(0, MAX_LETTERS + 1).replace(/ ?[^ ]*$/, "")));
  return [...new Set(tidy.filter(Boolean))].slice(0, MAX_NAMES);
}

const meQuery = queryOptions({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
const contactQuery = (id: string) => queryOptions({
  queryKey: contactKey(id),
  queryFn: async () => unwrap(await api.GET("/v1/contacts/{contactId}", { params: { path: { contactId: id } } })),
});
const applicationsQuery = (kind: "candidate" | "job", id: string) => queryOptions({
  queryKey: kind === "candidate" ? candidateApplicationsKey(id) : jobApplicationsKey(id),
  queryFn: ({ signal }: { signal: AbortSignal }) => loadApplications(kind, id, signal),
});

/**
 * The names for a call about a record, the likeliest first: as its page has
 * them, the rest asked for once. What cannot be read is left out. A candidate
 * and a job are only taken as loaded: reading one counts as a look at its pay.
 */
export async function callNames(client: QueryClient, { type, id, name }: CallAbout): Promise<string[]> {
  const orNone = <T,>(read: Promise<T>) => read.catch(() => null);
  const kept = { staleTime: Infinity };
  const me = await orNone(client.query({ ...meQuery, ...kept }));
  const may = (p: Permission) => me?.permissions.includes(p) ?? false;
  const us = [me?.user.name, me?.tenant.name];

  const applications = async (kind: "candidate" | "job", of: string): Promise<Application[]> =>
    (may("pipeline:read") ? (await orNone(client.query({ ...applicationsQuery(kind, of), ...kept })))?.items ?? [] : []);
  /** Those going on first, the furthest along before the others. */
  const ranked = (all: Application[]) => [...liveApplications(all), ...all];
  const contactsOf = async (companyId: string): Promise<Name[]> =>
    (may("contacts:read") ? (await orNone(client.query({ ...contactsQuery(companyId), ...kept }))) ?? [] : []).map((c) => c.fullName);
  /** The candidates a client may be told of, then its people. */
  const ofClient = async (companyId: string): Promise<Name[]> => {
    const contacts = contactsOf(companyId);
    const jobs = may("jobs:read") ? await orNone(client.query({ ...openJobsQuery(companyId), ...kept })) ?? [] : [];
    const latest = [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, JOBS);
    const on = await Promise.all(latest.map((j) => applications("job", j.id)));
    return [...liveApplications(on.flat()).map((a) => a.candidateName), ...await contacts];
  };

  if (type === "candidate") {
    const c = client.getQueryData<Candidate>(candidateKey(id));
    const clients = ranked(await applications("candidate", id)).map((a) => a.companyName);
    return namesOf([name, c?.fullName, ...us, c?.currentCompany, ...(c?.experience ?? []).map((w) => w.company), ...clients,
      ...(c?.education ?? []).map((e) => e.institution), c?.location]);
  }
  if (type === "contact") {
    const c = may("contacts:read") ? await orNone(client.query({ ...contactQuery(id), ...kept })) : null;
    return namesOf([name, c?.fullName, c?.companyName, ...us, ...(c ? await ofClient(c.companyId) : [])]);
  }
  if (type === "company") {
    const c = may("companies:read") ? await orNone(client.query({ ...companyQuery(id), ...kept })) : null;
    return namesOf([name, c?.name, ...us, ...await ofClient(id)]);
  }
  const job = client.getQueryData<JobOrder>(jobKey(id));
  const theirs = ranked(await applications("job", id)).map((a) => a.candidateName);
  return namesOf([job?.companyName, ...us, ...theirs, ...(job ? await contactsOf(job.companyId) : [])]);
}

/**
 * The names to send with a recording: asked for as it begins and again as
 * each part does (the page may have more by then), and never waited for.
 */
export function useNamesSaid(names?: AskNames) {
  const asked = useRef(names);
  useEffect(() => { asked.current = names; }, [names]);
  const said = useRef<string[]>([]);
  const ask = () => { asked.current?.().then((n) => { said.current = n; }, () => undefined); };
  return { ask, now: () => said.current };
}

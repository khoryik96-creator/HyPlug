// Add to HyPlug, in the LinkedIn companion's side panel (companion 1.15.0,
// HyPlug 1.150.0): the recruiter clicks it on a LinkedIn profile, the
// companion first asks this page whether it can take that profile (allowed,
// and not in HyPlug yet), then saves LinkedIn's own PDF of it and hands it
// here. Both the check and the import look across the whole company (a
// profile already in HyPlug, whoever may see them, is not added twice; who
// is named only to those who may see them). It is imported as any LinkedIn
// PDF is (kept with the Outlook and WhatsApp imports, so the bell shows it),
// with the profile's link, which the candidate keeps, and the candidate's
// Source is LinkedIn. The answer, once it is read, carries the candidate and their link.
// A job chosen in the side panel (1.187.0): the new person, or the one already
// here, is put on it with the user's own permissions, and the answer says so.
import type { QueryClient } from "@tanstack/react-query";

import { api, unwrap } from "../../api/client";
import type { ImportCheckAsk, LinkedInImportAsk } from "../../companion";
import { profilePage } from "../contactLinkedin";
import { importCvFile } from "../outlook/outlookCvImports";
import { fieldHelpers } from "../useFieldSettings";
import { fileFrom, followImport, type ImportAnswer, link } from "../whatsapp/whatsappImports";
import { type JobOutcome, putOnJob } from "./companionAsks";

/** The answer to the check before LinkedIn's PDF is saved: go ahead, or why not (already here, not allowed). */
export type CheckAnswer = { ready: true } | Imported | { error: string };
/** A profile imported or found, with the job asked for when there was one. */
type Imported = Extract<ImportAnswer, { status: string }> & { job?: JobOutcome };

const NOT_A_PROFILE = "This is not a person's LinkedIn profile.";
const NOT_ALLOWED = "Your role cannot import CVs in HyPlug.";
const COLLEAGUES = "Already in HyPlug: a colleague's candidate has this LinkedIn profile (ask who owns them).";
const STILL_READING = "HyPlug is still reading the CV: put them on the job from their page once it is read.";

/** The source a LinkedIn profile gets: LinkedIn (its key, or a source the company named so), even when hidden from new choices. */
export function linkedinSource(options: { key: string; label: string }[]): string {
  return options.find((o) => o.key === "linkedin")?.key ?? options.find((o) => /linked\s*in/i.test(o.label))?.key ?? "linkedin";
}

/** Who already has this profile, checked across the whole company as the import is; who only when the user may see them. */
async function already(page: string): Promise<Extract<ImportAnswer, { status: string }> | null> {
  const found = unwrap(await api.GET("/v1/cv-imports/linkedin-check", { params: { query: { linkedinUrl: page } } }));
  if (!found.inHyplug) return null;
  const id = found.candidateId ?? null;
  return id && found.candidateName
    ? { status: "duplicate", candidateId: id, candidateName: found.candidateName, url: link(`#/candidates/${encodeURIComponent(id)}`) }
    : { status: "duplicate", url: link("#/candidates"), why: COLLEAGUES };
}

/** The answer with the job asked for (jobId): the candidate put on it, or why not. */
async function onJob(answer: Extract<ImportAnswer, { status: string }>, jobId: string | undefined): Promise<Imported> {
  if (!jobId) return answer;
  if (!answer.candidateId) {
    const why = answer.status === "duplicate" ? COLLEAGUES : answer.status === "reading" ? STILL_READING : "No candidate was added to put on it.";
    return { ...answer, job: { added: false, title: "", why } };
  }
  return { ...answer, job: await putOnJob(jobId, answer.candidateId) };
}

/** Whether this page can take the profile: answered before its PDF is saved, so nothing is saved for nothing. */
export async function checkLinkedIn(ask: ImportCheckAsk): Promise<CheckAnswer> {
  const page = profilePage(ask.linkedinUrl);
  if (!page) return { error: NOT_A_PROFILE };
  const me = unwrap(await api.GET("/v1/me"));
  if (!me.permissions.includes("intake:create")) return { error: NOT_ALLOWED };
  const found = await already(page);
  return found ? onJob(found, ask.jobId) : { ready: true }; // already here: put on the job chosen
}

/** Imports the profile's PDF and waits for it to be read (3 minutes at most). */
export async function answerLinkedInImport(client: QueryClient, ask: LinkedInImportAsk, wait?: { total: number; every: number }): Promise<ImportAnswer> {
  const page = profilePage(ask.linkedinUrl);
  if (!page) return { error: NOT_A_PROFILE };
  const file = fileFrom(ask, "LinkedIn profile.pdf");
  if (!file) return { error: "LinkedIn's PDF could not be read, or it is over 20 MB." };
  const me = unwrap(await api.GET("/v1/me"));
  if (!me.permissions.includes("intake:create")) return { error: NOT_ALLOWED };
  const found = await already(page); // added meanwhile (another tab): said at once
  if (found) return onJob(found, ask.jobId);
  const settings = unwrap(await api.GET("/v1/settings/fields"));
  const source = linkedinSource(fieldHelpers(settings).options("candidate_source", "linkedin"));
  const entry = await importCvFile(client, {
    userId: me.user.id, messageId: `linkedin:${page}`, attachmentId: file.name, fileName: file.name, source,
    file: () => Promise.resolve(file), linkedinUrl: page,
  });
  const done = await followImport(entry, wait);
  return "status" in done ? onJob(done, ask.jobId) : done;
}

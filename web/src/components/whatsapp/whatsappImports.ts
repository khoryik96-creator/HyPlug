// Import CV and Create job from a WhatsApp Web chat (1.117.0), a LinkedIn
// message or a file dropped on Owl (1.177.0): the companion hands this page
// the file the recruiter clicked (with the chat's name and number). A CV is imported as Outlook's Import CV does (kept with those
// imports, so the bell shows it), and the answer, once it is read, carries
// the candidate and their link; a job description opens Add job filled in
// from it, as Outlook's Create job does.
import type { QueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import type { CompanionImportAsk, WhatsAppImportAsk } from "../../companion";
import { handJd } from "../jdHandover";
import { type CvImportEntry, emailSource, importCvFile, noteCvImport } from "../outlook/outlookCvImports";
import { fieldHelpers } from "../useFieldSettings";

/** What the companion is told: the candidate (or the job form) and the address to open, or why not. */
export type ImportAnswer =
  | { status: Schemas["CvImportItemStatus"]; candidateId?: string; candidateName?: string; url?: string; why?: string }
  | { opened: true; url: string }
  | { error: string };

const MAX_BYTES = 20 * 1024 * 1024;
const WAIT_MS = 3 * 60_000;
const POLL_MS = 3000;

/** A CV's file types, by the type the file came with, and as a name ends (not a sender's "Ahmad.Ali" or "jobstreet.com"). */
const KINDS: Record<string, string> = {
  "application/pdf": "pdf", "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.oasis.opendocument.text": "odt", "application/rtf": "rtf", "text/plain": "txt",
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/tiff": "tiff", "image/bmp": "bmp",
};
const FILE_NAME = /\.(pdf|docx?|odt|rtf|txt|jpe?g|png|webp|heic|heif|tiff?|bmp)$/i;

/**
 * The file's name: as WhatsApp gave it when it is a file's ("Siti_CV.pdf"), else
 * from the chat ("CV from Siti Aminah on WhatsApp.pdf"), which names the
 * candidate until their CV is read. An older companion could send the
 * "5 pages" under the file's name, which then named the candidate (1.148.1).
 */
export function nameOf(ask: WhatsAppImportAsk): string {
  const given = ask.file.name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 200);
  if (FILE_NAME.test(given)) return given;
  const kind = KINDS[ask.file.type] ?? "pdf";
  if (ask.from === "owl") return `${given || "File dropped on Owl"}.${kind}`;
  const where = ask.from === "linkedin-message" ? "LinkedIn" : "WhatsApp";
  const who = (ask.chat.name || "").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || `a ${where} chat`;
  return `CV from ${who} on ${where}.${kind}`;
}

/** The file from its base64 (a WhatsApp file named by nameOf, another by its own name or fallback), or null when it is not one (or too big). */
export function fileFrom(ask: Pick<CompanionImportAsk, "file"> | WhatsAppImportAsk, fallback = "Imported file"): File | null {
  try {
    const bytes = Uint8Array.from(atob(ask.file.data), (c) => c.charCodeAt(0));
    if (bytes.length === 0 || bytes.length > MAX_BYTES) return null;
    const given = ask.file.name.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 200);
    const name = "chat" in ask ? nameOf(ask) : given || fallback;
    return new File([bytes], name, { type: ask.file.type || "application/octet-stream" });
  } catch {
    return null;
  }
}

/** The source a CV from WhatsApp gets: WhatsApp, if the company's list has it, else as from an email. */
export function whatsappSource(options: { key: string; label: string }[]): string {
  return options.find((o) => o.key === "whatsapp" || /whatsapp/i.test(o.label))?.key ?? emailSource(options);
}

/** The source a CV gets by where it came from: WhatsApp's, LinkedIn's (a LinkedIn message), or as from an email (dropped on Owl). */
export function sourceFrom(from: WhatsAppImportAsk["from"], options: { key: string; label: string }[]): string {
  if (from === "linkedin-message") return options.find((o) => o.key === "linkedin" || /linkedin/i.test(o.label))?.key ?? emailSource(options);
  if (from === "owl") return emailSource(options);
  return whatsappSource(options);
}

const pause = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** This HyPlug's address for a page in it ("#/candidates/…"). */
export const link = (path: string) => `${window.location.origin}/${path}`;

/** Answers one ask: imports the CV and waits for it to be read (3 minutes at most), or opens Add job. */
export async function answerImport(client: QueryClient, ask: WhatsAppImportAsk, wait = { total: WAIT_MS, every: POLL_MS }): Promise<ImportAnswer> {
  const file = fileFrom(ask);
  if (!file) return { error: "The file could not be read, or it is over 20 MB." };
  const me = unwrap(await api.GET("/v1/me"));
  if (ask.what === "job") {
    if (!me.permissions.includes("jobs:create")) return { error: "Your role cannot add jobs in HyPlug." };
    handJd(file);
    window.location.hash = "#/jobs";
    return { opened: true, url: link("#/jobs") };
  }
  if (!me.permissions.includes("intake:create")) return { error: "Your role cannot import CVs in HyPlug." };
  const settings = unwrap(await api.GET("/v1/settings/fields"));
  const source = sourceFrom(ask.from, fieldHelpers(settings).options("candidate_source", null));
  const entry = await importCvFile(client, {
    userId: me.user.id, messageId: `${ask.from ?? "whatsapp"}:${ask.chat.number || ask.chat.name}`, attachmentId: ask.key || file.name,
    fileName: file.name, source, file: () => Promise.resolve(file),
    // The chat's name and number go to HyPlug: the number is the candidate's when the name agrees with the CV's (1.192.0).
    sender: { name: ask.chat.name, phone: ask.chat.number },
  });
  return followImport(entry, wait);
}

/**
 * Follows an imported CV until it is read (as the bell does; 3 minutes at
 * most), then says what became of it: the candidate and their link, or why
 * it failed. Shared with a LinkedIn profile's PDF (1.150.0).
 */
export async function followImport(entry: CvImportEntry, wait = { total: WAIT_MS, every: POLL_MS }): Promise<ImportAnswer> {
  if (entry.status === "error" || !entry.importId) return { error: entry.error ?? "The CV could not be imported." };
  for (let waited = 0; ; waited += wait.every) {
    const item = unwrap(await api.GET("/v1/cv-imports/{cvImportId}", { params: { path: { cvImportId: entry.importId } } })).items
      .find((i) => i.id === entry.itemId);
    if (!item) return { error: "This import is no longer available." };
    noteCvImport(entry, item);
    if (item.status === "failed") return { error: item.error ?? "The CV could not be read." };
    if (item.status !== "reading" || waited >= wait.total) {
      return {
        status: item.status, candidateId: item.candidateId ?? undefined, candidateName: item.candidateName ?? undefined,
        url: item.candidateId ? link(`#/candidates/${encodeURIComponent(item.candidateId)}`) : link("#/candidates"),
        ...(item.status === "duplicate" && item.error ? { why: item.error } : {}),
      };
    }
    await pause(wait.every);
  }
}

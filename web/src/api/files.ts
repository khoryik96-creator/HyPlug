// Document files are fetched with the user's token (an <iframe> or a plain
// link cannot send it) and handed to the browser as blob URLs.
import { getToken } from "../auth";
import { browserShows } from "../fileShown";
import { type Document, type Schemas, throwFor } from "./client";

export async function uploadCandidateDocument(candidateId: string, source: Schemas["DocumentSource"], file: Blob, fileName: string, replace: string[] = []): Promise<Schemas["Document"]> {
  const body = new FormData();
  body.append("source", source);
  body.append("file", file, fileName);
  for (const id of replace) body.append("replaceDocumentIds", id);
  const res = await fetch(`/v1/candidates/${encodeURIComponent(candidateId)}/documents`, {
    method: "POST",
    body,
    headers: { Authorization: `Bearer ${getToken() ?? ""}` },
  });
  if (!res.ok) await throwFor(res);
  return await res.json() as Schemas["Document"];
}

/** Uploads a receipt as a new draft claim (it is read in the background). */
export async function uploadClaimReceipt(file: Blob, fileName: string): Promise<Schemas["Claim"]> {
  const body = new FormData();
  body.append("file", file, fileName);
  const res = await fetch("/v1/claims", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  return await res.json() as Schemas["Claim"];
}

/**
 * Sends a recording to be read into text (dictation); ask for it until done
 * or failed. waitSeconds: how long the sender waits for the words; one the
 * server reaches later is not read (nobody waits for it), so a backlog never
 * holds up new recordings. keep: a part of a recorded call, whose recording
 * the server keeps to read again should it not be read in time. names: those
 * that may be said in it, for this reading only (dictation/callNames.ts).
 */
export async function uploadDictation(file: Blob, language: Schemas["DictationLanguage"], waitSeconds: number,
  { keep = false, names = [] }: { keep?: boolean; names?: readonly string[] } = {}): Promise<Schemas["Dictation"]> {
  const body = new FormData();
  body.append("language", language);
  body.append("waitSeconds", String(Math.round(waitSeconds)));
  if (keep) body.append("keep", "true");
  for (const name of names) body.append("names", name);
  body.append("file", file, file.type.includes("mp4") ? "speech.m4a" : "speech.webm");
  const res = await fetch("/v1/dictations", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  return await res.json() as Schemas["Dictation"];
}

export async function fetchDocumentFile(doc: Pick<Document, "id" | "contentType">): Promise<Blob> {
  const res = await fetch(`/v1/documents/${doc.id}/file`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res); // throws the API's error
  // The server sends octet-stream; the stored type lets the browser show PDFs.
  return new Blob([await res.arrayBuffer()], { type: doc.contentType });
}

/** A Word document's PDF copy (for previewing it as it looks). */
export async function fetchDocumentPdf(id: string): Promise<Blob> {
  const res = await fetch(`/v1/documents/${id}/pdf`, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  return new Blob([await res.arrayBuffer()], { type: "application/pdf" });
}

/** Where a document is seen in the app as it looks: the PDF or picture itself, or an Office file's PDF copy
 * once made; null when there is nothing to show (it is downloaded instead), as with a picture browsers cannot
 * draw (an iPhone's HEIC, a TIFF scan). */
export function previewOf(id: string, contentType: string, pdfStatus: Document["pdfStatus"]): { path: string; type: string } | null {
  if (browserShows(contentType)) return { path: `/v1/documents/${id}/file`, type: contentType };
  return pdfStatus === "ready" ? { path: `/v1/documents/${id}/pdf`, type: "application/pdf" } : null;
}

/** A file the API serves, as a blob of the given type (to show it in the app). */
export async function fetchFile(path: string, type: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken() ?? ""}` }, signal });
  if (!res.ok) await throwFor(res);
  return new Blob([await res.arrayBuffer()], { type });
}

export function outlookAttachmentFilePath(messageId: string, attachmentId: string): string {
  return `/v1/outlook/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/file`;
}

/** Where the PDF made of a Word attachment is asked for (POST) and read (GET). */
export function outlookAttachmentPdfPath(messageId: string, attachmentId: string): string {
  return `/v1/outlook/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/pdf`;
}

/** How long a preview is waited for before the viewer says to download the file instead. */
export const MADE_WAIT_MS = 120_000;

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * A file the server makes when asked (the PDF of a Word attachment, as Outlook
 * previews one): asked for at path until it is made, then fetched from there.
 * Throws why it could not be made, or that it is taking too long.
 */
export async function fetchMadeFile(path: string, type: string, signal?: AbortSignal, wait = pause): Promise<Blob> {
  const started = Date.now();
  for (let tries = 1; ; tries++) {
    const res = await fetch(path, { method: "POST", headers: { Authorization: `Bearer ${getToken() ?? ""}` }, signal });
    if (!res.ok) await throwFor(res);
    const made = await res.json() as Schemas["OutlookAttachmentPdf"];
    if (made.status === "ready") return fetchFile(path, type, signal);
    if (made.status === "failed") {
      throw new Error(`No preview could be made of this file${made.error ? ` (${made.error})` : ""}. Download it to open it in Word.`);
    }
    if (Date.now() - started > MADE_WAIT_MS) throw new Error("The preview is taking a while. Download the file to open it, or try again in a minute.");
    await wait(Math.min(500 * tries, 2000));
  }
}

/** Every file attachment of a message in one .zip (Download all). */
export function outlookAttachmentsZipPath(messageId: string): string {
  return `/v1/outlook/messages/${encodeURIComponent(messageId)}/attachments/zip`;
}

export async function uploadOutlookDraftFile(messageId: string, version: string, file: File): Promise<Schemas["OutlookDraft"]> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`/v1/outlook/drafts/${encodeURIComponent(messageId)}/attachments?version=${encodeURIComponent(version)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${getToken() ?? ""}` },
    body,
  });
  if (!res.ok) await throwFor(res);
  return await res.json() as Schemas["OutlookDraft"];
}

/** Saves a file the API serves (e.g. an interview's calendar entry) under the given name. */
export async function downloadFrom(path: string, fileName: string, type: string): Promise<void> {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
  const a = Object.assign(window.document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}

/** Saves the document's file under its original name. */
export async function downloadDocument(doc: Pick<Document, "id" | "contentType" | "fileName">): Promise<void> {
  const url = URL.createObjectURL(await fetchDocumentFile(doc));
  const a = Object.assign(window.document.createElement("a"), { href: url, download: doc.fileName });
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}

/** The PDF copy's name: the Word file's, ending .pdf. */
export function pdfName(fileName: string): string {
  return `${fileName.replace(/\.(docx?|odt|rtf)$/i, "")}.pdf`;
}

/** Saves a Word document's PDF copy (a formatted CV as PDF), named after it. */
export async function downloadDocumentPdf(doc: Pick<Document, "id" | "fileName">): Promise<void> {
  const url = URL.createObjectURL(await fetchDocumentPdf(doc.id));
  const a = Object.assign(window.document.createElement("a"), { href: url, download: pdfName(doc.fileName) });
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}

/**
 * Downloads an export (a GET with the list's filters, or a POST with a
 * search) and saves it under the name the API gives (Content-Disposition).
 */
export async function downloadExport(path: string, body?: unknown): Promise<void> {
  const headers: Record<string, string> = { Authorization: `Bearer ${getToken() ?? ""}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) await throwFor(res);
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const named = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename="?([^";]+)"?/i.exec(disposition)?.[1];
  const fileName = named ? decodeURIComponent(named) : plain ?? "export";
  const url = URL.createObjectURL(new Blob([await res.arrayBuffer()], { type: res.headers.get("Content-Type") ?? "application/octet-stream" }));
  const a = Object.assign(window.document.createElement("a"), { href: url, download: fileName });
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); }, 10_000);
}

/** What is said with a reference file (1.158.0): all optional. */
export interface ReferenceFields { refereeName: string; refereeRole: string; note: string }

/**
 * Records a reference check from the file the referee sent: the file kept on
 * the candidate's CV and files as a reference, and its (sensitive) note, in
 * one action; if either fails, neither is kept.
 */
export async function recordReferenceFile(candidateId: string, file: File, fields: ReferenceFields, saveKey: string): Promise<Schemas["Note"]> {
  const body = new FormData();
  body.append("candidateId", candidateId);
  body.append("saveKey", saveKey); // sent again, kept once
  const add = (name: string, value: string) => { if (value.trim()) body.append(name, value.trim()); };
  add("refereeName", fields.refereeName);
  add("refereeRole", fields.refereeRole);
  add("note", fields.note);
  body.append("file", file, file.name);
  const res = await fetch("/v1/notes/reference-file", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
  return await res.json() as Schemas["Note"];
}

/** What is given to Bola to read for a company: pasted text or a file. */
export type ToRead = { text: string } | { file: File };

async function readFor(companyId: string, of: "benefits" | "terms", what: ToRead): Promise<unknown> {
  const body = new FormData();
  if ("text" in what) body.append("text", what.text);
  else body.append("file", what.file, what.file.name);
  const res = await fetch(`/v1/companies/${encodeURIComponent(companyId)}/${of}/readings`, {
    method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` },
  });
  if (!res.ok) await throwFor(res);
  return await res.json();
}

/** Bola reads a client's benefits (1.249.0): pasted text or a dropped file; ask for the reading until done or failed. */
export const readCompanyBenefits = async (companyId: string, what: ToRead) =>
  await readFor(companyId, "benefits", what) as Schemas["CompanyBenefitsReading"];

/** Bola reads a client's terms of business the same way (1.270.0). */
export const readCompanyTerms = async (companyId: string, what: ToRead) =>
  await readFor(companyId, "terms", what) as Schemas["CompanyTermsReading"];

/** Keeps a file with a client's terms or benefits (its documents). */
export async function keepCompanyDocument(companyId: string, section: Schemas["CompanyDocumentSection"], file: File): Promise<void> {
  const body = new FormData();
  body.append("section", section);
  body.append("file", file, file.name);
  const res = await fetch(`/v1/companies/${encodeURIComponent(companyId)}/documents`, {
    method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` },
  });
  if (!res.ok) await throwFor(res);
}

/** Keeps a file with a contact, a job or a placement (1.304.0). */
export async function addRecordFile(subjectType: Schemas["AttachmentSubjectType"], subjectId: string, file: File): Promise<void> {
  const body = new FormData();
  body.append("subjectType", subjectType);
  body.append("subjectId", subjectId);
  body.append("file", file, file.name);
  const res = await fetch("/v1/attachments", { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (!res.ok) await throwFor(res);
}

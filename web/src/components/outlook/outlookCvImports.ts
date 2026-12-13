// CVs imported from Outlook attachments (and from WhatsApp chats, 1.117.0), followed from the click to the
// candidate: in progress (orange), done (green) or failed (red). What was
// imported from which message is kept in this browser (the ids, the file's
// name and the outcome, per person, the latest 100), so the message, the
// button and the notifications bell show it again later; the outcome
// and the candidate come from the import itself.
import { type QueryClient, useQuery } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";

import { api, type Schemas, throwFor, unwrap } from "../../api/client";
import { fetchFile, outlookAttachmentFilePath } from "../../api/files";
import { cvImportsKey } from "../../api/keys";
import { getToken, signInChangedSince } from "../../auth";

type ItemStatus = Schemas["CvImportItemStatus"];

/** One attachment imported (or being imported), as kept in this browser. */
export type CvImportEntry = {
  userId: string;
  messageId: string;
  attachmentId: string;
  fileName: string;
  /** uploading: the file is on its way; then the import's own status; error: it could not be sent. */
  status: "uploading" | ItemStatus | "error";
  importId?: string;
  itemId?: string;
  candidateId?: string;
  error?: string;
  at: string;
  /** When it was seen to be done here: green for a while after (DONE_GREEN_MS), then only the tick stays. */
  doneAt?: string;
  /** Looked at in the bell: no longer counted there. */
  seen: boolean;
};

/** An entry with what the import says now (the candidate's name is never kept in the browser). */
export type CvImportView = CvImportEntry & { candidateName?: string };

export type CvImportState = "importing" | "done" | "failed";

export function stateOf(status: CvImportEntry["status"]): CvImportState {
  if (status === "uploading" || status === "reading") return "importing";
  return status === "failed" || status === "error" ? "failed" : "done";
}

/** How long a CV made shows green (the message's outline, the button's): five minutes, then only the tick stays. */
export const DONE_GREEN_MS = 5 * 60_000;

/** Done, and recently enough to show green. */
export function freshlyDone(e: CvImportEntry, now: number): boolean {
  return stateOf(e.status) === "done" && e.doneAt !== undefined && now - Date.parse(e.doneAt) < DONE_GREEN_MS;
}

/** What the message's imports add up to: in progress first, then a failure, then done for a while
 * (green for DONE_GREEN_MS after it was made; after that the message is plain again). */
export function messageState(views: CvImportView[], messageId: string, now = Date.now()): CvImportState | undefined {
  const mine = views.filter((v) => v.messageId === messageId);
  if (mine.some((v) => stateOf(v.status) === "importing")) return "importing";
  if (mine.some((v) => stateOf(v.status) === "failed")) return "failed";
  return mine.some((v) => freshlyDone(v, now)) ? "done" : undefined;
}

/** Now, moved on when the soonest green of these imports ends (so it fades without a click). */
export function useGreenClock(views: CvImportEntry[]): number {
  const [now, setNow] = useState(() => Date.now());
  const ends = views.filter((v) => freshlyDone(v, now) && v.doneAt).map((v) => Date.parse(v.doneAt ?? "") + DONE_GREEN_MS);
  const next = ends.length ? Math.min(...ends) : 0;
  useEffect(() => {
    if (!next) return;
    const t = window.setTimeout(() => { setNow(Date.now()); }, Math.max(0, next - Date.now()) + 50);
    return () => { window.clearTimeout(t); };
  }, [next]);
  return now;
}

const KEY = "hiringplug.outlook.cvImports";
const KEEP = 100;
/** Files on their way from this page (a key per attachment). */
const sending = new Set<string>();
const keyOf = (e: Pick<CvImportEntry, "userId" | "messageId" | "attachmentId">) => `${e.userId} ${e.messageId} ${e.attachmentId}`;
/** Longer than a file takes to send: one still "on its way", not from this page, was cut off (the tab closed). */
const SEND_LIMIT = 2 * 60_000;
const INTERRUPTED = "The import was interrupted before the file was sent. Try again.";

/** An entry as it now stands: one cut off on its way (not sent from this page, and long since) is failed. */
function current(e: CvImportEntry, now: number): CvImportEntry {
  if (e.status !== "uploading" || sending.has(keyOf(e)) || now - Date.parse(e.at) < SEND_LIMIT) return e;
  return { ...e, status: "error", error: INTERRUPTED };
}
const listeners = new Set<() => void>();
let entries: CvImportEntry[] = [];
entries = load();

function load(): CvImportEntry[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    return Array.isArray(parsed) ? (parsed as CvImportEntry[]).map((e) => current(e, now)) : [];
  } catch {
    return [];
  }
}

function save(next: CvImportEntry[]) {
  entries = next.slice(-KEEP);
  try { window.localStorage.setItem(KEY, JSON.stringify(entries)); } catch { /* only a convenience */ }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) entries = load(); // what other tabs saved while nothing here followed it
  listeners.add(listener);
  const other = (e: StorageEvent) => { if (e.key === KEY) { entries = load(); listener(); } }; // another tab
  window.addEventListener("storage", other);
  return () => { listeners.delete(listener); window.removeEventListener("storage", other); };
}

const same = (e: CvImportEntry, userId: string, messageId: string, attachmentId: string) =>
  e.userId === userId && e.messageId === messageId && e.attachmentId === attachmentId;

function update(userId: string, messageId: string, attachmentId: string, change: Partial<CvImportEntry>) {
  const now = new Date().toISOString();
  save(entries.map((e) => {
    if (!same(e, userId, messageId, attachmentId)) return e;
    const next = { ...e, ...change };
    // Just done: its green starts now.
    return stateOf(next.status) === "done" && stateOf(e.status) !== "done" ? { ...next, doneAt: now } : next;
  }));
}

/** For tests: forget everything. */
export function resetCvImports() { save([]); }

/** The candidate source a CV from an email gets: Direct, if the company has it. */
export function emailSource(options: { key: string }[]): string {
  return options.find((o) => o.key === "direct")?.key ?? options.find((o) => o.key === "other")?.key ?? options[0]?.key ?? "direct";
}

/**
 * Imports an Outlook attachment as a candidate: fetched from Outlook, then
 * sent to a new import. Runs on when the message is closed; the outcome is
 * followed by useCvImports.
 */
export async function importOutlookCv(client: QueryClient, { userId, messageId, attachmentId, fileName, source, sender }: {
  userId: string; messageId: string; attachmentId: string; fileName: string; source: string; sender?: Sender;
}): Promise<void> {
  await importCvFile(client, { userId, messageId, attachmentId, fileName, source, sender,
    file: () => fetchFile(outlookAttachmentFilePath(messageId, attachmentId), "application/octet-stream") });
}

/**
 * Who sent a file: an email's sender (their name and address) or a WhatsApp
 * chat (its name and number). The server takes the address or number as the
 * candidate's only when the name agrees with the CV's: it finds them already
 * in HyPlug by it, and fills an empty email or phone with it (1.192.0).
 */
export type Sender = { name: string; phone?: string; email?: string };

/**
 * Imports a file as a candidate (an Outlook attachment, or a file from a
 * WhatsApp chat the companion handed over: 1.117.0), kept with the others
 * so the bell and the button show how it goes. messageId and attachmentId
 * name where it came from. linkedinUrl: the LinkedIn profile a LinkedIn PDF
 * was saved from (1.150.0), kept by the candidate and checked for by the
 * server. sender: who sent it (1.192.0). Returns the entry as it stands once sent.
 */
export async function importCvFile(client: QueryClient, { userId, messageId, attachmentId, fileName, source, file, linkedinUrl, sender }: {
  userId: string; messageId: string; attachmentId: string; fileName: string; source: string; file: () => Promise<Blob>; linkedinUrl?: string; sender?: Sender;
}): Promise<CvImportEntry> {
  const entry: CvImportEntry = { userId, messageId, attachmentId, fileName, status: "uploading", at: new Date().toISOString(), seen: false };
  save([...entries.filter((e) => !same(e, userId, messageId, attachmentId)), entry]);
  const token = getToken();
  sending.add(keyOf(entry));
  try {
    const blob = await file();
    if (signInChangedSince(token)) throw new Error("Your sign-in changed. Open the message again to import this CV.");
    const imp = unwrap(await api.POST("/v1/cv-imports", { body: { source } }));
    const body = new FormData();
    body.append("file", new File([blob], fileName, { type: blob.type }));
    if (linkedinUrl) body.append("linkedinUrl", linkedinUrl);
    for (const [field, value] of senderFields(sender)) body.append(field, value);
    const res = await fetch(`/v1/cv-imports/${encodeURIComponent(imp.id)}/files`, { method: "POST", body, headers: { Authorization: `Bearer ${getToken() ?? ""}` } }); // the newest token: a renewal may have replaced the first
    if (!res.ok) await throwFor(res);
    const item = (await res.json()) as Schemas["CvImportItem"];
    update(userId, messageId, attachmentId, {
      importId: imp.id, itemId: item.id, status: item.status, candidateId: item.candidateId ?? undefined, error: item.error ?? undefined,
    });
  } catch (e) {
    update(userId, messageId, attachmentId, { status: "error", error: e instanceof Error ? e.message : String(e) });
  } finally {
    sending.delete(keyOf(entry));
  }
  void client.invalidateQueries({ queryKey: outlookCvImportsKey });
  void client.invalidateQueries({ queryKey: cvImportsKey });
  return entries.find((e) => same(e, userId, messageId, attachmentId)) ?? entry;
}

/** The form fields saying who sent a file: only with a name, and an address or number to go with it. */
export function senderFields(sender?: Sender): [string, string][] {
  const name = sender?.name.trim().slice(0, 200) ?? "";
  const phone = sender?.phone?.trim().slice(0, 40) ?? "";
  const email = sender?.email?.trim().slice(0, 320) ?? "";
  if (!name || (!phone && !email)) return [];
  return [["senderName", name], ...(phone ? [["senderPhone", phone] as [string, string]] : []), ...(email ? [["senderEmail", email] as [string, string]] : [])];
}

/** Keeps what an import says now (its status, the candidate, why it failed) with the entry. */
export function noteCvImport(e: CvImportEntry, item: Schemas["CvImportItem"]) {
  update(e.userId, e.messageId, e.attachmentId, { status: item.status, candidateId: item.candidateId ?? undefined, error: item.error ?? undefined });
}

export const outlookCvImportsKey = ["outlook", "cv-imports"] as const;

/** Marks every import shown in the bell as looked at. */
export function markCvImportsSeen(userId: string) {
  if (entries.some((e) => e.userId === userId && !e.seen && stateOf(e.status) !== "importing")) {
    save(entries.map((e) => (e.userId === userId && stateOf(e.status) !== "importing" ? { ...e, seen: true } : e)));
  }
}

/** The imports' files, from the person's latest imports, and each one still being read that is not among them. */
async function importItems(following: CvImportEntry[]): Promise<Schemas["CvImportItem"][]> {
  const items = unwrap(await api.GET("/v1/cv-imports")).items.flatMap((i) => i.items);
  const missing = [...new Set(following.filter((e) => e.importId && !items.some((it) => it.id === e.itemId)).map((e) => e.importId ?? ""))].slice(0, 10);
  for (const cvImportId of missing) {
    const res = await api.GET("/v1/cv-imports/{cvImportId}", { params: { path: { cvImportId } } });
    if (res.response.status === 404) {
      for (const e of following.filter((f) => f.importId === cvImportId)) {
        update(e.userId, e.messageId, e.attachmentId, { status: "error", error: "This import is no longer available." });
      }
    } else items.push(...unwrap(res).items);
  }
  return items;
}

/** The signed-in person's Outlook CV imports, newest last, with what each import says now. */
export function useCvImports(userId: string | undefined): CvImportView[] {
  const all = useSyncExternalStore(subscribe, () => entries);
  const mine = all.filter((e) => e.userId === userId);
  const reading = mine.filter((e) => e.importId && stateOf(e.status) === "importing");
  const live = useQuery({
    queryKey: outlookCvImportsKey,
    enabled: mine.some((e) => e.importId),
    // Read again only while one is being read: a finished import does not change.
    refetchInterval: reading.length ? 3000 : false,
    staleTime: reading.length ? 0 : 5 * 60_000,
    refetchOnWindowFocus: reading.length > 0,
    queryFn: async () => {
      const items = await importItems(reading);
      // Keeps the outcome, so it shows once the import is no longer among the latest.
      for (const e of entries) {
        const item = items.find((it) => it.id === e.itemId);
        if (item && (item.status !== e.status || (item.candidateId ?? undefined) !== e.candidateId)) {
          update(e.userId, e.messageId, e.attachmentId, { status: item.status, candidateId: item.candidateId ?? undefined, error: item.error ?? undefined });
        }
      }
      return items;
    },
  });
  return mine.map((e) => {
    const item = live.data?.find((it) => it.id === e.itemId);
    return item ? { ...e, candidateName: item.candidateName ?? undefined } : e;
  });
}

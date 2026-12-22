// The HyPlug LinkedIn companion (extension/linkedin-companion): a browser
// extension that reads LinkedIn in the recruiter's own browser. Its bridge,
// on this page, answers window messages; this is the page's side.
import { useEffect, useState } from "react";

import { reportCompanionFailure } from "./problems";
import type { Schemas } from "./api/client";
import { errorText } from "./components/refused";

const APP = "hiringplug-app";
const COMPANION = "hiringplug-companion";

interface Reply { source?: string; type?: string; id?: string; result?: unknown; error?: string; version?: string; store?: boolean; ask?: unknown }

const fromCompanion = (e: MessageEvent): Reply | null => {
  const data = e.data as Reply | null;
  return e.source === window && e.origin === window.location.origin && data?.source === COMPANION ? data : null;
};

/**
 * The companion in this browser: store, installed from the Chrome Web Store (Chrome updates it; from
 * 1.10.0); twice, that one and one loaded from a folder both installed (each companion marks the page,
 * from 1.10.1: the one from a folder then stays silent, and should be removed).
 */
export interface CompanionState { ready: boolean | null; version: string | null; store?: boolean; twice?: boolean }

/** The companion's version, once it said it is ready (for the Problems list). */
let companionVersion: string | null = null;

const installedKinds = () => (document.documentElement.dataset.hyplugCompanions ?? "").split(" ");

/** Whether the companion is installed and connected to this HyPlug (null while asking). */
export function useCompanion(): CompanionState {
  const [state, setState] = useState<CompanionState>({ ready: null, version: null });
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      const m = fromCompanion(e);
      if (m?.type !== "ready") return;
      companionVersion = m.version ?? null;
      const kinds = installedKinds();
      setState({ ready: true, version: m.version ?? null, store: m.store === true || kinds.includes("store"),
        twice: kinds.includes("store") && kinds.includes("folder") });
    };
    window.addEventListener("message", listen);
    window.postMessage({ source: APP, type: "hello" }, window.location.origin);
    const timer = setTimeout(() => { setState((s) => (s.ready ? s : { ready: false, version: null })); }, 1500);
    return () => { window.removeEventListener("message", listen); clearTimeout(timer); };
  }, []);
  return state;
}

/**
 * Asks the companion to do something; rejects with its reason. A read that
 * failed (not read, not loaded, stopped, no answer) goes to the Problems
 * list: its action and the companion's version, never what it said.
 */
export function companionCall<T>(action: string, args: Record<string, unknown>, timeoutMs = 120_000): Promise<T> {
  const id = crypto.randomUUID();
  return new Promise<T>((resolve, reject) => {
    const fail = (message: string) => { reportCompanionFailure(action, message, companionVersion); reject(new Error(message)); };
    const done = () => { window.removeEventListener("message", listen); clearTimeout(timer); };
    const listen = (e: MessageEvent) => {
      const m = fromCompanion(e);
      if (m?.type !== "reply" || m.id !== id) return;
      done();
      if (m.error) fail(m.error);
      else resolve(m.result as T);
    };
    const timer = setTimeout(() => { done(); fail("The LinkedIn companion did not answer. Check the LinkedIn tab, then try again."); }, timeoutMs);
    window.addEventListener("message", listen);
    window.postMessage({ source: APP, type: "call", id, action, args }, window.location.origin);
  });
}

/** A random operation id for a read that has no server check (the company's number). */
export function operationId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether the companion's version is at least `needed` ("1.3.0"): newer readers add actions. */
export function companionAtLeast(version: string | null, needed: string): boolean {
  if (!version) return false;
  const have = version.split(".").map(Number), want = needed.split(".").map(Number);
  for (let i = 0; i < want.length; i++) {
    const d = (have[i] ?? 0) - (want[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return true;
}

/** What the companion asks this page (a shortcut pressed: a call to record, or to end). */
export interface CompanionAsk { step: "ask" | "stop" | "record"; kind?: "tab" | "screen"; streamId?: string; audio?: boolean }

const isAsk = (a: unknown): a is CompanionAsk =>
  typeof a === "object" && a !== null && ["ask", "stop", "record"].includes((a as { step?: unknown }).step as string);

/** Answers the companion's questions with answer's reply (null: none). Returns the way to stop answering. */
export function answerCompanion(answer: (ask: CompanionAsk) => Promise<object | null>): () => void {
  return answerAsks(isAsk, answer, () => null);
}

/**
 * A file the recruiter clicked Import CV or Create job on: in a WhatsApp Web
 * chat (1.117.0), in a LinkedIn message (from linkedin-message, 1.177.0), or
 * dropped on Owl in the side panel (from owl, 1.177.0): its name, type and
 * bytes (base64), and the chat's name and number (when there is one). key
 * names the message (or the file dropped).
 */
export interface WhatsAppImportAsk {
  step: "import";
  what: "cv" | "job";
  from?: "whatsapp" | "linkedin-message" | "owl";
  key: string;
  file: { name: string; type: string; data: string };
  chat: { name: string; number: string };
}

/**
 * A LinkedIn profile the recruiter clicked Add to HyPlug on, in the
 * companion's side panel (companion 1.15.0): LinkedIn's own PDF of it, and
 * the profile's address.
 */
export interface LinkedInImportAsk {
  step: "import";
  what: "cv";
  from: "linkedin";
  linkedinUrl: string;
  file: { name: string; type: string; data: string };
  /** An open job to put them on once added (companion 1.21.0), chosen in the side panel. */
  jobId?: string;
}

/** A file the companion hands this page to import. */
export type CompanionImportAsk = WhatsAppImportAsk | LinkedInImportAsk;

/** Before LinkedIn's PDF is saved: whether this page can take that profile (signed in, allowed, not in HyPlug yet). */
export interface ImportCheckAsk { step: "importCheck"; from: "linkedin"; linkedinUrl: string; jobId?: string }

const isFile = (f: unknown): f is { name: string; type: string; data: string } => {
  const m = f as { name?: unknown; type?: unknown; data?: unknown } | null;
  return typeof m === "object" && m !== null && typeof m.name === "string" && typeof m.type === "string" && typeof m.data === "string";
};

const isImportAsk = (a: unknown): a is CompanionImportAsk => {
  const m = a as { step?: unknown; what?: unknown; from?: unknown; key?: unknown; linkedinUrl?: unknown; file?: unknown;
    chat?: { name?: unknown; number?: unknown } } | null;
  if (typeof m !== "object" || m === null || m.step !== "import" || !isFile(m.file)) return false;
  if (m.from === "linkedin") return m.what === "cv" && typeof m.linkedinUrl === "string";
  return (m.from === undefined || m.from === "whatsapp" || m.from === "linkedin-message" || m.from === "owl") && (m.what === "cv" || m.what === "job")
    && typeof m.key === "string" && typeof m.chat?.name === "string" && typeof m.chat.number === "string";
};

const isImportCheck = (a: unknown): a is ImportCheckAsk => {
  const m = a as Partial<ImportCheckAsk> | null;
  return typeof m === "object" && m !== null && m.step === "importCheck" && m.from === "linkedin" && typeof m.linkedinUrl === "string";
};

const isImportReady = (a: unknown): a is { step: "importReady" } =>
  typeof a === "object" && a !== null && (a as { step?: unknown }).step === "importReady";

const failedWith = (fallback: string) => (e: unknown) => ({ error: e instanceof Error ? errorText(e) : fallback });

/**
 * Answers the companion's imports (a WhatsApp chat's file, a LinkedIn
 * profile's PDF) with answer's reply, its check before a LinkedIn PDF is
 * saved with check's, and its quick "can you take a file?" first (only a
 * signed-in page answers, so a signed-out tab is passed over at once).
 * Returns the way to stop answering.
 */
export function answerCompanionImports(answer: (ask: CompanionImportAsk) => Promise<object>,
  check?: (ask: ImportCheckAsk) => Promise<object>): () => void {
  const stopReady = answerAsks(isImportReady, () => Promise.resolve({ ready: true }), () => null);
  const stopImport = answerAsks(isImportAsk, answer, failedWith("HyPlug could not take the file."));
  const stopCheck = check ? answerAsks(isImportCheck, check, failedWith("HyPlug could not check this profile.")) : () => undefined;
  return () => { stopReady(); stopImport(); stopCheck(); };
}

/**
 * A LinkedIn job ad the recruiter clicked Save this job ad on, in the
 * companion's side panel (companion 1.17.0): what it read of the ad, as
 * POST /v1/job-leads/capture takes it (its LinkedIn company page beside it).
 */
export interface JobAdAsk {
  step: "jobAdSave";
  ad: { url: string; companyName: string; title: string; location?: string; postedAt?: string; adText?: string; companyUrl?: string };
}

const isJobAd = (a: unknown): a is JobAdAsk => {
  const m = a as { step?: unknown; ad?: Record<string, unknown> | null } | null;
  return typeof m === "object" && m !== null && m.step === "jobAdSave" && typeof m.ad === "object" && m.ad !== null
    && typeof m.ad.url === "string" && typeof m.ad.companyName === "string" && typeof m.ad.title === "string";
};

/** Answers the side panel's Save this job ad with answer's reply. Returns the way to stop answering. */
export function answerJobAds(answer: (ask: JobAdAsk) => Promise<object>): () => void {
  return answerAsks(isJobAd, answer, failedWith("HyPlug could not save the ad."));
}

/** Owl (companion 1.18.0): the side panel's chat, its questions, its /find, and a question asked aloud (1.177.0). */
export type OwlAsk = { step: "owlChat" } | { step: "owlAsk"; question: string; page?: { url: string; title?: string; text: string; person?: string } }
  | { step: "owlFind"; q: string } | { step: "owlListen"; audio: { type: string; data: string } }
  | { step: "owlRate"; answerId: string; rating: "up" | "down" | "none"; correction?: string; person?: string };

const isOwl = (a: unknown): a is OwlAsk => {
  const m = a as { step?: unknown; question?: unknown; q?: unknown; page?: { url?: unknown; text?: unknown } | null;
    audio?: { type?: unknown; data?: unknown } | null; answerId?: unknown; rating?: unknown; correction?: unknown; person?: unknown } | null;
  if (typeof m !== "object" || m === null) return false;
  if (m.step === "owlChat") return true;
  if (m.step === "owlRate") { // 1.244.0: a thumbs up or down on one of Owl's answers
    return typeof m.answerId === "string" && /^ask_[0-9a-z]{26}$/.test(m.answerId) && (m.rating === "up" || m.rating === "down" || m.rating === "none")
      && (m.correction === undefined || typeof m.correction === "string") && (m.person === undefined || typeof m.person === "string");
  }
  if (m.step === "owlFind") return typeof m.q === "string";
  if (m.step === "owlListen") return typeof m.audio === "object" && m.audio !== null && typeof m.audio.type === "string" && typeof m.audio.data === "string";
  return m.step === "owlAsk" && typeof m.question === "string"
    && (m.page === undefined || (typeof m.page === "object" && m.page !== null && typeof m.page.url === "string" && typeof m.page.text === "string"));
};

/** Answers the side panel's Owl with answer's reply. Returns the way to stop answering. */
export function answerOwl(answer: (ask: OwlAsk) => Promise<object>): () => void {
  return answerAsks(isOwl, answer, failedWith("HyPlug could not answer Owl."));
}

/**
 * The companion's own asks (companion 1.21.0, HyPlug 1.187.0): where things are
 * on LinkedIn's pages and the actions turned off for the agency, how its reads
 * went (counts only), and the open jobs for Add to HyPlug's picker.
 */
export type CompanionOwnAsk = { step: "pageLocations" } | { step: "openJobs" }
  | { step: "companionReads"; report: Schemas["CompanionReadReport"] };

const isOwnAsk = (a: unknown): a is CompanionOwnAsk => {
  const m = a as { step?: unknown; report?: unknown } | null;
  if (typeof m !== "object" || m === null) return false;
  if (m.step === "companionReads") return typeof m.report === "object" && m.report !== null;
  return m.step === "pageLocations" || m.step === "openJobs";
};

/** Answers the companion's own asks with answer's reply. Returns the way to stop answering. */
export function answerCompanionOwn(answer: (ask: CompanionOwnAsk) => Promise<object>): () => void {
  return answerAsks(isOwnAsk, answer, failedWith("HyPlug could not answer the companion."));
}

/** Answers asks that accepts takes; a failure is answered with failed's reply. */
function answerAsks<A>(accepts: (a: unknown) => a is A, answer: (ask: A) => Promise<object | null>, failed: (e: unknown) => object | null): () => void {
  const listen = (e: MessageEvent) => {
    const m = fromCompanion(e);
    if (m?.type !== "ask" || typeof m.id !== "string" || !accepts(m.ask)) return;
    const id = m.id;
    void answer(m.ask).catch(failed).then((reply) => {
      window.postMessage({ source: APP, type: "answer", id, answer: reply }, window.location.origin);
    });
  };
  window.addEventListener("message", listen);
  return () => { window.removeEventListener("message", listen); };
}

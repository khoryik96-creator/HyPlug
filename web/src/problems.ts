// Errors people hit reach the helpers by themselves (Settings › System ›
// Problems, 1.185.0): a page that could not be shown (PageErrorBoundary),
// an error or a promise nothing handled (watchForProblems), and a LinkedIn
// companion read that failed (companion.ts) are sent to the server, which
// cleans them (no emails, phones, amounts, query strings...) and counts them.
// Server errors are recorded by the server itself, and an answer the server
// gave (ApiError), a dropped connection, a page an update took away
// (isLoadFailure) or a stop the person asked for are no problems: not sent.
// Reporting never fails loudly: a report that cannot be sent is dropped.
import { api, ApiError } from "./api/client";
import { getToken } from "./auth";
import { isLoadFailure } from "./newVersion";

export type ProblemKind = "page_crash" | "page_error" | "promise_rejection";

/** How a companion read failed, in the words the server keeps (never what the page said). */
export type CompanionFailure = "not_read" | "not_loaded" | "stopped" | "no_answer";

/** The same problem is sent at most once a minute, and at most 20 from one page load (a crash loop). */
const AGAIN_AFTER_MS = 60_000;
const MOST_PER_LOAD = 20;
let sent = 0;
const lastSent = new Map<string, number>();

/** Forgets what was sent (tests). */
export function resetProblemReports(): void {
  sent = 0;
  lastSent.clear();
}

/** The page the person is on, without what names a record or what it was given: #/candidates/:id. */
export function pageRoute(hash: string = window.location.hash): string {
  const page = (hash.split("?")[0] ?? "") || "#/";
  return page.split("/").map((s) => (/^[a-z]{2,8}_[0-9a-z]{26}$|^\d+$|^[0-9a-f-]{32,36}$/i.test(s) ? ":id" : s)).join("/").slice(0, 500);
}

const NOT_PROBLEMS = [
  /^(?:TypeError: )?(?:Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|The network connection was lost\.?)$/i,
  /ResizeObserver loop/i,
  /^Script error\.?$/i, // another site's script: the browser says nothing more
];

/** Whether an error is worth sending: not an answer from the server, a dropped connection, an update or a stop. */
export function isProblem(error: unknown): boolean {
  if (error instanceof ApiError || isLoadFailure(error)) return false;
  if (error instanceof DOMException && error.name === "AbortError") return false;
  if (error instanceof Error && error.name === "AbortError") return false;
  const text = describe(error);
  return text !== "" && !NOT_PROBLEMS.some((re) => re.test(text));
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.name && error.name !== "Error" ? `${error.name}: ${error.message}` : error.message;
  if (typeof error === "string") return error;
  return "";
}

/**
 * Where in the code: the first frames of the stack, and of React's component
 * stack. Chrome starts the stack with the message ("TypeError: …"), left out;
 * Firefox and Safari start with the frame that failed, kept.
 */
function stackOf(error: unknown, componentStack?: string | null): string {
  const stack = error instanceof Error ? error.stack ?? "" : "";
  const head = error instanceof Error ? String(error) : "";
  const frames = head !== "" && stack.startsWith(head) ? stack.slice(head.length) : stack;
  const lines = frames.split("\n").filter((l) => l.trim() !== "").slice(0, 6);
  const components = (componentStack ?? "").split("\n").filter((l) => l.trim() !== "").slice(0, 4);
  return [...lines, ...components].map((l) => l.trim()).join("\n").slice(0, 4000);
}

type Report = { kind: ProblemKind | "companion"; message?: string; where?: string;
  companion?: { action: string; version: string; failure: CompanionFailure } };

function send(key: string, report: Report): void {
  if (!getToken() || sent >= MOST_PER_LOAD) return;
  const now = Date.now();
  if (now - (lastSent.get(key) ?? -Infinity) < AGAIN_AFTER_MS) return;
  lastSent.set(key, now);
  sent++;
  const body = { ...report, route: pageRoute(), version: __APP_VERSION__ };
  try {
    api.POST("/v1/problems", { body }).catch(() => undefined);
  } catch {
    // never a problem of its own
  }
}

/** Sends an error the person hit (when it is a problem: isProblem). */
export function reportProblem(kind: ProblemKind, error: unknown, componentStack?: string | null): void {
  if (!isProblem(error)) return;
  const message = describe(error).slice(0, 2000);
  send(`${kind} ${pageRoute()} ${message}`, { kind, message, where: stackOf(error, componentStack) });
}

/** How a companion read failed, from its message; null when it is no failure (a sign-in page, the person stopped it, a choice to make). */
export function companionFailure(message: string): CompanionFailure | null {
  if (/could not be read|LinkedIn has changed how it shows/i.test(message)) return "not_read";
  if (/did not finish loading/i.test(message)) return "not_loaded";
  if (/^The companion stopped/i.test(message)) return "stopped";
  if (/did not answer/i.test(message)) return "no_answer";
  return null;
}

/** Sends a companion read that failed: its action, the companion's version and how, never what the page said. A stop it did not answer is no read. */
export function reportCompanionFailure(action: string, message: string, companionVersion: string | null): void {
  const failure = companionFailure(message);
  if (!failure || action === "cancel" || !/^[A-Za-z][A-Za-z_.-]{0,59}$/.test(action)) return;
  const version = companionVersion && /^\d{1,4}(\.\d{1,4}){0,3}$/.test(companionVersion) ? companionVersion : "0";
  send(`companion ${action} ${failure}`, { kind: "companion", companion: { action, version, failure } });
}

/** Sends the errors and promises nothing handled on this page; returns the way to stop. */
export function watchForProblems(target: Window = window): () => void {
  const onError = (e: ErrorEvent) => { reportProblem("page_error", e.error ?? e.message); };
  const onRejection = (e: PromiseRejectionEvent) => { reportProblem("promise_rejection", e.reason); };
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

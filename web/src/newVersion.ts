// Whether the server has another HyPlug than the one this tab runs. The build
// publishes /version.json beside the app (web/appVersion.ts), never cached. A
// tab left open across an update keeps the screens it had, and a page it had
// not opened yet is gone from the server: the tab asks the file now and then
// (NewVersionNotice) and when a page cannot be loaded (PageErrorBoundary), and
// says so, instead of failing later. It never reloads by itself.
import { useSyncExternalStore } from "react";

/** The server's version when it is not this tab's; null when it is, or is not known yet. */
let ready: string | null = null;
const listeners = new Set<() => void>();
let asking: Promise<void> | null = null;

/** The version the server says it has; null when it cannot say (offline, restarting, not the file). */
async function serverVersion(): Promise<string | null> {
  try {
    const answer = await fetch("/version.json", { cache: "no-store" });
    if (!answer.ok) return null;
    const body = (await answer.json()) as { version?: unknown } | null;
    const version = typeof body?.version === "string" ? body.version.trim() : "";
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

/** Asks the server which version it has (one question at a time; a failed one changes nothing). */
export function checkForNewVersion(): Promise<void> {
  asking ??= serverVersion().then((version) => {
    if (version === null) return;
    const next = version === __APP_VERSION__ ? null : version;
    if (next === ready) return;
    ready = next;
    for (const listener of listeners) listener();
  }).finally(() => { asking = null; });
  return asking;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The server's version when it is not this tab's (null when it is, or is not known yet). */
export function useNewVersion(): string | null {
  return useSyncExternalStore(subscribe, () => ready);
}

/** A page whose code could not be fetched (an update replaced it, or the connection dropped), as each browser words it. */
export function isLoadFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(error.message);
}

/** Loads the app afresh: the server's version (a call being recorded asks first). */
export function reloadApp(): void {
  window.location.reload();
}

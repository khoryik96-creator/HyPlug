// Bring in everyone (1.261.0): everyone left in the JobAdder archive brought
// into HyPlug by one press of an owner or admin, in the background. What the
// page asks the server, how often it looks again, and the words it says it
// in. The parts are BringAll (which of them shows), BringAllQuestion (asked
// once before it starts), BringAllProgress and BringAllRefused.
import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { jobadderKey } from "../../api/keys";

export type BringRun = Schemas["JobadderBringRun"];
export type BringPlan = Schemas["JobadderBringAllPlan"];
export type BringChange = "pause" | "resume" | "stop";

export const bringRunKey = [...jobadderKey, "bring-all"] as const;
export const bringPlanKey = [...jobadderKey, "bring-all-plan"] as const;
export const bringRefusedKey = (runId: string) => [...jobadderKey, "bring-all-refused", runId] as const;

/** The run under way, else the last one; null: never run. */
export const getBringRun = async () => unwrap(await api.GET("/v1/jobadder/bring-all")).run;
export const getBringPlan = async () => unwrap(await api.GET("/v1/jobadder/bring-all/plan"));
export const startBringAll = async () => unwrap(await api.POST("/v1/jobadder/bring-all"));

export async function changeBringAll(runId: string, change: BringChange): Promise<BringRun> {
  const params = { path: { runId } };
  if (change === "pause") return unwrap(await api.POST("/v1/jobadder/bring-all/{runId}/pause", { params }));
  if (change === "resume") return unwrap(await api.POST("/v1/jobadder/bring-all/{runId}/resume", { params }));
  return unwrap(await api.POST("/v1/jobadder/bring-all/{runId}/stop", { params }));
}

/** A few to start with, as the archive's list is below them; then more at a time. */
export const getBringRefused = async (runId: string, after: string) =>
  unwrap(await api.GET("/v1/jobadder/bring-all/{runId}/refused", { params: { path: { runId }, query: after ? { after, limit: 100 } : { limit: 20 } } }));

const PRESS_MS = 700;

/**
 * At least a moment for each press: Pause becomes Go on where it stood, so the
 * second click of a double click would otherwise undo the first.
 */
export async function oncePressed<T>(answer: Promise<T>): Promise<T> {
  const [done] = await Promise.all([answer, new Promise((r) => { setTimeout(r, PRESS_MS); })]);
  return done;
}

/** Bringing people in now, or about to. */
export const going = (r: BringRun) => r.status === "queued" || r.status === "running";
/** Not over: going, or paused. */
export const underWay = (r: BringRun) => going(r) || r.status === "paused";
export const doneOf = (r: BringRun) => r.made + r.joined + r.refused;

/** How soon to look again, in ms: another owner or admin may start, pause or go on with it too. */
export function lookAgain(r: BringRun | null | undefined): number {
  if (r && going(r)) return 3000;
  if (r?.status === "paused") return 10_000;
  return 20_000;
}

/** The answer said something else is so now (someone else was first): the page reads it again instead of showing an error. */
export function tooLate(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "JOBADDER_BRING_ALL_BUSY" || error.code === "JOBADDER_BRING_ALL_ENDED");
}

/** An answer that never came (offline, HyPlug being updated), in words: what was pressed may be done or not. */
export function answered(error: unknown): unknown {
  if (error === null || error instanceof ApiError) return error;
  return new Error("HyPlug did not answer. Check your connection; this page shows what happened as soon as HyPlug can be reached. If nothing changed, press it again.");
}

export const num = (n: number) => n.toLocaleString("en-GB");
export const count = (n: number, one: string, many: string) => `${num(n)} ${n === 1 ? one : many}`;

/** "about 25 minutes", "about 2 hours 15 minutes", "about 6 hours", "about 3 days". */
export function aboutTime(minutes: number): string {
  if (minutes <= 1) return "about a minute";
  const round = minutes < 10 ? minutes : Math.round(minutes / 5) * 5;
  if (round < 60) return `about ${num(round)} minutes`;
  const quarters = Math.round(minutes / 15);
  if (quarters < 40) {
    const rest = (quarters % 4) * 15;
    return `about ${count(Math.floor(quarters / 4), "hour", "hours")}${rest > 0 ? ` ${num(rest)} minutes` : ""}`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `about ${num(hours)} hours` : `about ${num(Math.round(hours / 24))} days`;
}

/** Room on the server, roughly: "850 MB", "9.2 GB", "140 GB". */
export function room(bytes: number): string {
  const g = bytes / 1024 ** 3;
  if (g < 1) return `${num(Math.max(1, Math.round(bytes / 1024 ** 2)))} MB`;
  return g < 10 ? `${g.toFixed(1)} GB` : `${num(Math.round(g))} GB`;
}

/** What to do before pressing, for the résumés the Archive CV check has not settled; null: nothing to do first. */
export function checkFirst(p: BringPlan): string | null {
  const todo = [
    p.notChecked > 0 && `${count(p.notChecked, "person has a résumé", "people have résumés")} the Archive CV check has not read yet`,
    p.checking > 0 && `${count(p.checking, "résumé is", "résumés are")} being read by it now`,
    p.fixesWaiting > 0 && `${count(p.fixesWaiting, "person has a fix", "people have fixes")} waiting for your decision`,
  ].filter(Boolean) as string[];
  if (todo.length === 0) return null;
  const last = todo.pop() ?? "";
  return `${todo.length > 0 ? `${todo.join(", ")} and ${last}` : last}. They would come in with the details JobAdder has, wrong names included, and the check cannot fix them afterwards.`;
}

/** What it takes on the server's disk, and what the nightly backups take with it. */
export function roomText(p: BringPlan): string {
  const free = p.freeBytes === null ? " on HyPlug's server" : ` of the ${room(p.freeBytes)} free on HyPlug's server`;
  return `About ${room(p.needBytes)}${free}. The backups grow with it: the next one takes about ${room(p.backupBytes)} more.`;
}

/** Why it cannot start, or what would go wrong, for lack of room; null: there is enough. */
export function noRoomText(p: BringPlan): string | null {
  if (!p.enoughRoom) {
    return `There is not enough room on HyPlug's server: ${room(p.freeBytes ?? 0)} is free, this takes about ${room(p.needBytes)}, and ${room(p.keepFreeBytes)} has to stay free. Make room first.`;
  }
  if (!p.enoughForBackup) return `The next nightly backup would not fit on the server: it needs about ${room(p.backupBytes)} more. Make room first, or that backup fails.`;
  return null;
}

/** How far it is, for those whose screen is read to them: said again only at each tenth. */
export function saidAloud(r: BringRun): string {
  if (r.status === "paused") return `Paused. ${r.pausedMessage ?? ""}`;
  if (!going(r)) return endedText(r);
  return r.total > 0 && doneOf(r) > 0 ? `Bringing everyone in: ${Math.floor((doneOf(r) * 10) / r.total) * 10}% done.` : "Bringing everyone in: about to start.";
}

/** How a run that is over went. */
export function endedText(r: BringRun): string {
  if (r.status === "stopped") {
    const by = r.endedBy ? ` by ${r.endedBy.you ? "you" : r.endedBy.name}` : "";
    return `Stopped${by} after ${num(doneOf(r))} of ${count(r.total, "person", "people")}. Those brought in stay in HyPlug; the others are still in the archive.`;
  }
  return r.refused === 0 ? `Done: all ${count(r.total, "person", "people")} came into HyPlug.` : `Done: ${num(r.made + r.joined)} of ${count(r.total, "person", "people")} came into HyPlug.`;
}

/** What it is doing, beside the bar. */
export function nowText(r: BringRun): string {
  if (r.waitingFor === "batch") return "Waiting a moment: a colleague is bringing some people in, and theirs go first.";
  if (r.waitingFor === "scanner") return "Waiting for the virus scanner to answer. It goes on by itself once it does.";
  if (r.minutesLeft !== null && r.left > 0) return `${aboutTime(r.minutesLeft).replace("about", "About")} left.`;
  if (r.status === "queued") return doneOf(r) === 0 ? "About to start…" : "About to go on…";
  return "Working out how long is left…";
}

/** How many of their CVs are read (one waits its turn behind everyone's own uploads); "" when there is nothing to say. */
export function cvsText(r: BringRun): string {
  if (r.cvsWaiting === 0) return r.filesAdded > 0 && !underWay(r) ? "All their CVs are read." : "";
  const found = "Until a CV is read, its person is found by name and details, not by the words in it.";
  if (r.cvsWaiting > r.filesAdded) return `${count(r.cvsWaiting, "CV is", "CVs are")} still to be read. ${found}`;
  return `${num(r.filesAdded - r.cvsWaiting)} of their ${count(r.filesAdded, "CV", "CVs")} read so far. ${found}`;
}

const STILL_MS = 5 * 60_000;

/** Nothing was done for minutes, though it says it is running: how long, said with where to look; null: it moves. */
export function stillText(r: BringRun, readAt: number): string | null {
  const still = readAt - Date.parse(r.updatedAt);
  if (!going(r) || r.waitingFor !== null || still < STILL_MS) return null;
  return `No one came in for ${aboutTime(Math.floor(still / 60_000)).replace("about ", "")}: other work goes first, or HyPlug's background work has stopped. If it stays like this, look at`;
}

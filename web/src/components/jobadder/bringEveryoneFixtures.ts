// A made-up run of Bring in everyone, its plan and who it did not bring in,
// and a server that answers the page's questions with them.
import { act, screen } from "@testing-library/react";
import { vi } from "vitest";

import { api } from "../../api/client";
import { ok } from "../../test-utils";
import type { BringPlan, BringRun } from "./bringEveryone";

const ID = "jba_01macb0000000000000000000a";
export const DANA = { id: "usr_01macb0000000000000000000a", name: "Dana Lim", you: true };
export const ARIF = { id: "usr_01macb0000000000000000000b", name: "Arif Rahman", you: false };

export const run = (over: Partial<BringRun> = {}): BringRun => ({
  id: ID, status: "running", people: 5995, total: 5995, made: 2205, joined: 141, refused: 7, left: 3642, filesAdded: 509, cvsWaiting: 505,
  resumesLeft: 0, toReview: 0, startedBy: DANA, runsAs: DANA, owners: [{ person: over.runsAs ?? DANA, made: over.made ?? 2205 }],
  startedAt: "2026-12-23T10:42:00Z", updatedAt: new Date().toISOString(), waitingFor: null, perMinute: 150, minutesLeft: 24,
  pausedWhy: null, pausedMessage: null, pausedBy: null, pausedAt: null, endedAt: null, endedBy: null, ...over,
});
export const paused = (over: Partial<BringRun> = {}) =>
  run({ status: "paused", minutesLeft: null, perMinute: null, pausedWhy: "person", pausedMessage: "Paused by Dana Lim.", pausedBy: DANA, pausedAt: "2026-12-23T10:50:00Z", ...over });
export const ended = (over: Partial<BringRun> = {}) =>
  run({ status: "done", made: 5737, joined: 251, refused: 7, left: 0, cvsWaiting: 0, minutesLeft: null, perMinute: null, endedAt: "2026-12-23T11:20:00Z", ...over });

const MB = 1024 ** 2;
export const plan = (over: Partial<BringPlan> = {}): BringPlan => ({
  people: 5995, withResume: 520, files: 520, filesBytes: 40 * MB, notChecked: 0, checking: 0, fixesWaiting: 0, ownerName: "Dana Lim",
  perMinute: 150, minutes: 40, cvMinutes: 30, needBytes: 366 * MB, freeBytes: 10 * 1024 * MB, keepFreeBytes: 1024 * MB, enoughRoom: true,
  backupBytes: 512 * MB, backupsKept: 14, enoughForBackup: true, importRunning: false, importUnfinished: false, ...over,
});

const person = (n: number) => ({
  id: `jbp_01macb00000000000000000${String(n).padStart(3, "0")}`, personId: `jap_01macb00000000000000000${String(n).padStart(3, "0")}`, fullName: `Mei Tan ${n}`,
  failed: false, code: "FILE_MISSING", message: "One of their files is missing on the server, so they stay in the archive.",
  candidateId: null as string | null, at: "2026-12-23T10:50:00Z",
});
export const EMAIL_TAKEN = { ...person(1), fullName: "Farah Aziz", code: "DUPLICATE_EMAIL", message: "Another candidate already has this email.",
  candidateId: "cand_01macb0000000000000000000a" };
export const REFUSED = [EMAIL_TAKEN, ...Array.from({ length: 59 }, (_, i) => person(i + 2))];

/** The server's state as the page reads it; a test changes it between two looks. */
export type Server = { run: BringRun | null; plan: BringPlan; refused: typeof REFUSED };
export function serve(over: Partial<Server> = {}) {
  const server: Server = { run: null, plan: plan(), refused: REFUSED.slice(0, 7), ...over };
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params: { query: { after?: string; limit: number } } }) => {
    if (path === "/v1/jobadder/bring-all") return Promise.resolve(ok({ run: server.run }));
    if (path === "/v1/jobadder/bring-all/plan") return Promise.resolve(ok(server.plan));
    if (path === "/v1/jobadder/bring-all/{runId}/refused") {
      const { after, limit } = init?.params.query ?? { limit: 50 };
      const from = after ? server.refused.findIndex((p) => p.id === after) + 1 : 0;
      const items = server.refused.slice(from, from + limit);
      return Promise.resolve(ok({ items, next: from + limit < server.refused.length ? items[items.length - 1]?.id : null }));
    }
    throw new Error(`not expected: GET ${path}`);
  }) as never);
  return { server, get };
}

/** What each press answers, and which were sent. */
export function presses(answer: (what: string) => unknown) {
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(answer(path.split("/").pop() ?? ""))) as never);
  return { sent: () => post.mock.calls.map((c) => String(c[0]).split("/").pop()) };
}

/** A press takes at least a moment, and the page looks again on its own: both by the clock. */
export const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
export const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
export const section = () => screen.queryByRole("region", { name: "Bring in everyone" });

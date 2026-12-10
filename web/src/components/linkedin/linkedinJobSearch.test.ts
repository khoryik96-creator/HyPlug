import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import * as companion from "../../companion";
import { ok } from "../../test-utils";
import { captureRow, type JobRow, savePicked, Stopped, type Walk, walkJobSearch } from "./linkedinJobSearch";

afterEach(() => { vi.restoreAllMocks(); });

const job = (n: number): JobRow => ({
  url: `https://www.linkedin.com/jobs/view/42000000${String(n).padStart(2, "0")}`, company: `Contoh ${String(n)} Sdn Bhd`, role: "Account Executive",
  location: "", date_posted: "", date_posted_estimate: "", summary: "",
});
const page = (n: number, jobs: JobRow[], more: Partial<{ has_next: boolean; at_bottom: boolean; loading: boolean }> = {}) => ({
  jobs, page: n, signature: jobs.map((j) => j.url).join(","), empty: false, loading: false, has_next: true, at_bottom: true, ...more,
});

function walk(pages: number): Walk & { jobs: JobRow[]; progress: number[] } {
  const seen = new Map<string, JobRow>();
  const w = {
    operation: "op-1", pages, stopped: false, jobs: [] as JobRow[], progress: [] as number[], pause: () => Promise.resolve(),
    onJobs: (jobs: JobRow[]) => { for (const j of jobs) seen.set(j.url, j); w.jobs = [...seen.values()]; },
    onProgress: (p: { page: number; waiting: boolean }) => { if (!p.waiting) w.progress.push(p.page); },
    found: () => seen.size,
  };
  return w;
}

/** The companion's answers to each call, in turn, by method; what was called. */
function answers(by: Record<string, unknown[]>) {
  const calls: { action: string; method?: string }[] = [];
  vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { method?: string }) => {
    calls.push({ action, method: args.method });
    const key = args.method ?? action;
    const list = by[key] ?? [];
    return list.length ? Promise.resolve(list.shift()) : Promise.resolve({});
  }));
  return calls;
}

describe("walking a LinkedIn job search", () => {
  it("scrolls each page to its end, then goes on to the next, and lets go of the tab", async () => {
    const calls = answers({
      jobSearchBegin: [{ tab_id: 3 }],
      readJobSearch: [page(1, [job(1)], { at_bottom: false }), page(1, [job(1), job(2)]), page(2, [job(3)]), page(2, [job(3)], { has_next: false })],
      scrollJobSearch: [true],
      nextJobSearch: [true],
    });
    const w = walk(5);
    await walkJobSearch(w, { useOpen: false, query: "account executive", location: "Selangor" });
    expect(w.jobs.map((j) => j.company)).toEqual(["Contoh 1 Sdn Bhd", "Contoh 2 Sdn Bhd", "Contoh 3 Sdn Bhd"]);
    expect(w.progress).toEqual([1, 2]);
    expect(calls.map((c) => c.method ?? c.action)).toEqual([
      "jobSearchBegin", "readJobSearch", "scrollJobSearch", "readJobSearch", "nextJobSearch", "readJobSearch", "readJobSearch", "jobSearchEnd",
    ]); // the next page settles over two reads; it has no Next, so the walk ends
  });

  it("reads again when LinkedIn loaded more cards before a scroll or a page, and goes on (the owner's \"search changed\")", async () => {
    const calls = answers({
      jobSearchBegin: [{ tab_id: 3 }],
      readJobSearch: [page(1, [job(1)], { at_bottom: false }), page(1, [job(1), job(2)], { at_bottom: false }), page(1, [job(1), job(2), job(4)]),
        page(1, [job(1), job(2), job(4), job(5)]), page(2, [job(3)]), page(2, [job(3)], { has_next: false })],
      scrollJobSearch: [{ refresh: true }, true],
      nextJobSearch: [{ refresh: true }, true],
    });
    const w = walk(5);
    await walkJobSearch(w, { useOpen: false, query: "sap manager", location: "Malaysia" });
    expect(w.jobs.map((j) => j.url.slice(-2))).toEqual(["01", "02", "04", "05", "03"]);
    expect(calls.map((c) => c.method ?? c.action)).toEqual([
      "jobSearchBegin", "readJobSearch", "scrollJobSearch", "readJobSearch", "scrollJobSearch", "readJobSearch",
      "nextJobSearch", "readJobSearch", "nextJobSearch", "readJobSearch", "readJobSearch", "jobSearchEnd",
    ]);
  });

  it("gives up, keeping the jobs found, when LinkedIn keeps changing the list", async () => {
    answers({
      jobSearchBegin: [{ tab_id: 3 }],
      readJobSearch: Array.from({ length: 6 }, () => page(1, [job(1)], { at_bottom: false })),
      scrollJobSearch: Array.from({ length: 6 }, () => ({ refresh: true })),
    });
    const w = walk(2);
    await expect(walkJobSearch(w, { useOpen: false, query: "sap manager", location: "Malaysia" })).rejects.toThrow(/kept changing the results/);
    expect(w.jobs).toHaveLength(1);
  });

  it("stops at the pages asked for", async () => {
    const calls = answers({ jobSearchBegin: [{ tab_id: 3 }], readJobSearch: [page(1, [job(1)])] });
    const w = walk(1);
    await walkJobSearch(w, { useOpen: true, tabId: 3 });
    expect(calls.some((c) => c.method === "nextJobSearch")).toBe(false);
    expect(calls.at(-1)?.action).toBe("jobSearchEnd");
  });

  it("refuses a page that jumped elsewhere, and still lets go of the tab", async () => {
    const calls = answers({ jobSearchBegin: [{ tab_id: 3 }], readJobSearch: [page(1, [job(1)]), page(4, [job(9)])], nextJobSearch: [true] });
    await expect(walkJobSearch(walk(3), { useOpen: true, tabId: 3 })).rejects.toThrow("LinkedIn's results moved to a different page");
    expect(calls.at(-1)?.action).toBe("jobSearchEnd");
  });

  it("stops between reads when Stop was clicked", async () => {
    const w = walk(3);
    vi.spyOn(companion, "companionCall").mockImplementation(((action: string) => {
      if (action === "jobSearchBegin") return Promise.resolve({ tab_id: 3 });
      w.stopped = true; // clicked while the page was read
      return Promise.resolve(page(1, [job(1)]));
    }));
    await expect(walkJobSearch(w, { useOpen: true, tabId: 3 })).rejects.toBeInstanceOf(Stopped);
    expect(w.jobs).toEqual([]);
  });
});

describe("saving the picked jobs", () => {
  it("sends each job as a lead from LinkedIn: its ad address and the day LinkedIn gives; never a guessed day, nor the card's summary as the ad", () => {
    expect(captureRow({ ...job(1), location: "Shah Alam", date_posted: "2026-11-28", summary: "Sell to hotels." })).toEqual({
      url: `${job(1).url}/`, companyName: "Contoh 1 Sdn Bhd", title: "Account Executive", location: "Shah Alam", postedAt: "2026-11-28T00:00:00Z",
    });
    expect(captureRow({ ...job(1), date_posted: "", date_posted_estimate: "2026-11-30" }).postedAt, '"2 weeks ago" is not a posted day').toBeUndefined();
    expect(captureRow(job(2)), "nothing it was not given").toEqual({ url: `${job(2).url}/`, companyName: "Contoh 2 Sdn Bhd", title: "Account Executive" });
  });

  it("saves 100 at a time and adds up what was new and what was in Leads", async () => {
    const rows = Array.from({ length: 150 }, (_, i) => ({ ...job(i % 100), url: `https://www.linkedin.com/jobs/view/43${String(i).padStart(8, "0")}` }));
    const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { items: unknown[] } }) => Promise.resolve(ok({
      items: init.body.items.map((_i, n) => ({ jobLeadId: `lead_${String(n)}`, created: n > 0, already: n > 0 ? null : "url" })),
      created: init.body.items.length - 1, already: 1,
    }))) as never);
    const out = await savePicked(rows);
    expect(post.mock.calls.map((c) => (c[1] as { body: { items: unknown[] } }).body.items.length)).toEqual([100, 50]);
    expect(out.created).toBe(148);
    expect(out.already).toBe(2);
    expect(out.ids.size).toBe(150);
  });
});

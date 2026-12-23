import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { clearToken, setToken } from "../auth";
import { ok } from "../test-utils";
import { callJobs, jobName, keepCallJob, readCallJob, searchEveryJob } from "./callJobs";

const app = (over: Partial<Schemas["Application"]>) => ({
  id: `app_${over.jobId ?? ""}`, jobId: "jo_1", jobTitle: "Finance Manager", companyName: "Northwind Trading Sdn Bhd", jobStatus: "open",
  stage: "screening", stageChangedAt: "2026-12-01T00:00:00Z", createdAt: "2026-12-01T00:00:00Z", ...over,
}) as Schemas["Application"];

afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); });

describe("the jobs offered beside a call", () => {
  it("offers open jobs they are on first, the latest first, then those on hold, then earlier ones", () => {
    const jobs = callJobs([
      app({ jobId: "jo_rejected", stage: "rejected", createdAt: "2026-12-20T00:00:00Z" }),
      app({ jobId: "jo_hold", jobStatus: "on_hold", createdAt: "2026-12-19T00:00:00Z" }),
      app({ jobId: "jo_old" }),
      app({ jobId: "jo_filled", jobStatus: "filled", createdAt: "2026-12-18T00:00:00Z" }),
      app({ jobId: "jo_new", createdAt: "2026-12-10T00:00:00Z" }),
    ]);
    expect(jobs.map((j) => j.id)).toEqual(["jo_new", "jo_old", "jo_hold", "jo_rejected", "jo_filled"]);
    expect(jobs.filter((j) => j.now).map((j) => j.id)).toEqual(["jo_new", "jo_old", "jo_hold"]);
  });

  it("names a job by its title and company, and its status unless it is open", () => {
    expect(jobName("Finance Manager", "Contoh Logistik")).toBe("Finance Manager · Contoh Logistik");
    expect(jobName("Finance Manager", "Contoh Logistik", "on_hold")).toBe("Finance Manager · Contoh Logistik (on hold)");
  });

  it("tells a client's same job again apart by the day they were added to it", () => {
    const names = callJobs([app({ jobId: "jo_a", createdAt: "2026-12-10T04:00:00Z" }), app({ jobId: "jo_b", createdAt: "2026-12-01T04:00:00Z" }), app({ jobId: "jo_c", jobTitle: "Buyer" })]).map((j) => j.name);
    expect(names).toEqual(["Finance Manager · Northwind Trading Sdn Bhd, added 10 Dec 2026", "Finance Manager · Northwind Trading Sdn Bhd, added 1 Dec 2026", "Buyer · Northwind Trading Sdn Bhd"]);
  });
});

describe("the search for any job", () => {
  type Query = { q: string; status?: string; limit: number };
  const job = (id: string, title: string, status: string, day: string, location: string | null = null) => ({ id, title, companyName: "Contoh Logistik", status, location, createdAt: `2026-${day}T00:00:00Z` });
  const jobs = (answer: (q: Query) => { items: unknown[]; nextCursor: string | null }) => {
    const get = vi.spyOn(api, "GET").mockImplementation(((_: string, o: { params: { query: Query } }) => Promise.resolve(ok(answer(o.params.query)))) as never);
    return () => get.mock.calls.map((c) => (c[1] as unknown as { params: { query: Query } }).params.query);
  };

  it("finds open jobs first, then the others, which say what they are; the place is said, as it is searched too", async () => {
    const asked = jobs(() => ({ items: [job("jo_b", "Buyer", "filled", "12-03"), job("jo_a", "Analyst", "open", "12-02", "Shah Alam"), job("jo_c", "Clerk", "on_hold", "12-01")], nextCursor: null }));
    expect(await searchEveryJob("contoh")).toEqual({ more: false, items: [
      { id: "jo_a", name: "Analyst", detail: "Contoh Logistik · Shah Alam" },
      { id: "jo_b", name: "Buyer", detail: "Contoh Logistik · Filled" },
      { id: "jo_c", name: "Clerk", detail: "Contoh Logistik · On hold" },
    ] });
    expect(asked()).toEqual([{ q: "contoh", limit: 25 }]);
  });

  it("still finds a closed job behind a page full of open ones, and says there are more", async () => {
    const asked = jobs(({ status, limit }) => (status && status !== "open" ? { items: status === "closed" ? [job("jo_z", "Accountant", "closed", "01-05")] : [], nextCursor: null }
      : { items: Array.from({ length: limit }, (_, i) => job(`jo_${String(i)}`, "Accountant", "open", "12-01")), nextCursor: "jo_next" }));
    const found = await searchEveryJob("accountant");
    expect(found.items.at(-1)).toEqual({ id: "jo_z", name: "Accountant", detail: "Contoh Logistik · Closed" });
    expect(found.more).toBe(true);
    expect(asked().map((q) => q.status)).toEqual([undefined, "open", "on_hold", "filled", "closed"]);
  });
});

describe("the job chosen for a candidate", () => {
  beforeEach(() => { setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_1", jti: "sess_1", exp: 4_000_000_000 })).replace(/=+$/, "")}.s`); });
  afterEach(() => { clearToken(); });

  it("is kept for that candidate alone", () => {
    keepCallJob("cand_1", { jobId: "jo_a", foundId: "jo_a" });
    expect(readCallJob("cand_1")).toEqual({ jobId: "jo_a", foundId: "jo_a" });
    expect(readCallJob("cand_2")).toEqual({ jobId: null, foundId: null });
  });

  it("is nothing when what was kept is not a job", () => {
    keepCallJob("cand_1", { jobId: "../me", foundId: "<b>" });
    expect(readCallJob("cand_1")).toEqual({ jobId: null, foundId: null });
  });
});

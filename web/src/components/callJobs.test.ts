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

  it("finds open jobs first, then closed ones, which say so", async () => {
    const job = (id: string, title: string, status: string) => ({ id, title, companyName: "Contoh Logistik", status });
    const get = vi.spyOn(api, "GET").mockImplementation(((_: string, o: { params: { query: { status?: string } } }) => Promise.resolve(ok({
      items: o.params.query.status === "open" ? [job("jo_a", "Analyst", "open")] : [job("jo_b", "Buyer", "filled"), job("jo_a", "Analyst", "open")],
    }))) as never);
    expect(await searchEveryJob("contoh")).toEqual([
      { id: "jo_a", name: "Analyst", detail: "Contoh Logistik" },
      { id: "jo_b", name: "Buyer", detail: "Contoh Logistik · Filled" },
    ]);
    expect(get.mock.calls.map((c) => (c[1] as unknown as { params: { query: { q: string } } }).params.query.q)).toEqual(["contoh", "contoh"]);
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

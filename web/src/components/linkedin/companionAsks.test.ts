import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import type { LinkedInImportAsk } from "../../companion";
import { failure, ok } from "../../test-utils";
import { resetCvImports } from "../outlook/outlookCvImports";
import { answerCompanionAsk, openJobs, putOnJob } from "./companionAsks";
import { answerLinkedInImport, checkLinkedIn } from "./linkedinImports";

afterEach(() => { vi.restoreAllMocks(); resetCvImports(); });

/** A job's id as HyPlug makes them (the contract's JobOrderId example). */
const JOB = "jo_01jbz6w0m0k8q9x2r3s4t5v6w7";
const finance = { id: JOB, title: "Finance Manager", companyName: "Maju Foods Bhd" };
const profile = "https://www.linkedin.com/in/ana-lim-example";
const me = (permissions: string[]) => ok({ user: { id: "usr_aina" }, permissions });

describe("the companion's own asks", () => {
  it("passes on the server's page locations and the actions turned off", async () => {
    const answer = { version: 2, find: { "profile.name": ["h1.fixed", "h1"] }, off: ["connect"] };
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(answer));
    expect(await answerCompanionAsk({ step: "pageLocations" })).toEqual(answer);
    expect(get).toHaveBeenCalledWith("/v1/companion/page-locations");
  });

  it("tells the server how the reads went, and says it was taken", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    const report = { companionVersion: "1.21.0", reads: [{ read: "job_ad", worked: 1, failed: 2 }] };
    expect(await answerCompanionAsk({ step: "companionReads", report })).toEqual({ ok: true });
    expect(post).toHaveBeenCalledWith("/v1/companion/reads", { body: report });
  });

  it("lists the open jobs only to someone who may put candidates on them", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/me"
      ? me(["jobs:read", "pipeline:update"]) : ok({ items: [finance, { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w8", title: "Accounts Executive", companyName: "" }] }))) as never);
    expect(await answerCompanionAsk({ step: "openJobs" })).toEqual({ jobs: [
      { id: JOB, title: "Finance Manager", company: "Maju Foods Bhd" }, { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w8", title: "Accounts Executive", company: "" },
    ] });
    expect(get).toHaveBeenCalledWith("/v1/jobs", { params: { query: { status: "open", limit: 100 } } });
    vi.restoreAllMocks();
    vi.spyOn(api, "GET").mockResolvedValue(me(["jobs:read"]));
    expect(await openJobs()).toEqual({ jobs: [] });
  });

  it("puts the candidate on the job, or says why not", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(finance));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "app_1" }));
    expect(await putOnJob(JOB, "cand_1")).toEqual({ added: true, title: "Finance Manager", why: "" });
    expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/applications", { params: { path: { jobId: JOB } }, body: { candidateId: "cand_1" } });
    post.mockResolvedValue(failure("APPLICATION_EXISTS", "The candidate is already on this job.", {}, 409));
    expect(await putOnJob(JOB, "cand_1")).toEqual({ added: false, title: "Finance Manager", why: "They are on it already." });
    post.mockResolvedValue(failure("FORBIDDEN", "Not allowed.", {}, 403));
    expect((await putOnJob(JOB, "cand_1")).why).toBe("Your role cannot put candidates on jobs.");
    expect(await putOnJob("jo_<b>", "cand_1")).toEqual({ added: false, title: "", why: "Choose the job again." });
    expect((await putOnJob("job_01jbz6w0m0k8q9x2r3s4t5v6w7", "cand_1")).why).toBe("Choose the job again.");
  });
});

describe("Add to HyPlug onto a chosen job", () => {
  function serve(has: { inHyplug: boolean; candidateId: string | null; candidateName: string | null }, read = { status: "created", candidateId: "cand_1" }) {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/me") return Promise.resolve(me(["intake:create", "candidates:read", "pipeline:update"]));
      if (path === "/v1/cv-imports/linkedin-check") return Promise.resolve(ok(has));
      if (path === "/v1/jobs/{jobId}") return Promise.resolve(ok(finance));
      if (path === "/v1/settings/fields") return Promise.resolve(ok({ lists: [{ name: "candidate_source", options: [{ key: "linkedin", label: "LinkedIn" }] }], mandatory: [] }));
      return Promise.resolve(ok({ id: "cvi_1", items: [{ id: "cvf_1", fileName: "LinkedIn - Ana Lim.pdf", status: read.status, candidateId: read.candidateId,
        candidateName: "Ana Lim", error: null, updatedAt: "2026-12-08T10:00:00Z" }] }));
    }) as never);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "cvf_1", fileName: "LinkedIn - Ana Lim.pdf", status: "reading", candidateId: null, candidateName: null, error: null }), { status: 201 }));
    return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/cv-imports" ? { id: "cvi_1" } : { id: "app_1" }))) as never);
  }
  const nobody = { inHyplug: false, candidateId: null, candidateName: null };
  const ask: LinkedInImportAsk = { step: "import", what: "cv", from: "linkedin", linkedinUrl: profile, jobId: JOB,
    file: { name: "LinkedIn - Ana Lim.pdf", type: "application/pdf", data: btoa("%PDF-1.4 an invented profile") } };
  const applied = (post: { mock: { calls: unknown[][] } }) =>
    post.mock.calls.filter((c) => c[0] === "/v1/jobs/{jobId}/applications").map((c) => (c[1] as { body: unknown }).body);

  it("puts the new person on the job once their CV is read", async () => {
    const post = serve(nobody);
    expect(await answerLinkedInImport(new QueryClient(), ask, { total: 30, every: 10 }))
      .toMatchObject({ status: "created", candidateId: "cand_1", job: { added: true, title: "Finance Manager", why: "" } });
    expect(applied(post)).toEqual([{ candidateId: "cand_1" }]);
  });

  it("puts someone already in HyPlug on the job at the check, before any PDF is saved", async () => {
    const post = serve({ inHyplug: true, candidateId: "cand_7", candidateName: "Ana Lim" });
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile, jobId: JOB }))
      .toMatchObject({ status: "duplicate", candidateId: "cand_7", job: { added: true, title: "Finance Manager" } });
    expect(applied(post)).toEqual([{ candidateId: "cand_7" }]);
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile })).not.toHaveProperty("job");
  });

  it("says why when there is no one to put on it yet: a colleague's candidate, or a CV still being read", async () => {
    const post = serve({ inHyplug: true, candidateId: null, candidateName: null });
    expect(await checkLinkedIn({ step: "importCheck", from: "linkedin", linkedinUrl: profile, jobId: JOB }))
      .toMatchObject({ job: { added: false, why: expect.stringMatching(/colleague's candidate/) as string } });
    vi.restoreAllMocks();
    const reading = serve(nobody, { status: "reading", candidateId: null as unknown as string });
    expect(await answerLinkedInImport(new QueryClient(), ask, { total: 0, every: 10 }))
      .toMatchObject({ status: "reading", job: { added: false, why: expect.stringMatching(/still reading the CV/) as string } });
    expect([...applied(post), ...applied(reading)]).toEqual([]);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import * as companion from "../companion";
import { ok } from "../test-utils";
import { pullClients } from "./clientPull";
import * as search from "./linkedin/linkedinJobSearch";

afterEach(() => { vi.restoreAllMocks(); });

const northwind = { id: "comp_1", name: "Northwind Trading", linkedinUrl: "https://www.linkedin.com/company/northwind-trading/" };
const bluewater = { id: "comp_2", name: "Bluewater Logistics", linkedinUrl: "https://www.linkedin.com/company/bluewater-logistics/" };
const newWalk = (): search.Walk => ({ operation: "op", pages: 2, stopped: false, found: () => 0, onJobs: vi.fn(), onProgress: vi.fn() });
const found = { url: "https://www.linkedin.com/jobs/view/1", company: "Bluewater Logistics", role: "Clerk", location: "", date_posted: "", date_posted_estimate: "", summary: "" };

describe("pulling followed companies' LinkedIn jobs", () => {
  it("uses the numbers kept, opening no company's page; names those LinkedIn showed no job of (1.254.9)", async () => {
    vi.spyOn(api, "GET").mockImplementation(((_: string, init: { params: { path: { companyId: string } } }) => Promise.resolve(ok({ kept: init.params.path.companyId === "comp_1"
      ? { companyUrl: northwind.linkedinUrl, linkedinCompanyId: "11", linkedinCompanyName: null, readAt: "2026-12-01T00:00:00Z", due: false }
      : { companyUrl: bluewater.linkedinUrl, linkedinCompanyId: "22", linkedinCompanyName: null, readAt: "2026-12-01T00:00:00Z", due: false } }))) as never);
    const call = vi.spyOn(companion, "companionCall");
    const walked = vi.spyOn(search, "walkJobSearch").mockImplementation((w, s) => { if (!s.useOpen && s.companyId === "22") w.onJobs([found]); return Promise.resolve(); });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    const out = await pullClients({ companies: [northwind, bluewater], pages: 2, walk: newWalk(), onJobs: vi.fn(), onStep: vi.fn() });
    expect(call).not.toHaveBeenCalled();
    expect(walked.mock.calls.map((c) => c[1])).toEqual([expect.objectContaining({ companyId: "11" }), expect.objectContaining({ companyId: "22" })]);
    expect(out).toEqual({ done: ["Northwind Trading", "Bluewater Logistics"], failed: [], stopped: false, unrecorded: [], nothing: [northwind] });
    expect(post.mock.calls.map((c) => (c[1] as { body: unknown }).body), "only when it was pulled").toEqual([{}, {}]);
  });

  it("names a company whose search by a kept number failed too, unless it is something in this browser", async () => {
    vi.spyOn(api, "GET").mockImplementation(((_: string, init: { params: { path: { companyId: string } } }) => Promise.resolve(ok({ kept: {
      companyUrl: init.params.path.companyId === "comp_1" ? northwind.linkedinUrl : bluewater.linkedinUrl, linkedinCompanyId: init.params.path.companyId === "comp_1" ? "11" : "22",
      linkedinCompanyName: null, readAt: "2026-12-01T00:00:00Z", due: false } }))) as never);
    const changed = "The LinkedIn job search changed (f_C). The jobs found are kept: start again to read more.", signIn = "LinkedIn needs you to sign in or pass a check.";
    vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    const walked = vi.spyOn(search, "walkJobSearch").mockImplementation((_, s) => Promise.reject(new Error(!s.useOpen && s.companyId === "11" ? changed : signIn)));
    const pull = () => pullClients({ companies: [northwind, bluewater], pages: 2, walk: newWalk(), onJobs: vi.fn(), onStep: vi.fn() });
    expect(await pull()).toEqual({ done: [], stopped: false, unrecorded: [], nothing: [northwind],
      failed: [{ company: "Northwind Trading", why: changed }, { company: "Bluewater Logistics", why: signIn }] });

    walked.mockImplementation((w) => { w.onJobs([found]); return Promise.reject(new Error(changed)); });
    expect((await pull()).nothing, "its jobs were read before it failed: the number is right").toEqual([]);
  });

  it("reads the pages again when asked, whatever is kept, and then finds nothing for good", async () => {
    const get = vi.spyOn(api, "GET");
    vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    const call = vi.spyOn(companion, "companionCall").mockResolvedValue({ company_id: "77" });
    const walked = vi.spyOn(search, "walkJobSearch").mockResolvedValue(undefined);
    const out = await pullClients({ companies: [northwind], pages: 2, again: true, walk: newWalk(), onJobs: vi.fn(), onStep: vi.fn() });
    expect(get).not.toHaveBeenCalled();
    expect(call.mock.calls.map((c) => c[0])).toEqual(["companyId"]);
    expect(walked.mock.calls[0]?.[1]).toMatchObject({ companyId: "77" });
    expect(out.nothing).toEqual([]);
  });

  it("still names a company whose page could not be read again: it can be asked again", async () => {
    const why = "LinkedIn did not finish loading. Check again.";
    vi.spyOn(companion, "companionCall").mockRejectedValue(new Error(why));
    const out = await pullClients({ companies: [northwind], pages: 2, again: true, walk: newWalk(), onJobs: vi.fn(), onStep: vi.fn() });
    expect(out).toEqual({ done: [], failed: [{ company: "Northwind Trading", why }], stopped: false, unrecorded: [], nothing: [northwind] });
  });

  it("keeps a company whose jobs were read as pulled when only keeping the time fails (review of 1.170.1)", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ kept: null }));
    vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    vi.spyOn(companion, "companionCall").mockResolvedValue({ company_id: "1234567" });
    vi.spyOn(search, "walkJobSearch").mockResolvedValue(undefined);
    vi.spyOn(api, "POST").mockRejectedValue(new Error("The server could not be reached."));
    const out = await pullClients({
      companies: [{ id: "comp_1", name: "Maju Foods Bhd", linkedinUrl: "https://www.linkedin.com/company/maju-foods/" }],
      pages: 2, walk: newWalk(), onJobs: vi.fn(), onStep: vi.fn(),
    });
    expect(out).toEqual({ done: ["Maju Foods Bhd"], failed: [], stopped: false, unrecorded: ["Maju Foods Bhd"], nothing: [] });
  });
});

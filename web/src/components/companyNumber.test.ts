import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import * as companion from "../companion";
import { failure, ok } from "../test-utils";
import { companyNumber, newStarting, START_WAIT_MS } from "./companyNumber";

afterEach(() => { vi.restoreAllMocks(); });

// Made-up names only.
const PAGE = "https://www.linkedin.com/company/Northwind-Trading/";
const kept = (over: Partial<Schemas["CompanyLinkedinNumber"]> = {}): Schemas["CompanyLinkedinNumber"] => ({
  companyUrl: PAGE.toLowerCase(), linkedinCompanyId: "1234567", linkedinCompanyName: "Northwind Trading", readAt: "2026-12-01T00:00:00Z", due: false, ...over,
});
const serve = (n: Schemas["CompanyLinkedinNumber"] | null) => vi.spyOn(api, "GET").mockResolvedValue(ok({ kept: n }));
const keeps = () => vi.spyOn(api, "PUT").mockResolvedValue(ok(kept()));
const asked = (over: Partial<Parameters<typeof companyNumber>[0]> = {}) => {
  const run = newStarting(), onRead = vi.fn();
  return { run, onRead, answer: companyNumber({ companyId: "comp_1", linkedinUrl: "my.linkedin.com/company/Northwind-Trading/about/", run, onRead, ...over }) };
};
/** The companion reads number from the page (or fails, or answers when told to). */
const reads = (what: { number: string; name?: string } | Error) => vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { company_url: string }) => (
  action === "cancel" ? Promise.resolve(true) : what instanceof Error ? Promise.reject(what)
    : Promise.resolve({ company_url: args.company_url, company_id: what.number, company_name: what.name ?? "" })
)) as never);

describe("LinkedIn's number for a company (1.254.3)", () => {
  it("is the one kept, at once: LinkedIn is not opened", async () => {
    serve(kept());
    const put = keeps(), call = reads({ number: "9" });
    const a = asked();
    expect(await a.answer).toEqual({ id: "1234567", name: "Northwind Trading", kept: true });
    expect(call).not.toHaveBeenCalled();
    expect(a.onRead).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });

  it("is read from the company's page when none is kept, and then kept with that page and LinkedIn's name", async () => {
    serve(null);
    const put = keeps(), call = reads({ number: "1234567", name: "Northwind Trading" });
    const a = asked();
    expect(await a.answer).toEqual({ id: "1234567", name: "Northwind Trading", kept: false });
    expect(a.onRead).toHaveBeenCalledOnce();
    expect(call.mock.calls).toEqual([["companyId", { operation_id: a.run.operation, company_url: PAGE }, START_WAIT_MS]]);
    expect(put).toHaveBeenCalledWith("/v1/companies/{companyId}/linkedin-number", {
      params: { path: { companyId: "comp_1" } }, body: { companyUrl: PAGE, linkedinCompanyId: "1234567", linkedinCompanyName: "Northwind Trading" },
    });
  });

  it("is read when the one kept is another page's: the company's page was changed since this screen was opened", async () => {
    serve(kept({ companyUrl: "https://www.linkedin.com/company/bluewater-logistics/", linkedinCompanyId: "222" }));
    keeps(); reads({ number: "1234567" });
    expect(await asked().answer).toMatchObject({ id: "1234567", kept: false });
  });

  it("is still read, and used, when HyPlug cannot say or keep it", async () => {
    vi.spyOn(api, "GET").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "PUT").mockResolvedValue(failure("INTERNAL", "Something went wrong.", undefined, 500));
    reads({ number: "1234567" });
    expect(await asked().answer).toMatchObject({ id: "1234567", kept: false });
  });

  it("kept over 180 days ago is read again first, and the newer one used", async () => {
    serve(kept({ due: true }));
    const put = keeps();
    reads({ number: "7777777" });
    const a = asked();
    expect(await a.answer).toMatchObject({ id: "7777777", kept: false });
    expect(a.onRead).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledOnce();
  });

  it("kept over 180 days ago is used as it is when the page cannot be read again", async () => {
    serve(kept({ due: true }));
    const put = keeps(), call = reads(new Error("The LinkedIn companion did not answer. Check the LinkedIn tab, then try again."));
    expect(await asked().answer).toEqual({ id: "1234567", name: "Northwind Trading", kept: true });
    expect(put).not.toHaveBeenCalled();
    expect(call.mock.calls.map((c) => c[0]), "the companion is free again before the search asks it").toEqual(["companyId", "cancel"]);
  });

  it("asked again is read from the page whatever is kept, and a page that cannot be read is said", async () => {
    const get = serve(kept());
    keeps();
    reads({ number: "7777777" });
    expect(await asked({ again: true }).answer).toMatchObject({ id: "7777777", kept: false });
    expect(get).not.toHaveBeenCalled();
    vi.mocked(companion.companionCall).mockRejectedValue(new Error("LinkedIn showed no single number for this company."));
    await expect(asked({ again: true }).answer).rejects.toThrow("LinkedIn showed no single number for this company.");
  });

  it("is nothing once Stop was pressed: asked, read or failed late", async () => {
    const put = keeps();
    let say: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "GET").mockImplementation((() => new Promise((r) => { say = r; })) as never);
    const call = reads({ number: "9" });
    const first = asked();
    first.run.stopped = true;
    say(ok({ kept: kept() }));
    expect(await first.answer).toBeNull();
    expect(call, "LinkedIn is not opened after Stop").not.toHaveBeenCalled();

    for (const end of ["read", "failed"]) {
      vi.mocked(api.GET).mockResolvedValue(ok({ kept: kept({ due: true }) }));
      let done: (v: unknown) => void = () => undefined, fail: (e: Error) => void = () => undefined;
      call.mockImplementation((() => new Promise((r, x) => { done = r; fail = x; })) as never);
      const a = asked();
      await vi.waitFor(() => { expect(a.onRead).toHaveBeenCalled(); });
      a.run.stopped = true;
      if (end === "read") done({ company_url: PAGE, company_id: "9" }); else fail(new Error("Stopped."));
      expect(await a.answer).toBeNull();
    }
    expect(put).not.toHaveBeenCalled();
  });

  it("says so when the address saved is no company page", async () => {
    await expect(asked({ linkedinUrl: "https://www.linkedin.com/school/contoh/" }).answer).rejects.toThrow(/is not a company page/);
  });
});

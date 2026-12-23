import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import * as companion from "../companion";
import { failure, ok } from "../test-utils";
import { companyNumber, maybeTheNumber, newStarting, START_WAIT_MS } from "./companyNumber";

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
  return { run, onRead, answer: companyNumber({ companyId: "comp_1", linkedinUrl: "my.linkedin.com/company/Northwind-Trading/about/", run, onRead, withName: true, ...over }) };
};
/** The companion reads number from the page (or fails, or answers when told to). */
const reads = (what: { number: string; name?: string } | Error) => vi.spyOn(companion, "companionCall").mockImplementation(((action: string, args: { company_url: string }) => (
  action === "cancel" ? Promise.resolve(true) : what instanceof Error ? Promise.reject(what)
    : Promise.resolve({ company_url: args.company_url, company_id: what.number, company_name: what.name ?? "" })
)) as never);

describe("LinkedIn's number for a company (1.254.9)", () => {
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

  // Filled in from before 1.254.9: a contact's check or a client's pull noted the number, not the name LinkedIn shows.
  it("kept without LinkedIn's name is read again first where the name is used too, and then has it", async () => {
    serve(kept({ linkedinCompanyName: null }));
    const put = keeps();
    reads({ number: "1234567", name: "Northwind Trading" });
    const a = asked();
    expect(await a.answer).toEqual({ id: "1234567", name: "Northwind Trading", kept: false });
    expect(a.onRead).toHaveBeenCalledOnce();
    expect(put.mock.calls[0]?.[1], "for everyone: read once").toMatchObject({ body: { linkedinCompanyId: "1234567", linkedinCompanyName: "Northwind Trading" } });
  });

  it("kept without LinkedIn's name is used as it is when the page cannot be read, and at once where only the number is", async () => {
    serve(kept({ linkedinCompanyName: null }));
    keeps();
    const call = reads(new Error("LinkedIn did not finish loading the company's People page."));
    expect(await asked().answer).toEqual({ id: "1234567", name: "", kept: true });
    call.mockClear();
    expect(await asked({ withName: false }).answer).toEqual({ id: "1234567", name: "", kept: true });
    expect(call, "LinkedIn is not opened").not.toHaveBeenCalled();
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
      call.mockImplementation(() => new Promise((r, x) => { done = r; fail = x; }));
      const a = asked();
      await vi.waitFor(() => { expect(a.onRead).toHaveBeenCalled(); });
      a.run.stopped = true;
      if (end === "read") done({ company_url: PAGE, company_id: "9" }); else fail(new Error("Stopped."));
      expect(await a.answer).toBeNull();
    }
    expect(put).not.toHaveBeenCalled();
  });

  // The companion's own messages.
  it.each([
    ["LinkedIn did not show the company filter as Northwind Trading. Check the company's LinkedIn page.", true],
    ["LinkedIn did not show the company filter as Busy Location Sdn Bhd (it showed \"sign in\"). Check the company's LinkedIn page.", true],
    ["LinkedIn did not finish loading. Check again.", true],
    ["LinkedIn did not answer within 80 seconds. Check the LinkedIn tab (are you signed in, did the page load?), then try again.", true],
    ["The LinkedIn tab was changed or closed. Nothing was saved; check again.", true],
    ["The LinkedIn job search changed (f_C). The jobs found are kept: start again to read more.", true],
    ["LinkedIn did not finish loading the job results. The jobs found are kept.", true],
    ["LinkedIn needs you to sign in or complete a check. The agent will stop.", false],
    ["LinkedIn needs a verification check. The agent will stop.", false],
    ["LinkedIn is showing an access or usage restriction. The agent will stop.", false],
    ["The LinkedIn companion did not answer. Check the LinkedIn tab, then try again.", false],
    ["The companion is busy with another check. Wait for it, or stop it.", false],
    ["The companion does not know this action. Update it.", false],
    ["Connect this HyPlug first: click the companion icon in its tab.", false],
    ["The LinkedIn job search tab was closed. The jobs found are kept.", false],
    ["LinkedIn did not show the location filter as Malaysia.", false],
    ["The companion was reloaded. Refresh this page.", false],
    ["The LinkedIn job search has ended. Start it again from HyPlug.", false],
    ["The LinkedIn job search changed (keywords). The jobs found are kept: start again to read more.", false],
    ["The LinkedIn job search changed (the tab left LinkedIn Jobs search). The jobs found are kept: start again to read more.", false],
    ["LinkedIn is showing jobs in Singapore, not Malaysia. Set the location on LinkedIn, then use the search already open.", false],
  ])("may be why a search stopped, or not: %s", (why, may) => {
    expect(maybeTheNumber(why)).toBe(may);
  });

  it("says so when the address saved is no company page", async () => {
    await expect(asked({ linkedinUrl: "https://www.linkedin.com/school/contoh/" }).answer).rejects.toThrow(/is not a company page/);
  });
});

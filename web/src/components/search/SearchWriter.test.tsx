// Say who you want: typed (or said), the AI writes the search from the
// company's own lists; it fills the boolean and the filters to check, and
// Undo puts back the search as it was.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient, sentBody, testMe } from "../../test-utils";
import { EMPTY, fromWritten, type SearchState } from "./candidateSearch";
import { AdvancedSearch } from "./AdvancedSearch";
import { SearchWriter } from "./SearchWriter";

const SAID = "finance manager or head of finance, ACCA or CPA, manufacturing, in KL, under RM 9k";
const WRITTEN = {
  boolean: '("finance manager" OR "head of finance") NOT audit', certifications: ["ACCA", "CPA"], industry: ["Financial Services / FSI – Banking"],
  location: "Kuala Lumpur", noticeMaxDays: 45, expectedSalaryMax: { amount: "9000", currency: "MYR" }, skillsMatch: "all", limit: 25,
} satisfies Schemas["CandidateSearch"];

const LONG = "A specialization named at such length that it is longer than the hundred characters a choice may be, so left out";

const NOTHING_FOUND = "The AI found nothing to search by: say a job title, skills, an industry or where they are.";
/** The server: the lists, and the AI writing WRITTEN (or failing; or still writing while `writing()` says so). */
type Server = { may?: Permission[]; failed?: boolean; why?: string; writing?: () => boolean; usedPending?: boolean; search?: Schemas["CandidateSearch"] };
function server({ may = ["matching:create", "dictations:create"], failed = false, why = NOTHING_FOUND, writing = () => false, usedPending = false, search = WRITTEN }: Server = {}) {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => (path === "/v1/candidates/used-values" && usedPending
    ? new Promise(() => {}) // the lists never come
    : Promise.resolve(ok(
      path === "/v1/me" ? testMe(may)
        : path === "/v1/settings/fields" ? { lists: [{ name: "certification", options: [{ key: "acca", label: "ACCA" }, { key: "cpa", label: "CPA" }] }], mandatory: [] }
          : path === "/v1/candidates/used-values" ? { tags: [], skills: ["SAP FICO"], industries: [], specializations: ["Finance & Accounting", LONG], certifications: ["acca"] }
            : writing() ? { id: "tsw_1", status: "writing", search: null, error: null }
              : failed ? { id: "tsw_1", status: "failed", search: null, error: why }
                : { id: "tsw_1", status: "done", search, error: null },
    )))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ id: "tsw_1", status: "writing", search: null, error: null }));
  return Object.assign(post, { get });
}
const writingsAsked = (get: { mock: { calls: unknown[][] } }) => get.mock.calls.filter((c) => c[0] === "/v1/talent-searches/writings/{writingId}").length;

function Page({ start = EMPTY }: { start?: SearchState }) {
  const [draft, setDraft] = useState(start);
  return (
    <>
      <SearchWriter draft={draft} onWritten={setDraft} />
      <button type="button" onClick={() => { setDraft((d) => ({ ...d, nationality: ["MY"] })); }}>Pick Malaysian</button>
      <output data-testid="draft">{JSON.stringify(draft)}</output>
    </>
  );
}
const draft = () => JSON.parse(screen.getByTestId("draft").textContent) as SearchState;

class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
}
const devices = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
beforeEach(() => { // a browser that can record (the mic shows)
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn() } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (devices) Object.defineProperty(navigator, "mediaDevices", devices);
  else Reflect.deleteProperty(navigator, "mediaDevices");
});

describe("say who you want", () => {
  it("writes the search from what was typed and the company's lists; Undo puts back the search as it was", async () => {
    const post = server();
    renderWithClient(<Page start={{ ...EMPTY, boolean: "old search" }} />);
    const box = await screen.findByLabelText("Who are you looking for?");
    expect(screen.getByRole("button", { name: "Speak who you want" })).toBeTruthy();
    fireEvent.change(box, { target: { value: SAID } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    await waitFor(async () => { // the lists are in before asking
      fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
      await Promise.resolve();
      expect(post).toHaveBeenCalled();
    });
    const body = sentBody(post) as { said: string; options: Schemas["SearchWritingOptions"] };
    expect(body.said).toBe(SAID); // the server takes the money out before the AI
    expect(body.options.certifications).toEqual(["ACCA", "CPA"]); // the Settings list, each once
    expect(body.options.specialization).toEqual(["Finance & Accounting"]);
    expect(body.options.industry).toContain("Financial Services / FSI – Banking"); // by name, as people say them
    expect(body.options.specialization).not.toContain(LONG); // longer than a choice may be: the request would be refused

    await waitFor(() => { expect(screen.getByText(/Written by AI/)).toBeTruthy(); }, { timeout: 5000 });
    expect(draft()).toMatchObject({
      boolean: WRITTEN.boolean, certifications: ["ACCA", "CPA"], industry: ["industry_banking"], location: "Kuala Lumpur",
      noticeMaxDays: 60, salaryMax: "9000",
    });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(draft().boolean).toBe("old search");
    expect(draft().certifications).toEqual([]);
  });

  it("says why when the AI could not write the search, and keeps the search as it was", async () => {
    server({ failed: true });
    renderWithClient(<Page start={{ ...EMPTY, boolean: "kept" }} />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: "someone good" } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
    expect((await screen.findByRole("alert", {}, { timeout: 5000 })).textContent).toContain("nothing to search by");
    expect(draft().boolean).toBe("kept");
  });

  it("links Settings > AI provider when the company's AI key was refused", async () => {
    server({ failed: true, why: "your company's AI key was refused (an owner or admin can fix it in Settings > AI provider)" });
    renderWithClient(<Page />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: "someone good" } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
    const link = await screen.findByRole("link", { name: "Settings > AI provider" }, { timeout: 5000 });
    expect(link.getAttribute("href")).toBe("#/ai-provider");
    expect(link.closest("p")?.textContent).toBe("Your company's AI key was refused (an owner or admin can fix it in Settings > AI provider).");
  });

  it("is not offered to those who may not use the AI search, and has no mic for those who may not dictate", async () => {
    server({ may: ["candidates:read"] });
    renderWithClient(<Page />);
    await waitFor(() => { expect(screen.queryByLabelText("Who are you looking for?")).toBeNull(); });
    cleanup();
    vi.restoreAllMocks();
    server({ may: ["matching:create"] });
    renderWithClient(<Page />);
    await screen.findByLabelText("Who are you looking for?");
    expect(screen.queryByRole("button", { name: "Speak who you want" })).toBeNull();
  });

  it("shows the boolean written in Advanced search, to check and change before searching", async () => {
    server();
    const onSearch = vi.fn();
    renderWithClient(<AdvancedSearch value={EMPTY} canSeeSalary onSearch={onSearch} onClose={vi.fn()} />);
    expect(screen.queryByRole("textbox", { name: /Boolean search/ })).toBeNull(); // none yet: the search bar has its own
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    await waitFor(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
      await Promise.resolve();
      expect(screen.queryByText(/Writing the search|Written by AI/)).toBeTruthy();
    });
    const boolean = await screen.findByRole<HTMLInputElement>("textbox", { name: /Boolean search/ }, { timeout: 5000 });
    expect(boolean.value).toBe(WRITTEN.boolean);
    fireEvent.change(boolean, { target: { value: '"finance manager" NOT audit' } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect((onSearch.mock.calls[0]?.[0] as SearchState).boolean).toBe('"finance manager" NOT audit');
  });

  it("rounds notice and updated up to the choices offered, and keeps only a ringgit salary cap", () => {
    const w = (more: Partial<Schemas["CandidateSearch"]>): Schemas["CandidateSearch"] => ({ limit: 25, skillsMatch: "all", ...more });
    expect(fromWritten(w({ noticeMaxDays: 45, updatedWithinDays: 10, expectedSalaryMax: { amount: "6000", currency: "SGD" } }), () => undefined))
      .toMatchObject({ noticeMaxDays: 60, updatedWithinDays: 30, salaryMax: "" });
    expect(fromWritten(w({ noticeMaxDays: 200, industry: ["Unknown"] }), () => undefined)).toMatchObject({ noticeMaxDays: 90, industry: ["Unknown"] });
  });

  it("keeps the source and tags chosen (the AI does not write them) and All skills when none are written", async () => {
    // As the server sends it with no skills written: no skillsMatch either.
    server({ search: { boolean: WRITTEN.boolean, certifications: WRITTEN.certifications, limit: 25 } as Schemas["CandidateSearch"] });
    renderWithClient(<Page start={{ ...EMPTY, source: ["linkedin"], tags: ["relocate"], skillsMatch: "any" }} />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
    await waitFor(() => { expect(screen.getByText(/Written by AI/)).toBeTruthy(); }, { timeout: 5000 });
    expect(draft()).toMatchObject({ source: ["linkedin"], tags: ["relocate"], skillsMatch: "all" });
  });

  it("Undo puts back what was chosen while the AI was writing, too", async () => {
    let still = true;
    server({ writing: () => still });
    renderWithClient(<Page />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
    await screen.findByText("Writing the search…");
    fireEvent.click(screen.getByRole("button", { name: "Pick Malaysian" })); // chosen meanwhile
    still = false;
    await waitFor(() => { expect(screen.getByText(/Written by AI/)).toBeTruthy(); }, { timeout: 5000 });
    expect(draft().nationality).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(draft().nationality).toEqual(["MY"]);
  });

  it("stops asking once closed while the AI writes", async () => {
    const post = server({ writing: () => true });
    const view = renderWithClient(<Page />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    await waitFor(() => { expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(false); });
    fireEvent.click(screen.getByRole("button", { name: /Make the search/ }));
    await waitFor(() => { expect(writingsAsked(post.get)).toBeGreaterThan(0); }, { timeout: 4000 });
    view.rerender(<p>Closed</p>); // Advanced search shut
    const asked = writingsAsked(post.get);
    await new Promise((r) => setTimeout(r, 3500));
    expect(writingsAsked(post.get)).toBe(asked);
  }, 15000);

  it("asks only once the company's lists are in", async () => {
    server({ usedPending: true });
    renderWithClient(<Page />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ }).disabled).toBe(true);
  });

  it("shows the boolean tips once in Advanced search, when the boolean written is cleared too", async () => {
    server();
    renderWithClient(<AdvancedSearch value={{ ...EMPTY, boolean: "SAP" }} canSeeSalary onSearch={vi.fn()} onClose={vi.fn()} />);
    const boolean = await screen.findByRole<HTMLInputElement>("textbox", { name: /Boolean search/ });
    fireEvent.change(boolean, { target: { value: "" } });
    expect(screen.getAllByText(/any ending/)).toHaveLength(1);
  });
  it("writes the search for a role that may not read the company's lists (no settings:read), from what candidates have", async () => {
    const post = server();
    const usual = post.get.getMockImplementation() as unknown as (path: string) => Promise<unknown>;
    post.get.mockImplementation(((path: string) => (path === "/v1/settings/fields" || path === "/v1/industries"
      ? Promise.resolve(failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403)) : usual(path))) as never);
    renderWithClient(<Page />);
    fireEvent.change(await screen.findByLabelText("Who are you looking for?"), { target: { value: SAID } });
    const make = screen.getByRole<HTMLButtonElement>("button", { name: /Make the search/ });
    await waitFor(() => { expect(make.disabled, "not greyed out for ever").toBe(false); });
    fireEvent.click(make);
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect((sentBody(post) as { options: Schemas["SearchWritingOptions"] }).options.skills).toEqual(["SAP FICO"]);
  });
});

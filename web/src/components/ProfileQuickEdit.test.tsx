import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { CandidateDetail } from "../pages/CandidateDetail";
import { failure, invalidField, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { QuickIndustries, QuickSource, QuickSpecialization, QuickTags, QuickWords } from "./ProfileQuickEdit";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const USED = { tags: ["Relocate", "Audit"], skills: [], industries: [], specializations: [], certifications: [] };
const SUGGESTION = "/v1/candidates/{candidateId}/industry-suggestion";
/** What the page asked the server for, each time. */
let asked: string[] = [];
/** What the server answers; suggestion: the industry of their employer. */
function server({ suggestion, settings = testFieldSettings() }: { suggestion?: unknown; settings?: never } = {}) {
  asked = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    asked.push(path);
    if (path === "/v1/settings/fields") return Promise.resolve(ok(settings));
    if (path === "/v1/candidates/used-values") return Promise.resolve(ok(USED));
    if (path === SUGGESTION) return Promise.resolve(suggestion ?? failure("NOT_FOUND", "No such candidate.", undefined, 404));
    return Promise.resolve(ok({ favourites: { itSkill: ["SAP"] } }));
  }) as never);
  // As the server does: the change saved, one version on.
  return vi.spyOn(api, "PATCH").mockImplementation(((_: string, init: { body: { version: number } }) =>
    Promise.resolve(ok(testCandidate({ ...init.body, version: init.body.version + 1 })))));
}
const open = async (name: string) => {
  const b = await screen.findByRole<HTMLButtonElement>("button", { name });
  await waitFor(() => { expect(b.disabled).toBe(false); });
  fireEvent.click(b);
};
/** The items of a dropdown's group, by its name. */
const optionsIn = (group: string) => [...screen.getByRole("list", { name: group }).querySelectorAll(".fav-pick")].map((b) => b.textContent);
const chips = () => screen.queryAllByRole("button", { name: /^Remove / }).map((b) => b.getAttribute("aria-label")?.replace("Remove ", ""));

describe("editing a profile's lists in place", () => {
  it("changes the specialization at once, and says it is saved", async () => {
    const patch = server();
    renderWithClient(<QuickSpecialization candidate={testCandidate({ version: 4, specialization: null })} canEdit />);
    await open("Specialization: not set. Change");
    expect(optionsIn("All specializations"), "Settings' list").toEqual(["Cybersecurity", "Accounting & Finance"]);
    fireEvent.click(await screen.findByRole("button", { name: "Cybersecurity" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 4, specialization: "Cybersecurity" }); });
    expect(await screen.findByText("✓ Saved")).toBeTruthy();
  });

  it("adds an IT skill from the list (favourites first) and removes one", async () => {
    const patch = server();
    const { rerender } = renderWithClient(<QuickWords candidate={testCandidate({ version: 4, skills: ["Java", "Excel"] })} canEdit field="skills" />);
    await open("Add an IT skill");
    expect(await screen.findByRole("list", { name: "Your favourites" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Java" }), "one already there is not offered").toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "SAP" }));
    await waitFor(() => { expect(sentBody(patch), "a word no longer in the list stays until removed").toEqual({ version: 4, skills: ["Java", "Excel", "SAP"] }); });
    rerender(<QuickWords candidate={testCandidate({ version: 5, skills: ["Java", "Excel", "SAP"] })} canEdit field="skills" />);
    fireEvent.click(screen.getByRole("button", { name: "Remove Java" }));
    await waitFor(() => { expect(sentBody(patch, 1)).toEqual({ version: 5, skills: ["Excel", "SAP"] }); });
  });

  it("puts the person's favourite IT skills on top, and a star makes one a favourite", async () => {
    server();
    let saved: unknown = { favourites: { itSkill: ["Python"], country: ["SG"] } }; // as the server keeps them
    vi.mocked(api.GET).mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : saved))) as never);
    const put = vi.spyOn(api, "PUT").mockImplementation(((_: string, init: { body: { favourites: object } }) => {
      saved = { favourites: { ...(saved as { favourites: object }).favourites, ...init.body.favourites } };
      return Promise.resolve(ok(saved));
    }) as never);
    renderWithClient(<QuickWords candidate={testCandidate({ skills: [] })} canEdit field="skills" />);
    await open("Add an IT skill");
    await waitFor(() => { expect(optionsIn("Your favourites")).toEqual(["Python"]); });
    expect(optionsIn("All IT skills"), "every other skill is still there").toEqual(["Java", "SAP"]);
    fireEvent.click(screen.getByRole("button", { name: "Keep Java at the top (favourite)" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put), "only IT skills: the countries stay as saved").toEqual({ favourites: { itSkill: ["Python", "Java"] } });
    expect(screen.getByRole("button", { name: "Remove Java from your favourites" }), "starred at once").toBeTruthy();
    expect(optionsIn("All IT skills"), "but nothing moves under the mouse while open").toEqual(["Java", "SAP"]);
    await open("Add an IT skill");
    await open("Add an IT skill");
    await waitFor(() => { expect(optionsIn("Your favourites"), "on top the next time").toEqual(["Python", "Java"]); });
  });

  it("only offers the list, even to an admin: the lists are changed in Settings", async () => {
    // The candidate's page as an admin sees it: their permissions passed in, as the app does.
    const candidate = testCandidate({ skills: [] });
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(candidate));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      if (path === "/v1/me/preferences") return Promise.resolve(ok({ favourites: {} }));
      return Promise.resolve(ok({ items: [] }));
    }) as never);
    renderWithClient(<CandidateDetail id={candidate.id} permissions={[...RECRUITER, "settings:manage", "candidates:update"]} />);
    await screen.findByRole("heading", { name: candidate.fullName });
    await open("Add an IT skill");
    await screen.findByRole("button", { name: "SAP" });
    const menu = within(screen.getByLabelText("Find IT skills").closest(".fav-menu") as HTMLElement);
    expect(menu.queryByRole("button", { name: /^Rename / })).toBeNull();
    expect(menu.queryByRole("button", { name: /from the list$/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Find IT skills"), { target: { value: "Rust" } });
    expect(menu.queryByRole("button", { name: /^\+ Add/ })).toBeNull();
    expect(menu.getByText("None match."), "a word not in the list cannot be added").toBeTruthy();
  });

  it("only shows them to someone who may not change the profile", async () => {
    server();
    const c = testCandidate({ certifications: ["ACCA"], tags: ["Relocate"], source: "careers_page", currentCompany: "Northwind Trading Sdn Bhd" });
    renderWithClient(<><QuickWords candidate={c} canEdit={false} field="certifications" /><QuickTags candidate={c} canEdit={false} />
      <p><QuickSource candidate={c} canEdit={false} /></p><QuickIndustries candidate={c} canEdit={false} /></>);
    expect(await screen.findByText("Careers page"), "the source in words").toBeTruthy();
    expect([screen.getByText("ACCA"), screen.getByText("Relocate")]).toHaveLength(2);
    expect(screen.queryByRole("button")).toBeNull();
    expect(asked, "their employer's industry is not asked for").not.toContain(SUGGESTION);
  });
});

describe("tags (1.261.6)", () => {
  const typed = (value: string) => {
    fireEvent.change(screen.getByLabelText("A new tag, or one used before"), { target: { value } });
    fireEvent.keyDown(screen.getByLabelText("A new tag, or one used before"), { key: "Enter" });
  };

  it("saves each one at once; several typed in a row build on each other", async () => {
    const patch = server();
    const c = testCandidate({ version: 4, tags: ["Big 4"] });
    const { rerender } = renderWithClient(<QuickTags candidate={c} canEdit />);
    await open("Add a tag");
    typed("Contract");
    typed("Hybrid only");
    expect(chips(), "shown before the first is saved").toEqual(["Big 4", "Contract", "Hybrid only"]);
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect([sentBody(patch, 0), sentBody(patch, 1)]).toEqual([{ version: 4, tags: ["Big 4", "Contract"] }, { version: 5, tags: ["Big 4", "Contract", "Hybrid only"] }]);
    expect(await screen.findByText("✓ Saved")).toBeTruthy();
    // The page read again, with a tag a colleague added since.
    rerender(<QuickTags candidate={testCandidate({ version: 7, tags: ["Big 4", "Contract", "Hybrid only", "Audit"] })} canEdit />);
    expect(chips()).toEqual(["Big 4", "Contract", "Hybrid only", "Audit"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove Contract" }));
    await waitFor(() => { expect(sentBody(patch, 2)).toEqual({ version: 7, tags: ["Big 4", "Hybrid only", "Audit"] }); });
  });

  it("puts back what is saved when one is refused, and says why", async () => {
    const patch = server();
    patch.mockResolvedValue(invalidField("tags", "at most 50"));
    renderWithClient(<QuickTags candidate={testCandidate({ tags: ["Big 4"] })} canEdit />);
    await open("Add a tag");
    typed("Contract");
    expect((await screen.findByRole("alert")).textContent).toContain("Tags: at most 50");
    expect(chips(), "not shown as theirs").toEqual(["Big 4"]);
  });
});

describe("the source (1.261.6)", () => {
  it("is picked from Settings' list, or cleared, and saved at once", async () => {
    const patch = server();
    const { rerender } = renderWithClient(<QuickSource candidate={testCandidate({ version: 4, source: null })} canEdit />);
    await open("Source: not set. Change");
    expect(optionsIn("All sources")).toEqual(["JobStreet", "LinkedIn", "Referral", "Careers page", "Direct", "Other"]);
    fireEvent.click(screen.getByRole("button", { name: "Referral" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 4, source: "referral" }); });
    rerender(<QuickSource candidate={testCandidate({ version: 5, source: "referral" })} canEdit />);
    await open("Source: Referral. Change");
    fireEvent.click(screen.getByRole("button", { name: "— None" }));
    await waitFor(() => { expect(sentBody(patch, 1)).toEqual({ version: 5, source: null }); });
  });

  it("keeps showing one that is no longer in the list, and cannot be emptied when Settings makes it mandatory", async () => {
    server({ settings: testFieldSettings([{ form: "candidate", field: "source" }]) });
    renderWithClient(<QuickSource candidate={testCandidate({ source: "job_fair" })} canEdit />);
    await screen.findByRole("button", { name: "Source: job_fair. Change" });
    await waitFor(async () => {
      if (!screen.queryByRole("list", { name: "All sources" })) await open("Source: job_fair. Change");
      expect(optionsIn("All sources"), "with the list").toContain("JobStreet");
    });
    expect(optionsIn("All sources")).toContain("job_fair");
    expect(screen.queryByRole("button", { name: "— None" })).toBeNull();
  });
});

describe("industries", () => {
  /** What GET .../industry-suggestion answers for someone whose employer is a bank. */
  const theirs = (over: object = {}) => ({ candidateVersion: 4, catalogueVersion: 1, status: "ready", reason: "Verified employer subindustry", categoryId: "industry_banking", employerIndex: 1,
    employers: [{ index: 0, name: "Bluewater Logistics", title: "Clerk", current: false }, { index: 1, name: "Northwind Trading Sdn Bhd", title: "Finance Manager", current: true }], ...over });
  const candidate = (over: object = {}) => testCandidate({ version: 4, currentCompany: "Northwind Trading Sdn Bhd", currentTitle: "Finance Manager",
    industrySelections: { catalogueVersion: 1, ids: ["industry_education"], primaryId: "industry_education" }, ...over });
  const suggested = "Add FSI – Banking as the current industry: suggested from their employer, Northwind Trading Sdn Bhd";
  const timesAsked = () => asked.filter((path) => path === SUGGESTION).length;

  it("adds one found by typing its name or another word for it, the first one becoming the current one", async () => {
    const patch = server();
    renderWithClient(<QuickIndustries candidate={testCandidate({ version: 4, industrySelections: { catalogueVersion: 1, ids: [] } })} canEdit />);
    await open("Add an industry");
    const found = (value: string) => { fireEvent.change(screen.getByLabelText("Find industries"), { target: { value } }); return screen.getAllByRole("option").map((o) => o.textContent); };
    expect(found("sap"), "SAP is one of its other words").toEqual(["Tech – ERP/CRM/HCM/Application Information Technology & Services"]);
    for (const value of ["fsi banking", "FSI - Banking", "services/fsi", "FSI – Banking"]) {
      expect(found(value), `${value}: whatever the dash`).toEqual(["FSI – Banking Financial Services"]);
    }
    found("bank");
    fireEvent.click(screen.getByRole("option", { name: /^FSI – Banking/ }));
    await waitFor(() => {
      expect(sentBody(patch)).toEqual({ version: 4, industrySelections: { catalogueVersion: 1, ids: ["industry_banking"], primaryId: "industry_banking" }, industry: "Financial Services" });
    });
    expect(timesAsked(), "no employer: nothing to suggest").toBe(0);
  });

  it("makes another one the current one by pressing its name (1.261.6)", async () => {
    const patch = server();
    renderWithClient(<QuickIndustries canEdit candidate={candidate({ industrySelections: { catalogueVersion: 1, ids: ["industry_banking", "industry_education"], primaryId: "industry_education" } })} />);
    const name = await screen.findByRole("button", { name: "Make FSI – Banking the current industry" });
    expect(name.title, "said on hover too, with the full name").toBe("Financial Services / FSI – Banking: press to make it the current one");
    expect(screen.queryByRole("button", { name: /^Make Education/ }), "the current one is that already").toBeNull();
    expect(screen.getByText("Education").textContent).toContain("Current");
    fireEvent.click(name);
    await waitFor(() => {
      expect(sentBody(patch)).toEqual({ version: 4, industry: "Financial Services",
        industrySelections: { catalogueVersion: 1, ids: ["industry_banking", "industry_education"], primaryId: "industry_banking" } });
    });
  });

  it("suggests their employer's as a dashed chip saying where it comes from, and adds it as the current one (1.261.6)", async () => {
    const patch = server({ suggestion: ok(theirs()) });
    const { rerender } = renderWithClient(<QuickIndustries candidate={candidate()} canEdit />);
    const chip = await screen.findByRole("button", { name: suggested });
    expect([chip.textContent, chip.title]).toEqual(["+ FSI – Banking", `Financial Services / FSI – Banking. ${suggested}`]);
    fireEvent.click(chip);
    await waitFor(() => {
      expect(sentBody(patch)).toEqual({ version: 4, industry: "Financial Services",
        industrySelections: { catalogueVersion: 1, ids: ["industry_education", "industry_banking"], primaryId: "industry_banking" } });
    });
    rerender(<QuickIndustries canEdit candidate={candidate({ version: 5, industrySelections: { catalogueVersion: 1, ids: ["industry_banking", "industry_education"], primaryId: "industry_banking" } })} />);
    expect(screen.queryByRole("button", { name: suggested }), "one of theirs now").toBeNull();
    expect(timesAsked(), "not read again after every change: their jobs are the same").toBe(1);
  });

  it("stays open while several are chosen: each builds on the one before, a second press takes one out", async () => {
    const patch = server();
    renderWithClient(<QuickIndustries candidate={testCandidate({ version: 4, industrySelections: { catalogueVersion: 1, ids: [] } })} canEdit />);
    await open("Add an industry");
    fireEvent.click(screen.getByRole("option", { name: "Education" }));
    fireEvent.click(screen.getByRole("option", { name: "Financial Services, closed" }));
    fireEvent.click(screen.getByRole("option", { name: "FSI – Banking" }));
    expect(screen.getByRole("option", { name: "FSI – Banking" }).getAttribute("aria-selected"), "marked at once").toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Education" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(3); });
    const sent = (n: number) => sentBody(patch, n) as { version: number; industry: string; industrySelections: { ids: string[]; primaryId: string } };
    expect([0, 1, 2].map((n) => [sent(n).version, sent(n).industry, sent(n).industrySelections.ids, sent(n).industrySelections.primaryId])).toEqual([
      [4, "Education", ["industry_education"], "industry_education"],
      [5, "Education", ["industry_education", "industry_banking"], "industry_education"],
      [6, "Financial Services", ["industry_banking"], "industry_banking"],
    ]);
    fireEvent.keyDown(screen.getByLabelText("Find industries"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("shows what the server has again when a change is refused, and says why", async () => {
    server().mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field: "industrySelections", message: "is mandatory" }] }));
    renderWithClient(<QuickIndustries candidate={candidate()} canEdit />);
    await open("Remove Education");
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Remove Education" })).toBeTruthy();
  });

  it("shows no suggestion, and no error, when there is none to trust", async () => {
    for (const suggestion of [
      failure("SERVICE_UNAVAILABLE", "Try again shortly.", undefined, 503),
      ok(theirs({ status: "needs_review", categoryId: undefined, employerIndex: undefined, reason: "Employer industry not recognized" })),
      ok(theirs({ catalogueVersion: 2 })), // the industries changed since the page read them
      ok(theirs({ candidateVersion: 5 })), // their job changed since: the page does not show it yet
      ok(theirs({ categoryId: "industry_gone" })),
    ]) {
      server({ suggestion });
      renderWithClient(<QuickIndustries candidate={candidate()} canEdit />);
      await waitFor(() => { expect(timesAsked()).toBe(1); });
      await Promise.resolve();
      expect(screen.queryByRole("button", { name: /suggested from their employer/ })).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByRole("button", { name: "Add an industry" }), "chosen by hand as ever").toBeTruthy();
      cleanup();
      vi.restoreAllMocks();
    }
  });
});

describe("two quick changes in a row", () => {
  it("sends the second from the version the first made, not a stale one", async () => {
    const patch = server();
    const c = testCandidate({ id: "cand_01jbz6w0m0k8q9x2r3s4t5v6q1", version: 4, specialization: null, skills: [] });
    renderWithClient(<><QuickSpecialization candidate={c} canEdit /><QuickWords candidate={c} canEdit field="skills" /></>);
    await open("Specialization: not set. Change");
    fireEvent.click(await screen.findByRole("button", { name: "Cybersecurity" }));
    await open("Add an IT skill");
    fireEvent.click(screen.getByRole("button", { name: "Python" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 0)).toEqual({ version: 4, specialization: "Cybersecurity" });
    expect(sentBody(patch, 1), "both made before the page showed version 5").toEqual({ version: 5, skills: ["Python"] });
  });
});

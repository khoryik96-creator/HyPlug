import { cleanup, within, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Candidate, type Permission } from "../api/client";
import { candidateKey } from "../api/keys";
import { failure, ok, RECRUITER, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CandidateDetail } from "./CandidateDetail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  sessionStorage.clear(); // the section last open on a candidate (1.204.0)
});

/** Answers the page's reads: the candidate (or `candidateResult`) and an empty document list. */
function mockReads(candidateResult: () => unknown) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(candidateResult());
    if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: [] }));
    return Promise.reject(new Error(`unexpected GET ${path}`));
  }) as never);
}

async function show(candidate: Candidate, permissions: Permission[]) {
  mockReads(() => ok(candidate));
  const view = renderWithClient(<CandidateDetail id={candidate.id} permissions={permissions} />);
  await screen.findByRole("heading", { name: candidate.fullName });
  return view;
}

// Each button's name: an icon button's is its label (Edit profile is a pencil).
const buttons = () => screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);

describe("candidate page", () => {
  it("waits with editing while the AI reads the CV into the profile, then shows the filled-in profile on Details (1.176.1)", async () => {
    let reading = true;
    const before = testCandidate({ currentTitle: null, version: 1 });
    const cv = { id: "doc_1", candidateId: before.id, source: "original", fileName: "cv.pdf", contentType: "application/pdf", sizeBytes: 10,
      sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseError: null,
      pdfStatus: null, readingJob: "running", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(reading ? before : { ...before, currentTitle: "Finance Manager", version: 2 }));
      if (path === "/v1/candidates/{candidateId}/documents") return Promise.resolve(ok({ items: [{ ...cv, parseStatus: reading ? "queued" : "parsed" }] }));
      return Promise.reject(new Error(`unexpected GET ${path}`));
    }) as never);
    renderWithClient(<CandidateDetail id={before.id} permissions={RECRUITER} />);
    expect(await screen.findByText(/The AI is reading the CV and filling in this profile/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit profile" }).hasAttribute("disabled"), "no edit to be refused as stale").toBe(true);
    reading = false;
    await waitFor(() => { expect(screen.getByRole("button", { name: "Edit profile" }).hasAttribute("disabled")).toBe(false); }, { timeout: 5000 });
    await waitFor(() => { expect(get.mock.calls.filter((c) => c[0] === "/v1/candidates/{candidateId}").length, "read again on Details").toBeGreaterThan(1); });
    expect(await screen.findByText(/Finance Manager/)).toBeTruthy();
    expect(screen.queryByText(/The AI is reading the CV/)).toBeNull();
  });

  it("lets them edit anyway, as a CV waiting long for the reader never locks the profile (1.176.2)", async () => {
    const c = testCandidate();
    const cv = { id: "doc_1", candidateId: c.id, source: "original", fileName: "cv.pdf", contentType: "application/pdf", sizeBytes: 10,
      sha256: "0".repeat(64), status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseError: null,
      pdfStatus: null, readingJob: "waiting", parseStatus: "queued", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/candidates/{candidateId}" ? c
      : path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/candidates/{candidateId}/documents" ? { items: [cv] } : { items: [] }))) as never);
    renderWithClient(<CandidateDetail id={c.id} permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit anyway" }));
    expect(screen.queryByText(/The AI is reading the CV and filling/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    expect(screen.getByRole("button", { name: "Save" }).hasAttribute("disabled"), "their choice: they may save").toBe(false);
  });


  it("shows its actions as named icons, each with a tooltip", async () => {
    await show(testCandidate(), RECRUITER);
    const bar = screen.getByRole("toolbar", { name: "Candidate actions" });
    for (const name of ["Edit profile"]) {
      const b = within(bar).getByRole("button", { name });
      expect(b.textContent).toBe(""); // an icon, not a word
      expect(b.getAttribute("data-tip")).toBe(name);
    }
    expect(within(bar).getByRole("link", { name: "Screening call" }).getAttribute("href")).toContain("/screening");
  });

  it("opens Lead finder with the candidate picked, only for those who may find leads", async () => {
    const c = testCandidate();
    await show(c, [...RECRUITER, "leads:read", "leads:manage"]);
    expect(screen.getByRole("link", { name: "Find leads" }).getAttribute("href")).toBe(`#/leads/finder?candidate=${c.id}`);
    cleanup();
    await show(c, [...RECRUITER, "leads:read"]);
    expect(screen.queryByRole("link", { name: "Find leads" }), "not without leads:manage").toBeNull();
  });
  it("shows Find leads to a lead finder who may not edit the candidate", async () => {
    await show(testCandidate(), ["candidates:read", "documents:read", "leads:read", "leads:manage"]);
    const bar = screen.getByRole("toolbar", { name: "Candidate actions" });
    expect(within(bar).getAllByRole("link").map((l) => l.getAttribute("aria-label") ?? l.textContent)).toEqual(["Find leads"]);
    expect(within(bar).queryByRole("button", { name: "Edit profile" })).toBeNull();
  });

  it("explains when a saved screening call kept the later salary", async () => {
    const c = testCandidate();
    window.location.hash = `#/candidates/${c.id}?screeningSalary=kept`;
    await show(c, RECRUITER);
    expect(screen.getByRole("status").textContent).toContain("A later call already set the salary");
  });
  it("opens on Activity when a call was just saved, to show it", async () => {
    const c = testCandidate();
    window.location.hash = `#/candidates/${c.id}?tab=activity`;
    await show(c, ["candidates:read", "documents:read"]);
    expect(screen.getByRole("tab", { name: "Activity" }).getAttribute("aria-selected")).toBe("true");
  });
  it("opens on their jobs when come from the Jobs tab beside their CV, if they may see them", async () => {
    const c = testCandidate();
    window.location.hash = `#/candidates/${c.id}?tab=jobs`;
    await show(c, ["candidates:read", "pipeline:read"]);
    expect(screen.getByRole("tab", { name: "Jobs" }).getAttribute("aria-selected")).toBe("true");
    cleanup();
    sessionStorage.clear();
    await show(c, ["candidates:read"]);
    expect(screen.getByRole("tab", { name: "Details" }).getAttribute("aria-selected")).toBe("true");
  });
  it("opens Details first and exposes only permitted workspaces", async () => {
    await show(testCandidate(), ["candidates:read", "documents:read"]);
    expect(screen.getAllByRole("tab").map(tab => tab.textContent)).toEqual(["Details", "CV & files", "Activity", "Salary"]);
    expect(screen.getByRole("tab", {name: "Details"}).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("region", {name: "Documents"})).toBeNull();
    fireEvent.click(screen.getByRole("tab", {name: "CV & files"}));
    expect(await screen.findByRole("region", {name: "Documents"})).toBeTruthy();
  });

  it("shows the CV beside the details on request, remembers it, and not on the CV tab", async () => {
    localStorage.removeItem("hp.cvBeside");
    await show(testCandidate(), ["candidates:read", "documents:read"]);
    const toggle = screen.getByRole("button", { name: "CV beside" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("region", { name: "CV beside the details" })).toBeNull();
    fireEvent.click(toggle);
    expect(await screen.findByText("No CV yet. Add one in CV & files.")).toBeTruthy();
    expect(screen.getByRole("region", { name: "Profile" }), "the details stay").toBeTruthy();
    expect(localStorage.getItem("hp.cvBeside")).toBe("on");
    fireEvent.click(screen.getByRole("tab", { name: "CV & files" }));
    expect(screen.queryByRole("region", { name: "CV beside the details" }), "the CV tab shows it already").toBeNull();
    expect(screen.queryByRole("button", { name: "CV beside" }), "no switch that would do nothing there").toBeNull();
    cleanup();
    sessionStorage.clear(); // another visit: not back on the CV tab left open (1.204.0)
    await show(testCandidate(), ["candidates:read", "documents:read"]);
    expect(screen.getByRole("region", { name: "CV beside the details" }), "remembered").toBeTruthy();
    localStorage.removeItem("hp.cvBeside");
  });
  it("offers no CV beside to a role that may not see CVs", async () => {
    await show(testCandidate(), ["candidates:read"]);
    expect(screen.queryByRole("button", { name: "CV beside" })).toBeNull();
  });

  it("lists industries and tags in one column, under the specialization", async () => {
    await show(testCandidate(), ["candidates:read"]);
    const profile = screen.getByRole("region", { name: "Profile" });
    expect([...profile.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Work authorization", "Specialization", "Industries", "IT skills", "Certifications", "Tags", "Source"]);
    expect(profile.className, "one column on the candidate's page only (companies and contacts keep theirs)").toContain("one-column");
  });
  it("opens the CV workspace for a search highlight link", async () => {
    window.location.hash = `#/candidates/${testCandidate().id}?hl=Playwright`;
    await show(testCandidate(), ["candidates:read", "documents:read"]);
    expect(screen.getByRole("tab", {name: "CV & files"}).getAttribute("aria-selected")).toBe("true");
  });

  it("gives viewers no edit buttons", async () => {
    await show(testCandidate(), ["candidates:read", "candidates.compensation:read", "documents:read"]);
    expect(buttons()).not.toContain("Edit profile");
    expect(buttons()).not.toContain("Add salary");
  });

  it("lets recruiters edit the profile and the salary", async () => {
    await show(testCandidate(), RECRUITER);
    expect(buttons()).toContain("Edit profile");
    fireEvent.click(screen.getByRole("tab", {name: "Salary"}));
    expect(buttons()).toContain("Add salary");
  });

  it("opens the salary form from the card's + Add (the profile's form has no salary)", async () => {
    await show(testCandidate({ compensation: null }), RECRUITER);
    const current = screen.getAllByText("Current salary").map((el) => el.closest(".fact")).find(Boolean) as HTMLElement;
    fireEvent.click(within(current).getByRole("button", { name: "+ Add" }));
    expect(screen.getByRole("tab", { name: "Salary" }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByLabelText(/Current salary|Amount/)).toBeTruthy();
    expect(buttons()).not.toContain("Save profile");
  });

  it("changes a salary already recorded from the card", async () => {
    await show(testCandidate({ compensation: {
      version: 1, currentSalary: { amount: "9500.00", currency: "MYR", period: "month" }, expectedSalary: null, salaryNotes: null, updatedAt: "2026-11-01T00:00:00Z",
    } as never }), RECRUITER);
    fireEvent.click(screen.getByRole("button", { name: "Change current salary" }));
    expect(screen.getByRole("tab", { name: "Salary" }).getAttribute("aria-selected")).toBe("true");
    expect(buttons()).not.toContain("Edit salary"); // the form is open
  });

  it("lets sourcers edit the profile, but not see or edit salary", async () => {
    await show(testCandidate({ restrictedFields: ["compensation"] }), ["candidates:read", "candidates:update", "documents:read"]);
    expect(buttons()).toContain("Edit profile");
    fireEvent.click(screen.getByRole("tab", {name: "Salary"}));
    expect(screen.getByText(/restricted for your role/)).toBeTruthy();
    expect(buttons()).not.toContain("Add salary");
  });

  it("keeps an open form and what was typed when a background refresh fails", async () => {
    const candidate = testCandidate();
    let next: unknown = ok(candidate);
    mockReads(() => next);
    const { client } = renderWithClient(<CandidateDetail id={candidate.id} permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("Current title"), { target: { value: "Senior Accountant" } });

    next = failure("SERVICE_UNAVAILABLE", "The service is unavailable. Try again shortly.", undefined, 503);
    await client.refetchQueries({ queryKey: candidateKey(candidate.id) });

    expect(await screen.findByText("Showing the version loaded earlier.")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Current title").value).toBe("Senior Accountant");
  });

  it("shows nationality, source and work authorization in words", async () => {
    await show(
      testCandidate({ nationality: "MY", source: "careers_page", workAuthorization: { status: "expat_eligible", basis: "rp_t" } }),
      RECRUITER,
    );
    const banner = screen.getByRole("region", { name: "Candidate" });
    expect(within(banner).getByText("Malaysia")).toBeTruthy();
    // The source is under Details now, not on the card (its contact plate has email, phone and LinkedIn).
    expect(within(banner).queryByText("Careers page")).toBeNull();
    expect(within(screen.getByRole("region", {name: "Profile"})).getByText("Careers page")).toBeTruthy();
    expect(banner.textContent).toContain("Work authorization: RP-T"); // the column on the right
    expect(within(screen.getByRole("region", {name: "Profile"})).getByRole("button", {name: "Spousal / RP-T"})).toBeTruthy();
  });
});

describe("possible duplicates", () => {
  it("warns about candidates with the same phone or a similar name", async () => {
    const similar = { items: [{ candidate: { id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w8", fullName: "Siti Aishah", email: null, phone: null, currentTitle: "Accountant", currentCompany: null, location: null, workAuthorizationStatus: null, updatedAt: "2026-11-01T00:00:00Z" }, reasons: ["similar_name"] }] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/candidates/{candidateId}/similar") return Promise.resolve(ok(similar));
      if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(testCandidate()));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      return Promise.resolve(ok({ items: [] }));
    }));
    renderWithClient(<CandidateDetail id={testCandidate().id} permissions={RECRUITER} />);
    const warning = await screen.findByRole("region", { name: "Possible duplicates" });
    expect(warning.textContent).toContain("1 possible duplicate · similar name");
    expect(warning.textContent).not.toContain("Siti Aishah"); // one line until opened
    fireEvent.click(within(warning).getByRole("button", { name: "Review" }));
    expect(warning.textContent).toContain("Siti Aishah");
    expect(warning.textContent).toContain("similar name; Accountant");
  });

  it("merges a duplicate into this candidate after confirming", async () => {
    const similar = { items: [{ candidate: { id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w8", fullName: "Siti Aishah", email: null, phone: null, currentTitle: null, currentCompany: null, location: null, workAuthorizationStatus: null, updatedAt: "2026-11-01T00:00:00Z" }, reasons: ["same_phone"] }] };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path === "/v1/candidates/{candidateId}/similar") return Promise.resolve(ok(similar));
      if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(testCandidate()));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      return Promise.resolve(ok({ items: [] }));
    }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(testCandidate({ version: 4 })));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<CandidateDetail id={testCandidate().id} permissions={[...RECRUITER, "candidates:merge"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Review and merge" }));
    fireEvent.click(screen.getByRole("button", { name: "Merge into this one" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ duplicateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w8", version: 3 });
  });
});

describe("the candidate's card", () => {
  it("has email, phone and LinkedIn under where they live; clicking the email or number copies it", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await show(testCandidate({ email: "farah@example.com", phone: "+60123456789", linkedinUrl: "https://www.linkedin.com/in/farah" }), RECRUITER);
    const plate = within(screen.getByRole("region", { name: "Candidate" })).getByLabelText("Contact");
    expect([...plate.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Nationality", "Lives in", "Email", "Phone", "LinkedIn"]);
    fireEvent.click(within(plate).getByRole("button", { name: "farah@example.com: copy email" }));
    expect(await within(plate).findByText("Copied")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("farah@example.com");
    fireEvent.click(within(plate).getByRole("button", { name: "+60123456789: copy phone number" }));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith("+60123456789"); });
    expect(within(plate).getByRole("link", { name: "Profile ↗" }).getAttribute("href")).toBe("https://www.linkedin.com/in/farah");
    expect(screen.queryByRole("complementary", { name: "Contact summary" }), "no second contact box").toBeNull();
  });

  it("shows an alternate email and phone under the first ones, copied the same way, and WhatsApps a second number alone", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const view = await show(testCandidate({ email: "farah@example.com", altEmail: "farah.home@example.com", phone: null, altPhone: "+6591234567" }), RECRUITER);
    view.client.setQueryData(["me"], { permissions: ["emails:send", "notes:create"] }); // what WhatsApp needs
    const plate = within(screen.getByRole("region", { name: "Candidate" })).getByLabelText("Contact");
    expect([...plate.querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Nationality", "Lives in", "Email", "Alt. email", "Phone", "Alt. phone", "LinkedIn"]);
    fireEvent.click(within(plate).getByRole("button", { name: "farah.home@example.com: copy alternate email" }));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith("farah.home@example.com"); });
    fireEvent.click(within(plate).getByRole("button", { name: "+6591234567: copy alternate phone number" }));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith("+6591234567"); });
    expect((await within(plate).findByRole<HTMLButtonElement>("button", { name: "WhatsApp" })).disabled, "the second number is enough").toBe(false);
  });
});

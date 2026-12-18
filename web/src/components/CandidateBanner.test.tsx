import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { WorkAuthorizationPicker } from "./WorkAuthorizationPicker";
import { CandidateBanner, livesIn } from "./CandidateBanner";
import { raiseText, sinceText, waColumnLabel, waFor, waKind } from "./candidateLook";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settings = () => vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
const salary = {
  version: 1, updatedAt: "2026-11-01T00:00:00Z",
  currentSalary: { amount: "9500.00", currency: "MYR", period: "month" as const },
  expectedSalary: { min: "12000.00", max: null, currency: "MYR", period: "month" as const },
};

describe("work authorization colours", () => {
  it("map the stored status and pass to the five choices, and back", () => {
    expect(waKind(null)).toBe("unknown");
    expect(waKind({ status: "local" })).toBe("local");
    expect(waKind({ status: "expat_eligible", basis: "permanent_resident" })).toBe("pr");
    expect(waKind({ status: "expat_eligible", basis: "spouse_visa" })).toBe("expat");
    expect(waKind({ status: "requires_visa" })).toBe("needsPass");
    expect(waColumnLabel({ status: "expat_eligible", basis: "spouse_visa" })).toBe("Spouse visa");
    expect(waFor("pr", { status: "local", note: "Checked IC" })).toEqual({ status: "expat_eligible", basis: "permanent_resident", note: "Checked IC" });
    expect(waFor("unknown", { status: "local" })).toBeNull();
    expect(raiseText(salary)).toBe("+26% on current");
    expect(raiseText({ ...salary, expectedSalary: { ...salary.expectedSalary, currency: "SGD" } })).toBeNull();
    expect(raiseText({ ...salary, expectedSalary: { ...salary.expectedSalary, min: "9480.00" } })).toBe("About the same as current"); // not "+0%"
    expect(livesIn("Malaysia", "Malaysia")).toBe("Malaysia"); // not "Malaysia, Malaysia"
    expect(livesIn("Petaling Jaya", "Malaysia")).toBe("Petaling Jaya, Malaysia");
    expect(livesIn(null, "Singapore")).toBe("Singapore");
  });
});

describe("candidate banner", () => {
  it("is coloured by status, with the work authorization column, the facts and the figures", () => {
    settings();
    renderWithClient(<CandidateBanner canEdit={false} candidate={testCandidate({
      availability: "passive", currentCompany: "Maju Foods", location: "Petaling Jaya", residenceCountry: "MY",
      workAuthorization: { status: "local" }, skills: ["SAP FICO", "IFRS"], compensation: salary,
    })} />);
    const banner = screen.getByRole("region", { name: "Candidate" });
    expect(banner.style.background).toMatch(/^linear-gradient\(120deg, rgb\(205, 239, 200\), /); // light green, shading to white: passive
    expect(within(banner).getByText("Passive")).toBeTruthy();
    expect(within(banner).getByText("Accountant · Maju Foods")).toBeTruthy();
    expect(within(banner).getByText("Petaling Jaya, Malaysia")).toBeTruthy();
    expect(banner.textContent).toContain("Work authorization: Local");
    expect(banner.textContent).toContain("RM 9,500 / month");
    expect(banner.textContent).toContain("RM 12,000 / month");
    expect(banner.textContent).toContain("+26% on current");
    expect(within(banner).queryByRole("group", { name: "Status" })).toBeNull(); // no buttons without candidates:update
  });

  it("lets only those given candidates.status:update change the status", () => {
    settings();
    const c = testCandidate({ availability: "passive" });
    renderWithClient(<CandidateBanner canEdit canEditStatus={false} candidate={c} />);
    expect(screen.queryByLabelText("Availability")).toBeNull();
    expect(screen.getByText("Passive")).toBeTruthy();
    cleanup();
    settings();
    renderWithClient(<CandidateBanner canEdit canEditStatus candidate={c} />);
    expect(screen.getByLabelText("Availability")).toBeTruthy();
  });

  it("says since when the status is set, and for how many days", () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
    const since = new Date(Date.now() - 12 * 86_400_000).toISOString();
    renderWithClient(<CandidateBanner candidate={testCandidate({ availability: "not_looking", availabilitySince: since })} canEdit={false} />);
    expect(screen.getByText(/^since .* · 12 days$/)).toBeTruthy();
    expect(sinceText("2026-11-03T02:00:00Z", new Date("2026-11-03T09:00:00Z"))).toBe("since 3 Nov 2026 · today");
    expect(sinceText("2026-11-02T02:00:00Z", new Date("2026-11-03T09:00:00Z"))).toBe("since 2 Nov 2026 · 1 day");
    expect(sinceText(null)).toBeNull();
    // Calendar days, as the date says: set late yesterday is "1 day", not "today".
    expect(sinceText(new Date(2026, 10, 7, 23, 0).toISOString(), new Date(2026, 10, 8, 9, 0))).toBe("since 7 Nov 2026 · 1 day");
  });

  it("puts the last contact under the status and its since line", () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
    const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
    renderWithClient(
      <CandidateBanner candidate={testCandidate({ availability: "not_looking", availabilitySince: since })} canEdit={false}
        lastContact={<p className="now-contact">Last contact: call 2 days ago</p>} />,
    );
    const column = screen.getByText("Last contact: call 2 days ago").closest(".banner-state");
    expect(column).toBeTruthy();
    const lines = within(column as HTMLElement);
    const sinceLine = lines.getByText(/^since /);
    const contact = lines.getByText("Last contact: call 2 days ago");
    // Under it: the since line comes first in the column.
    expect(sinceLine.compareDocumentPosition(contact) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps the status beside the name with a long last contact, and leaves no empty column", () => {
    const style = document.createElement("style");
    style.textContent = ["theme.css", "styles.css", "candidate-workspace.css"]
      .map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
    document.head.append(style);
    try {
      settings();
      renderWithClient(<CandidateBanner candidate={testCandidate({ availability: "not_looking" })} canEdit={false}
        lastContact={<p className="now-contact">Last contact: Internal interview from JobAdder 3 months ago, by Nurul Aisyah binti Abdullah</p>} />);
      const column = document.querySelector<HTMLElement>(".banner-state");
      if (!column) throw new Error("not rendered");
      // It takes what is left beside the name, so the long line wraps in it instead of sizing it (and pushing it under the name).
      expect(getComputedStyle(column).flexGrow).toBe("1");
      expect(getComputedStyle(column).flexBasis, "not sized by its widest line").not.toBe("auto");
      cleanup();
      settings();
      renderWithClient(<CandidateBanner candidate={testCandidate({ availability: null })} canEdit={false} />);
      const empty = document.querySelector<HTMLElement>(".banner-state");
      if (!empty) throw new Error("not rendered");
      expect(getComputedStyle(empty).display, "no status, no contact: no empty column taking a line").toBe("none");
    } finally {
      style.remove();
    }
  });

  it("shows a dash, not \"NA\", where it does not know where they live", () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
    renderWithClient(<CandidateBanner candidate={testCandidate({ residenceCountry: null, location: null })} canEdit={false} />);
    const lives = screen.getByText("Lives in").nextElementSibling;
    expect(lives?.textContent).toBe("—");
  });

  it("says when the salary is restricted for the role", () => {
    settings();
    renderWithClient(<CandidateBanner canEdit={false} candidate={testCandidate({ restrictedFields: ["compensation"] })} />);
    expect(screen.getAllByText("Restricted")).toHaveLength(2);
  });

  it("saves availability with the version shown and allows clearing it", async () => {
    settings();
    const c = testCandidate({ availability: "looking", version: 3 });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...c, availability: "placed", version: 4 }));
    renderWithClient(<CandidateBanner canEdit candidate={c} />);
    const status = screen.getByRole("combobox", { name: "Availability" });
    expect((status as HTMLSelectElement).value).toBe("looking");
    fireEvent.change(status, { target: { value: "placed" } });
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toEqual({ version: 3, availability: "placed" });
    await waitFor(() => { expect((status as HTMLSelectElement).disabled).toBe(false); });
    fireEvent.change(status, { target: { value: "" } });
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 1), "builds on its own save (version 4), even before the page shows it").toEqual({ version: 4, availability: null });
  });

  it("asks which pass for Spousal / RP-T, and keeps the note", async () => {
    settings();
    const c = testCandidate({ workAuthorization: { status: "local", note: "IC seen" } });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(c));
    renderWithClient(<WorkAuthorizationPicker canEdit candidate={c} />);
    const wa = screen.getByRole("group", { name: "Work authorization" });
    fireEvent.click(within(wa).getByRole("button", { name: "Spousal / RP-T" }));
    expect(patch).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("group", { name: "Pass held" })).getByRole("button", { name: "Spouse visa" }));
    await waitFor(() => { expect(patch).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({ workAuthorization: { status: "expat_eligible", basis: "spouse_visa", note: "IC seen" } });

    await waitFor(() => { expect(within(wa).getByRole<HTMLButtonElement>("button", { name: "Needs pass" }).disabled).toBe(false); });
    fireEvent.click(within(wa).getByRole("button", { name: "Needs pass" }));
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(sentBody(patch, 1)).toMatchObject({ workAuthorization: { status: "requires_visa", basis: null } });
  });
  it("keeps work-rights editing out of the card and exposes every skill", () => {
    settings();
    renderWithClient(<CandidateBanner canEdit candidate={testCandidate({skills: ["Go", "React", "Python", "SQL", "Docker", "AWS", "Playwright", "Appium"]})} />);
    expect(screen.queryByRole("group", { name: "Work authorization" })).toBeNull();
    expect(screen.queryByText(/Appium/)).toBeNull();
    fireEvent.click(screen.getByRole("button", {name: "+2 skills"}));
    expect(screen.getByText(/Playwright · Appium/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", {name: "Fewer skills"}));
    expect(screen.queryByText(/Appium/)).toBeNull();
  });

});

describe("the card's boxes", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });
  it("are job title, current salary, expected salary and notice period; an empty one offers + Add", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
    const onAdd = vi.fn();
    renderWithClient(<CandidateBanner canEdit onAdd={onAdd} candidate={testCandidate({ currentTitle: "Finance Executive", currentCompany: "Maju Foods", noticePeriod: null })} />);
    const strip = (await screen.findByText("Job title")).closest(".banner-strip") as HTMLElement;
    expect([...strip.querySelectorAll(".label")].map((l) => l.textContent)).toEqual(["Job title", "Current salary", "Expected salary", "Notice period"]);
    expect(strip.textContent).toContain("Finance Executive · Maju Foods");
    const notice = screen.getByText("Notice period").closest(".fact") as HTMLElement;
    expect(notice.className).toContain("empty");
    fireEvent.click(within(notice).getByRole("button", { name: "+ Add" }));
    expect(onAdd).toHaveBeenCalled();
  });

  it("a salary box opens the salary form, not the profile's, and only for those who may set salaries", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(testFieldSettings()));
    const onAdd = vi.fn(), onSalary = vi.fn();
    renderWithClient(<CandidateBanner canEdit onAdd={onAdd} canEditSalary onSalary={onSalary} candidate={testCandidate({ compensation: null })} />);
    const expected = (await screen.findByText("Expected salary")).closest(".fact") as HTMLElement;
    fireEvent.click(within(expected).getByRole("button", { name: "+ Add" }));
    expect(onSalary).toHaveBeenCalled();
    expect(onAdd).not.toHaveBeenCalled();
    cleanup();

    renderWithClient(<CandidateBanner canEdit onAdd={onAdd} candidate={testCandidate({ compensation: null })} />);
    const current = (await screen.findByText("Current salary")).closest(".fact") as HTMLElement;
    expect(within(current).queryByRole("button"), "may edit the profile but not salaries: nothing to click").toBeNull();
  });
});

describe("a salary in another currency", () => {
  it("shows about how much in ringgit under it, with Bank Negara's rate on hover; nothing under ringgit", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/exchange-rates"
      ? ok({ source: "Bank Negara Malaysia", items: [{ currency: "INR", unit: 100, rate: "5.03", date: "2026-12-09", fetchedAt: "2026-12-09T04:20:00Z" }] })
      : ok(testFieldSettings()))) as never);
    const compensation = { ...salary, currentSalary: { amount: "316667.00", currency: "INR", period: "month" as const } };
    renderWithClient(<CandidateBanner candidate={testCandidate({ compensation })} canEdit={false} />);
    const rm = await screen.findByText("≈ RM 15,928");
    expect(rm.getAttribute("title")).toBe("BNM rate 9 Dec 2026: 100 INR = RM 5.03");
    expect(get).toHaveBeenCalledWith("/v1/exchange-rates");
    expect(screen.getAllByText(/≈ RM/)).toHaveLength(1); // the expected salary is in ringgit
  });
});

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testCandidate, testFieldSettings } from "../test-utils";
import { CvReview } from "./CvReview";
import { applyBody, noticeFrom, suggestions } from "./cvSuggestions";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const s = (value: string, quote = value) => ({ value, quote });

const profile: Schemas["ParsedProfile"] = {
  parser: "rules@1",
  fullName: s("Siti Aisyah Binti Ahmad", "SITI AISYAH BINTI AHMAD"),
  email: s("siti@example.com"),
  phone: s("+60 12-345 6789"),
  linkedinUrl: null,
  location: s("Petaling Jaya, Selangor"),
  nationality: s("MY", "Nationality: Malaysian"),
  residenceCountry: null, industry: null,
  noticePeriod: s("1 month", "Notice period: 1 month"),
  skills: [s("SAP FICO"), s("Excel", "Excel (Advanced)")],
  experience: [
    { title: s("Accountant"), company: s("Old Co"), dates: s("2016 - 2019"), startDate: "2016", endDate: "2019", current: false },
    { title: s("Senior Accountant"), company: s("Nestlé Malaysia Berhad"), dates: s("Jan 2020 – Present"), startDate: "2020-01", endDate: null, current: true },
  ],
  education: [{ qualification: s("Bachelor of Accounting"), institution: s("Universiti Malaya"), dates: s("2015"), endYear: 2015 }],
  dropped: 1,
};

/** The CV's document, and the company's lists with these IT skills. */
function serve(...skills: string[]) {
  const settings = testFieldSettings() as Schemas["FieldSettings"];
  const lists = settings.lists.map((l) => (l.name !== "it_skill" ? l
    : { ...l, options: skills.map((w) => ({ key: w, label: w, hint: null, color: null, hidden: false, builtIn: false })) }));
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
    ? ok({ ...settings, lists }) : ok({ id: "doc_1", parsedProfile: profile }))) as never);
}

describe("suggestions from a CV", () => {
  it("offers what differs, ticking only fields the profile does not have", () => {
    const candidate = testCandidate({ email: "siti@example.com", currentTitle: "Accountant", noticePeriod: null, location: null });
    const rows = suggestions(profile, candidate);
    expect(rows.map((r) => [r.key, r.value, r.checked])).toEqual([
      ["name", "Siti Aisyah Binti Ahmad", false], // the profile has a name: never replaced by default
      ["phone", "+60 12-345 6789", true],
      ["location", "Petaling Jaya, Selangor", true],
      ["noticePeriod", "1 month", true],
      ["currentTitle", "Senior Accountant", false], // the current job, not the first listed
      ["currentCompany", "Nestlé Malaysia Berhad", true],
    ]);
    // email and nationality (MY) already match the profile, so they are not offered.
    expect(noticeFrom("2 week")).toEqual({ value: 2, unit: "week" });
    expect(noticeFrom("soon")).toBeNull();
  });

  it("offers the first job listed when none is marked current or dated (common in CVs)", () => {
    const undated = { ...profile, experience: [
      { title: s("Finance Manager"), company: s("Example Trading"), dates: null, startDate: null, endDate: null, current: false },
      { title: s("Accountant"), company: s("Old Co"), dates: null, startDate: null, endDate: null, current: false },
    ] };
    const rows = suggestions(undated, testCandidate({ currentTitle: null, currentCompany: null }));
    expect(rows.find((r) => r.key === "currentTitle")?.value).toBe("Finance Manager");
    expect(rows.find((r) => r.key === "currentCompany")?.value).toBe("Example Trading");
  });

  it("offers the CV's LinkedIn link, including one hidden behind a link in the file", () => {
    const withLink = { ...profile, linkedinUrl: s("https://www.linkedin.com/in/siti-aisyah", "linkedin.com/in/siti-aisyah") };
    const candidate = testCandidate({ linkedinUrl: null });
    const row = suggestions(withLink, candidate).find((r) => r.key === "linkedinUrl");
    expect(row).toMatchObject({ label: "LinkedIn profile", value: "https://www.linkedin.com/in/siti-aisyah", checked: true });
    expect(applyBody(withLink, candidate, new Set(["linkedinUrl"]), []).linkedinUrl).toBe("https://www.linkedin.com/in/siti-aisyah");
    expect(applyBody(withLink, candidate, new Set(), []).linkedinUrl).toBeNull();
    // Already on the profile: not offered again.
    expect(suggestions(withLink, testCandidate({ linkedinUrl: "https://www.linkedin.com/in/siti-aisyah" })).some((r) => r.key === "linkedinUrl")).toBe(false);
  });
});

describe("reviewing a CV", () => {
  it("saves the ticked details and new skills with the version it was opened with", async () => {
    serve("SAP FICO", "Excel");
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(testCandidate({ version: 5 })));
    const onDone = vi.fn();
    const candidate = testCandidate({ phone: null, location: null, skills: ["Excel"], version: 3 });
    renderWithClient(<CvReview documentId="doc_1" candidate={candidate} onDone={onDone} />);

    expect((await screen.findAllByText(/CV says: “SITI AISYAH BINTI AHMAD”/)).length).toBe(1);
    expect(screen.getByText("Senior Accountant — Nestlé Malaysia Berhad")).toBeTruthy();
    expect(screen.getByText(/1 value\(s\) were left out/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Use Name"));
    fireEvent.click(screen.getByLabelText("Use Location"));
    fireEvent.click(screen.getByRole("button", { name: "Use ticked details" }));

    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(patch)).toMatchObject({
      version: 3,
      firstName: "Siti",
      lastName: "Aisyah Binti Ahmad",
      phone: "+60 12-345 6789",
      location: null, // unticked
      noticePeriod: { value: 1, unit: "month" },
      currentTitle: "Accountant", // already filled, so not ticked by default
      currentCompany: "Nestlé Malaysia Berhad",
      skills: ["Excel", "SAP FICO"], // Excel was already there
    });
    // The profile had no history, so the CV's is saved too, on top of the version the first save returned.
    expect(sentBody(put)).toEqual({
      version: 4,
      experience: [
        { title: "Accountant", company: "Old Co", startDate: "2016", endDate: "2019", current: false, description: null },
        { title: "Senior Accountant", company: "Nestlé Malaysia Berhad", startDate: "2020-01", endDate: null, current: true, description: null },
      ],
      education: [{ qualification: "Bachelor of Accounting", institution: "Universiti Malaya", endYear: 2015 }],
    });
  });

  it("never replaces existing work history unless asked", async () => {
    serve("SAP FICO", "Excel");
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const history = [{ title: "Clerk", company: "Kept Co", startDate: null, endDate: null, current: true, description: null }];
    const onDone = vi.fn();
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ experience: history })} onDone={onDone} />);
    const replace = await screen.findByLabelText<HTMLInputElement>(/Replace the profile's work history/);
    expect(replace.checked).toBe(false);
    fireEvent.click(replace);
    for (const box of screen.getAllByRole<HTMLInputElement>("checkbox")) if (box !== replace && box.checked) fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Use ticked details" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({ version: 3 }); // only the history was saved, at the opened version
  });

  it("ticks a detail by a click anywhere on its card, and all or none at once", async () => {
    serve("SAP FICO", "Excel");
    const history = [{ title: "Clerk", company: "Kept Co", startDate: null, endDate: null, current: true, description: null }];
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ phone: null, skills: [], experience: history })} onDone={vi.fn()} />);
    const name = await screen.findByLabelText<HTMLInputElement>("Use Name");
    const count = () => screen.getByRole("status").textContent;
    const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox");
    expect(name.checked).toBe(false);
    fireEvent.click(screen.getByText("Siti Aisyah Binti Ahmad")); // the value, not the tick box
    expect(name.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(boxes().every((b) => b.checked), "every detail, skill and the history").toBe(true);
    expect(count()).toBe(`${String(boxes().length)} of ${String(boxes().length)} ticked`);
    fireEvent.click(screen.getByRole("button", { name: "Unselect all" }));
    expect(boxes().some((b) => b.checked)).toBe(false);
    expect(count()).toBe(`0 of ${String(boxes().length)} ticked`);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Use ticked details" }).disabled).toBe(true);
  });

  it("saves the ticked details on top of what the CV says, used here (review of 1.183.0)", async () => {
    serve("SAP FICO", "Excel");
    const said = { field: "currentTitle" as const, value: "Senior Accountant", documentId: "doc_1", suggestedAt: "2026-12-01T00:00:00Z" };
    const candidate = testCandidate({ currentTitle: "Head of Finance", phone: null, skills: [], version: 3, cvSuggestions: [said],
      experience: [{ title: "Clerk", company: "Kept Co", startDate: null, endDate: null, current: true, description: null }] });
    const used = { ...candidate, currentTitle: "Senior Accountant", cvSuggestions: [], version: 4 };
    vi.spyOn(api, "POST").mockResolvedValue(ok(used));
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...used, version: 5 }));
    const onDone = vi.fn();
    renderWithClient(<CvReview documentId="doc_1" candidate={candidate} onDone={onDone} />);
    expect(await screen.findByText("Now: Head of Finance")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use the CV's" }));
    expect(await screen.findByText("Now: Senior Accountant"), "the title's row says what the profile has now").toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use ticked details" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    // Not the version it was opened with (refused as changed meanwhile), nor the title as it was.
    expect(sentBody(patch)).toMatchObject({ version: 4, currentTitle: "Senior Accountant", phone: "+60 12-345 6789" });
  });

  it("offers only the CV's skills in the company's IT skills list, in its words", async () => {
    serve("sap fico", "Python");
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
    const onDone = vi.fn();
    renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ skills: [], experience: [{ title: "Clerk", company: "Kept Co",
      startDate: null, endDate: null, current: true, description: null }], version: 3 })} onDone={onDone} />);
    expect(await screen.findByLabelText("sap fico")).toBeTruthy();
    expect(screen.queryByLabelText("Excel"), "not in the list: the server would refuse it").toBeNull();
    expect(screen.getByText(/so not offered: Excel/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use ticked details" }));
    await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
    expect((sentBody(patch) as { skills: string[] }).skills).toEqual(["sap fico"]);
  });

  describe("for a role that may not read the company's lists (no settings:read)", () => {
    const history = [{ title: "Clerk", company: "Kept Co", startDate: null, endDate: null, current: true, description: null }];
    const open = (skills: Schemas["SourcedText"][], onDone = vi.fn()) => {
      vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
        ? failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403)
        : ok({ id: "doc_1", parsedProfile: { ...profile, skills } }))) as never);
      renderWithClient(<CvReview documentId="doc_1" candidate={testCandidate({ phone: null, skills: [], experience: history, version: 3 })} onDone={onDone} />);
      return onDone;
    };
    const use = () => { fireEvent.click(screen.getByRole("button", { name: "Use ticked details" })); };

    it("opens, never Loading… for ever, offering every skill the CV says, and saves them", async () => {
      const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(testCandidate({ version: 4 })));
      const onDone = open([s("Java"), s("Python"), s("Led the payroll system change in four countries, from vendor choice to go-live")]);
      expect(await screen.findByLabelText("Use Phone")).toBeTruthy();
      expect(screen.queryByText("Loading…")).toBeNull();
      expect(screen.getByLabelText<HTMLInputElement>("Java").checked).toBe(true);
      expect(screen.getByLabelText<HTMLInputElement>("Python").checked).toBe(true);
      expect(screen.queryByLabelText(/Led the payroll/), "longer than a skill may be: never in a list").toBeNull();
      expect(screen.queryByText(/not in your IT skills list/), "it was not read: nothing is known to be missing from it").toBeNull();
      expect(screen.getByText(/list could not be read here, so these are all the CV says/)).toBeTruthy();
      use();
      await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
      expect((sentBody(patch) as { skills: string[] }).skills).toEqual(["Java", "Python"]);
    });

    it("takes out those the server says are not in the list, saying which, and saves the rest on the next press", async () => {
      const patch = vi.spyOn(api, "PATCH")
        .mockResolvedValueOnce(failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [
          { field: "skills", message: '"SAP FICO", "Excel" are not in your company\'s IT skills list (Settings)', values: ["SAP FICO", "Excel"] }] }, 400))
        .mockResolvedValueOnce(ok(testCandidate({ version: 4 })));
      const onDone = open([s("Java"), s("SAP  FICO"), s("Excel")]);
      expect(await screen.findByLabelText("Java")).toBeTruthy();
      use();
      expect((await screen.findByRole("alert")).textContent).toBe(
        "Not in your company's IT skills list, so taken out: SAP FICO, Excel. Nothing is saved yet: press Use ticked details again to save the rest.");
      expect(onDone).not.toHaveBeenCalled();
      expect(screen.queryByLabelText("Excel")).toBeNull();
      expect(screen.getByText("2 skills not in your IT skills list")).toBeTruthy();
      expect(screen.queryByText(/could not be read here/), "Java is in it: the server said which are not").toBeNull();
      expect(screen.getByLabelText<HTMLInputElement>("Use Phone").checked, "the rest stays ticked").toBe(true);
      use();
      await waitFor(() => { expect(onDone).toHaveBeenCalled(); });
      expect(sentBody(patch, 1)).toMatchObject({ skills: ["Java"], phone: "+60 12-345 6789", version: 3 });
    });
  });
});

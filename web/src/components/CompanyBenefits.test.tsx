import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CompanyBenefits } from "./CompanyBenefits";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const empty = { grades: [], benefits: [], preOffer: [], version: 0, updatedAt: null };
const saved = {
  grades: [], version: 2, updatedAt: "2026-11-09T03:00:00Z",
  benefits: [
    { key: "annual_leave", label: "Annual leave", value: "18 days", remarks: "21 after 3 years" },
    { key: "dental_optical", label: "Dental & optical", value: null, remarks: null },
    { key: "car", label: "Car allowance", value: "RM 800", remarks: null }, // since taken out of the template
  ],
  preOffer: [{ key: "reference_check", label: "Reference check", applies: true, remarks: "2 referees" }],
};
const answer = (benefits: unknown) => vi.spyOn(api, "GET").mockImplementation((path: string) =>
  Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(benefits)));

describe("a client's benefits", () => {
  it("is filled in from the template, item by item, with what to write under each", async () => {
    answer(empty);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read", "companies:update"]} />);
    expect(await screen.findByText("Nothing recorded yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fill in" }));

    const benefits = screen.getByRole("group", { name: "Benefits" });
    expect(benefits.textContent).toContain("If it grows with service or grade, give the detail");
    fireEvent.change(within(benefits).getByLabelText("Annual leave: value"), { target: { value: "18 days" } });
    fireEvent.change(within(benefits).getByLabelText("Fixed bonus: remarks"), { target: { value: "13th month, paid in December" } });
    const steps = screen.getByRole("group", { name: "Pre-offer process" });
    fireEvent.click(within(within(steps).getByRole("radiogroup", { name: "Reference check: applies" })).getByRole("radio", { name: "Yes" }));
    fireEvent.click(within(within(steps).getByRole("radiogroup", { name: "Health screening: applies" })).getByRole("radio", { name: "No" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({
      version: 0,
      grades: [],
      benefits: [
        { key: "annual_leave", label: "Annual leave", value: "18 days", remarks: null, byGrade: [] },
        { key: "dental_optical", label: "Dental & optical", value: null, remarks: null, byGrade: [] },
        { key: "fixed_bonus", label: "Fixed bonus", value: null, remarks: "13th month, paid in December", byGrade: [] },
      ],
      preOffer: [
        { key: "reference_check", label: "Reference check", applies: true, remarks: null },
        { key: "health_screening", label: "Health screening", applies: false, remarks: null },
      ],
    });
  });

  it("shows a long value whole: it wraps in the form, and a grade's long value has lines of its own (1.254.1)", async () => {
    const long = "Outpatient: RM 1,200 (single) / RM 2,000 (married, incl. spouse & children); Specialist: within the outpatient limit";
    answer({
      ...saved, grades: ["Executive", "Manager"],
      benefits: [
        { key: "medical", label: "Medical and insurance", value: null, remarks: null, byGrade: [{ grade: "Executive", value: long }, { grade: "Manager", value: "As charged" }] },
        { key: "annual_leave", label: "Annual leave", value: "14 days\n+1 day every 2 years, max 18 days", remarks: null },
      ],
    });
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read", "companies:update"]} />);
    const executiveLines = (await screen.findByText("Executive", { selector: "i" })).closest("li") as HTMLElement;
    expect(within(executiveLines).getAllByRole("listitem").map((l) => l.textContent.replace(/\s/g, " ")), "a line for each fact, none cut").toEqual(long.split("; "));
    expect(screen.getByText("As charged").closest("li")?.closest(".grade-lines")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const benefits = screen.getByRole("group", { name: "Benefits" });
    const executive = within(benefits).getByLabelText("Medical and insurance: Executive");
    expect(executive.tagName, "a box that wraps, not one line").toBe("TEXTAREA");
    expect((executive as HTMLTextAreaElement).value).toBe(long);
    const leave = within(benefits).getByLabelText("Annual leave: value");
    expect(leave.tagName).toBe("TEXTAREA");
    fireEvent.change(leave, { target: { value: "14 days\n+1 day every 2 years, max 20 days" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const sent = sentBody(put) as { benefits: { key: string; value: string | null }[] };
    expect(sent.benefits.find((b) => b.key === "annual_leave")?.value, "its lines kept").toBe("14 days\n+1 day every 2 years, max 20 days");
  });

  it("reads at a glance: what is recorded, what is not yet, and each step's answer", async () => {
    answer(saved);
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read"]} />);
    expect(await screen.findByText("18 days")).toBeTruthy();
    expect(screen.getByText("Annual leave").closest("div")?.textContent).toBe("Annual leave18 days21 after 3 years");
    expect(screen.getByText(/Car allowance/).textContent).toContain("(not in the template)");
    expect(screen.getByText(/Not recorded yet:/).textContent).toBe("Not recorded yet: Dental & optical · Fixed bonus");
    expect(screen.getByText(/2 of 4 benefits recorded/)).toBeTruthy();
    const steps = screen.getByRole("heading", { name: "Pre-offer process" }).nextElementSibling;
    expect(steps?.textContent).toContain("Reference check Yes2 referees");
    expect(steps?.textContent).toContain("Health screening Not known");
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.getByRole("button", { name: "Download as Word" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download as PDF" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Edit template" })).toBeNull(); // only for those who change Settings
  });

  it("offers Edit template as a button to those who may change the template", async () => {
    answer(saved);
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read", "settings:manage"]} />);
    const edit = await screen.findByRole("link", { name: "Edit template" });
    expect(edit.getAttribute("href")).toBe("#/settings/lists#benefits-template");
    expect(edit.className).toBe("doc-btn");
  });
});

describe("benefits by grade", () => {
  it("adds the client's grades, gives a value per grade where it differs, and shows each grade's values", async () => {
    answer(empty);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read", "companies:update"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Fill in" }));
    const newGrade = screen.getByLabelText("New grade");
    for (const g of ["Executive", "Manager", "executive"]) { // the same grade twice is kept once
      fireEvent.change(newGrade, { target: { value: g } });
      fireEvent.keyDown(newGrade, { key: "Enter" });
    }
    expect(within(screen.getByRole("group", { name: "The client's grades" })).getAllByRole("button", { name: /^Remove/ })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Differs by grade" })[0] as HTMLElement); // Annual leave
    fireEvent.change(screen.getByLabelText("Annual leave: Executive"), { target: { value: "14 days" } });
    fireEvent.change(screen.getByLabelText("Annual leave: Manager"), { target: { value: "18 days" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const body = sentBody(put) as { grades: string[]; benefits: { key: string; value: string | null; byGrade: unknown[] }[] };
    expect(body.grades).toEqual(["Executive", "Manager"]);
    expect(body.benefits[0]).toMatchObject({ key: "annual_leave", value: null, byGrade: [{ grade: "Executive", value: "14 days" }, { grade: "Manager", value: "18 days" }] });
  });

  it("reads per grade: chips on the benefit, and a grade chosen at the top shows only its values", async () => {
    answer({ ...saved, grades: ["Executive", "Manager"], benefits: [
      { key: "annual_leave", label: "Annual leave", value: null, remarks: null, byGrade: [{ grade: "Executive", value: "14 days" }, { grade: "Manager", value: "18 days" }] },
      { key: "medical_leave", label: "Medical leave", value: "14 days", remarks: null, byGrade: [] },
    ] });
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read"]} />);
    const leave = (await screen.findByText("Annual leave")).closest("div") as HTMLElement;
    expect(leave.textContent).toContain("Executive14 days");
    expect(leave.textContent).toContain("Manager18 days");
    expect(screen.getByText("Medical leave").closest("div")?.textContent).toBe("Medical leave (not in the template) All grades14 days");
    fireEvent.click(within(screen.getByRole("group", { name: "Grades" })).getByRole("button", { name: "Manager" }));
    expect(leave.textContent).not.toContain("Executive");
    expect(leave.textContent).toContain("Manager18 days");
  });

  it("fills in a grade's own values: choose the grade, and the others keep the value for all grades", async () => {
    answer(empty);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Maju Foods" permissions={["companies:read", "companies:update"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Fill in" }));
    fireEvent.change(screen.getByLabelText("Annual leave: value"), { target: { value: "18 days" } });
    fireEvent.change(screen.getByLabelText("Fixed bonus: value"), { target: { value: "13th month" } });
    const newGrade = screen.getByLabelText("New grade");
    for (const g of ["Executive", "Manager"]) {
      fireEvent.change(newGrade, { target: { value: g } });
      fireEvent.keyDown(newGrade, { key: "Enter" });
    }
    const valuesFor = screen.getByRole("radiogroup", { name: "Values for" });
    fireEvent.click(within(valuesFor).getByRole("radio", { name: "Manager" }));
    const managerLeave = screen.getByLabelText<HTMLInputElement>("Annual leave: Manager");
    expect(managerLeave.value).toBe("18 days"); // the value for all grades, until changed
    fireEvent.change(managerLeave, { target: { value: "25 days" } });
    fireEvent.click(within(valuesFor).getByRole("radio", { name: "Executive" }));
    expect(screen.getByLabelText<HTMLInputElement>("Annual leave: Executive").value).toBe("18 days");
    // A grade typed but not yet added goes in with Save.
    fireEvent.change(newGrade, { target: { value: "Director" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const body = sentBody(put) as { grades: string[]; benefits: { key: string; value: string | null; byGrade: unknown[] }[] };
    expect(body.grades).toEqual(["Executive", "Manager", "Director"]);
    expect(body.benefits.find((b) => b.key === "annual_leave")).toMatchObject({
      value: null, byGrade: [{ grade: "Executive", value: "18 days" }, { grade: "Manager", value: "25 days" }],
    });
    expect(body.benefits.find((b) => b.key === "fixed_bonus")).toMatchObject({ value: "13th month", byGrade: [] });
  });
  it("opens for a role that may not read the agency's template (no settings:read): what is saved, under its saved names, and HyPlug's own items", async () => {
    const renamed = { ...saved, benefits: saved.benefits.map((b) => (b.key === "annual_leave" ? { ...b, label: "Yearly leave" } : b)) };
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
      ? failure("FORBIDDEN", "You do not have permission to do this.", { permission: "settings:read" }, 403) : ok(renamed))) as never);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(renamed));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind Trading Sdn Bhd" permissions={["companies:read", "companies:update"]} />);
    expect(await screen.findByText("18 days")).toBeTruthy();
    expect(screen.queryByText(/do not have permission/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Medical and insurance: value"), { target: { value: "Family cover" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    const { benefits } = sentBody(put) as { benefits: { key: string; label: string; value: string | null }[] };
    expect(benefits.filter((b) => b.value).map((b) => [b.key, b.label, b.value]), "nothing renamed or lost").toEqual([
      ["annual_leave", "Yearly leave", "18 days"], ["medical", "Medical and insurance", "Family cover"], ["car", "Car allowance", "RM 800"]]);
  });
});

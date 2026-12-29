import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { type Benefit, type Row } from "./benefitRows";
import { BenefitsView } from "./BenefitsView";

afterEach(cleanup);

const row = (label: string, value: string | null, remarks: string | null = null, byGrade: Benefit["byGrade"] = []): Row<Benefit> =>
  ({ item: { key: label.toLowerCase(), label, value, remarks, byGrade }, hint: "", retired: false });
const view = (benefits: Row<Benefit>[], grades: string[] = []) => render(<BenefitsView grades={grades} benefits={benefits} steps={[]} empty={false} />);
const lines = (label: string) => within(screen.getByText(label).closest("div") as HTMLElement).getAllByRole("listitem");

describe("a client's benefits, to read at a glance", () => {
  it("are a line for each fact, its figures standing out, the remarks quieter under them", () => {
    view([row("Medical", "Outpatient: RM 1,500 a year; Hospital: RM 60,000 a year", "Spouse covered; Starts after 3 months")]);
    expect(lines("Medical").map((l) => l.textContent.replace(/\s/g, " "))).toEqual([
      "Outpatient: RM 1,500 a year", "Hospital: RM 60,000 a year", "Spouse covered", "Starts after 3 months",
    ]);
    expect(lines("Medical").map((l) => l.className)).toEqual(["named", "named", "quiet", "quiet"]);
    expect(screen.getByText("RM 60,000").tagName).toBe("B");
  });

  it("fold a very long list, and show every line of it on a press", () => {
    const leave = Array.from({ length: 16 }, (_, i) => `Leave ${String(i + 1)}: ${String(i + 1)} days`);
    view([row("Other leave", leave.join("; ")), row("Annual leave", leave.slice(0, 14).join("; "))]);
    expect(lines("Annual leave"), "fourteen are not folded").toHaveLength(14);
    expect(lines("Other leave")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Show all 16: Other leave" }));
    expect(lines("Other leave")).toHaveLength(16);
    expect(lines("Other leave").at(-1)?.textContent).toContain("16 days");
    fireEvent.click(screen.getByRole("button", { name: "Show fewer: Other leave" }));
    expect(lines("Other leave")).toHaveLength(10);
  });

  it("show grades that name the same things side by side, and what one of them does not get as a dash", () => {
    view([row("Medical", null, null, [
      { grade: "Executive", value: "Outpatient: RM 1,500 a year\nHospital: RM 60,000 a year" },
      { grade: "Manager", value: "Outpatient: RM 3,000 a year\nHospital: RM 100,000 a year; RM 300 a day\nDental: RM 500 a year" },
    ])], ["Executive", "Manager"]);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Executive", "Manager"]);
    expect(within(table).getAllByRole("row").slice(1).map((r) => [...r.children].map((c) => c.textContent))).toEqual([
      ["Outpatient", "RM 1,500 a year", "RM 3,000 a year"], ["Hospital", "RM 60,000 a year", "RM 100,000 a yearRM 300 a day"], ["Dental", "—", "RM 500 a year"],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Manager" }));
    expect(screen.queryByRole("table"), "one grade needs no table").toBeNull();
    expect(screen.queryByText("RM 60,000")).toBeNull();
    expect(screen.getByText("RM 100,000")).toBeTruthy();
  });

  it("show any other long value a grade at a time, whole, and grades with the same one together", () => {
    const long = "Up to three months of salary, paid in March after the yearly review";
    view([row("Bonus", null, null, [{ grade: "Executive", value: long }, { grade: "Manager", value: long }, { grade: "Director", value: "By contract" }])], ["Executive", "Manager", "Director"]);
    const shown = screen.getAllByRole("listitem").filter((l) => l.parentElement?.className === "grade-lines");
    expect(shown.map((l) => l.textContent)).toEqual([`Executive, Manager${long}`, "DirectorBy contract"]);
    fireEvent.click(screen.getByRole("button", { name: "Director" }));
    expect(screen.queryByText(long)).toBeNull();
    expect(screen.getByText("By contract")).toBeTruthy();
  });

  it("show short values of two lines as short values too (Bola writes a line a fact since 1.298.0)", () => {
    view([row("Annual leave", null, null, [{ grade: "Executive", value: "18 days\n21 days after 5 years" }, { grade: "Manager", value: "24 days" }])], ["Executive", "Manager"]);
    expect([...document.querySelectorAll(".grade-value")].map((v) => v.textContent)).toEqual(["Executive18 days; 21 days after 5 years", "Manager24 days"]);
  });

  it("name the steps before an offer only where there are any to show (Bola's answers, 1.299.0)", () => {
    view([row("Annual leave", "18 days")]);
    expect(screen.queryByRole("heading", { name: "Pre-offer process" })).toBeNull();
    cleanup();
    render(<BenefitsView grades={[]} benefits={[]} steps={[{ item: { key: "identity", label: "NRIC", applies: true, remarks: null }, hint: "", retired: false }]} empty={false} />);
    expect(screen.getByRole("heading", { name: "Pre-offer process" })).toBeTruthy();
  });

  it("say when a benefit is not for the grade chosen", () => {
    view([row("Car", null, null, [{ grade: "Director", value: "Company car" }])], ["Executive", "Director"]);
    fireEvent.click(screen.getByRole("button", { name: "Executive" }));
    expect(screen.getByText("Not for Executive")).toBeTruthy();
  });
});

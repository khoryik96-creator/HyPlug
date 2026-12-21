// "Review and save" (1.248.0): what Bola read of a client's benefits opens the Benefits form filled in, each change marked.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { clearFill, offerFill } from "./bola/bolaFill";
import { CompanyBenefits } from "./CompanyBenefits";

afterEach(() => { cleanup(); vi.restoreAllMocks(); clearFill("comp_1"); });

const saved = {
  grades: [], version: 3, updatedAt: "2026-11-09T03:00:00Z",
  benefits: [{ key: "annual_leave", label: "Annual leave", value: "14 days", remarks: null }, { key: "fixed_bonus", label: "Fixed bonus", value: "13th month", remarks: null }],
  preOffer: [{ key: "reference_check", label: "Reference check", applies: null, remarks: null }],
};
const reading = {
  id: "brd_1", companyId: "comp_1", status: "done" as const, source: "text" as const, fileName: null, error: null, items: 5, found: 3,
  createdAt: "2026-12-21T00:00:00Z", grades: [], notPlaced: [],
  benefits: [{ key: "annual_leave", value: "18 days" }, { key: "dental_optical", value: "Covered", remarks: "Up to RM 500 a year" }],
  preOffer: [{ key: "reference_check", applies: true }],
};

describe("Bola's reading in the Benefits form", () => {
  it("opens the form filled in, marks each change with what it said before, and saves only on Save", async () => {
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(saved)));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(saved));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind Trading Sdn Bhd" permissions={["companies:read", "companies:update"]} />);
    await screen.findByText("14 days");
    act(() => { offerFill(reading); });

    const form = await screen.findByRole("form", { name: "Benefits form" });
    expect(within(form).getByRole("status").textContent).toBe("Bola filled in 4 fields from what you gave it, marked below. Check them, then Save.");
    expect(within(form).getByLabelText<HTMLInputElement>("Annual leave: value").value).toBe("18 days");
    const leave = within(form).getByTestId("bola-filled Annual leave: value");
    expect(leave.textContent).toContain("Was: 14 days");
    expect(within(form).getByTestId("bola-filled Dental & optical: value").textContent).toContain("New");
    expect(within(form).getByTestId("bola-filled Dental & optical: remarks").textContent).toContain("New");
    expect(within(form).getByTestId("bola-filled Reference check: applies").textContent).toContain("New");
    expect(within(form).queryByTestId("bola-filled Fixed bonus: value"), "not found: kept as it was, unmarked").toBeNull();
    expect(within(form).getByLabelText<HTMLInputElement>("Fixed bonus: value").value).toBe("13th month");
    expect(put).not.toHaveBeenCalled();

    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toMatchObject({
      version: 3,
      benefits: [
        { key: "annual_leave", value: "18 days" },
        { key: "dental_optical", value: "Covered", remarks: "Up to RM 500 a year" },
        { key: "fixed_bonus", value: "13th month" },
      ],
      preOffer: [{ key: "reference_check", applies: true }, { key: "health_screening", applies: null }],
    });
  });

  it("is not opened for someone who may not edit companies", async () => {
    vi.spyOn(api, "GET").mockImplementation((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(saved)));
    renderWithClient(<CompanyBenefits companyId="comp_1" companyName="Northwind" permissions={["companies:read"]} />);
    await screen.findByText("14 days");
    act(() => { offerFill(reading); });
    expect(screen.queryByRole("form", { name: "Benefits form" })).toBeNull();
  });
});

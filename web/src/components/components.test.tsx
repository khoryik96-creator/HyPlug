import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, type Candidate, unwrap } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ErrorMessage } from "./ErrorMessage";
import { SalaryPanel } from "./SalaryPanel";

const base: Candidate = {
  id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, firstName: "Siti", lastName: "Aisyah", fullName: "Siti Aisyah",
  email: null, phone: null, altEmail: null, altPhone: null, linkedinUrl: null, availability: null, availabilitySince: null, nationality: "MY", residenceCountry: null, workAuthorization: { status: "local" }, noticePeriod: null,
  industry: null, specialization: null, currentTitle: null, currentCompany: null, location: null, source: null,
  tags: [], skills: [], certifications: [], experience: [], education: [], restrictedFields: [], ownerId: null, ownerName: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

describe("SalaryPanel", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("shows about how much in ringgit beside a salary in another currency, nothing beside ringgit", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ source: "Bank Negara Malaysia",
      items: [{ currency: "SGD", unit: 1, rate: "3.3", date: "2026-12-09", fetchedAt: "2026-12-09T04:20:00Z" }] }));
    renderWithClient(
      <SalaryPanel
        candidate={{
          ...base,
          compensation: {
            version: 1, updatedAt: "2026-11-01T00:00:00Z",
            currentSalary: { amount: "4800.00", currency: "SGD", period: "month" },
            expectedSalary: { min: "10000.00", max: "11000.00", currency: "MYR", period: "month" },
          },
        }}
      />,
    );
    const rm = await screen.findByText("≈ RM 15,840");
    expect(rm.getAttribute("title")).toBe("BNM rate 9 Dec 2026: 1 SGD = RM 3.3");
    expect(screen.getAllByText(/≈ RM/)).toHaveLength(1);
  });

  it("tells restricted roles that salary is hidden, without showing any figure", () => {
    renderWithClient(<SalaryPanel candidate={{ ...base, restrictedFields: ["compensation"] }} />);
    expect(screen.getByText(/restricted for your role/)).toBeTruthy();
  });

  it("shows current and expected salary with currency and period", () => {
    renderWithClient(
      <SalaryPanel
        candidate={{
          ...base,
          compensation: {
            version: 1, updatedAt: "2026-11-01T00:00:00Z",
            currentSalary: { amount: "8500.00", currency: "MYR", period: "month" },
            expectedSalary: { min: "10000.00", max: "11000.00", currency: "MYR", period: "month" },
          },
        }}
      />,
    );
    expect(screen.getByText("MYR 8500.00 / month")).toBeTruthy();
    expect(screen.getByText("MYR 10000.00 – 11000.00 / month")).toBeTruthy();
  });

  it("shows the breakdown written one way, what was typed on hover (1.129.0)", () => {
    renderWithClient(
      <SalaryPanel
        candidate={{
          ...base,
          compensation: {
            version: 1, updatedAt: "2026-11-01T00:00:00Z",
            currentSalary: { amount: "9400.00", currency: "MYR", period: "month", description: "9000, 400 allowance, 1 month bonus",
              breakdown: "RM 9,000 + RM 400 fixed allowance + 1 month of performance bonus per month" },
            expectedSalary: null,
          },
        }}
      />,
    );
    const shown = screen.getByText("RM 9,000 + RM 400 fixed allowance + 1 month of performance bonus per month");
    expect(shown.getAttribute("title")).toBe("As typed: 9000, 400 allowance, 1 month bonus");
  });
});

describe("errors", () => {
  const body = { error: { code: "CONFLICT_STALE_VERSION" as const, message: "Changed by someone else.", requestId: "req_abc" } };

  it("unwrap turns an error body into an ApiError with code and request ID", () => {
    const response = new Response(null, { status: 409 });
    expect(() => unwrap({ error: body, response })).toThrow(ApiError);
  });

  it("shows the request ID so support can find the logs", () => {
    render(<ErrorMessage error={new ApiError(body)} />);
    expect(screen.getByText("req_abc")).toBeTruthy();
  });
});

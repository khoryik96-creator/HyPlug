import { cleanup, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient } from "../test-utils";
import { SalaryReceipt } from "./SalaryReceipt";
import { formFromCompensation, type SalaryFormState } from "./salaryFormState";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const RATES = { source: "Bank Negara Malaysia", items: [
  { currency: "INR", unit: 1, rate: "0.0503", date: "2026-12-09", fetchedAt: "2026-12-09T04:20:00Z" },
  { currency: "SGD", unit: 1, rate: "3.3", date: "2026-12-09", fetchedAt: "2026-12-09T04:20:00Z" },
] };

function Receipt({ initial }: { initial: Partial<SalaryFormState> }) {
  const [form, setForm] = useState<SalaryFormState>({ ...formFromCompensation(null), ...initial });
  return <SalaryReceipt form={form} set={(k, v) => { setForm((f) => ({ ...f, [k]: v })); }} errors={{}} />;
}
const figures = (name: string) => screen.getByRole("region", { name });
const type = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };

it("shows about how much in ringgit beside a figure in another currency, and follows the figures as they change", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok(RATES));
  renderWithClient(<Receipt initial={{ currentAmount: "316667", currentCurrency: "INR", expectedMin: "4800", expectedCurrency: "SGD" }} />);
  const current = await screen.findByText("≈ RM 15,928");
  expect(figures("Current salary figures").contains(current)).toBe(true);
  expect(current.getAttribute("title")).toBe("BNM rate 9 Dec 2026: 1 INR = RM 0.0503");
  expect(get).toHaveBeenCalledWith("/v1/exchange-rates");
  expect(figures("Expected salary figures").textContent).toContain("≈ RM 15,840");

  type("Expected salary to", "5500");
  expect(figures("Expected salary figures").textContent).toContain("≈ RM 15,840 – 18,150");
  type("Current salary amount", "400000");
  expect(figures("Current salary figures").textContent).toContain("≈ RM 20,120");
  fireEvent.change(screen.getByLabelText("Current salary currency"), { target: { value: "SGD" } });
  expect(figures("Current salary figures").textContent).toContain("≈ RM 1,320,000");
  fireEvent.change(screen.getByLabelText("Current salary currency"), { target: { value: "MYR" } });
  expect(figures("Current salary figures").textContent, "ringgit: nothing to convert").not.toContain("≈");
  fireEvent.change(screen.getByLabelText("Expected salary currency"), { target: { value: "USD" } });
  expect(figures("Expected salary figures").textContent, "no rate: nothing guessed").not.toContain("≈");
});

it("asks for no rates while both figures are in ringgit", () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok(RATES));
  renderWithClient(<Receipt initial={{ currentAmount: "8000", currentCurrency: "MYR", expectedMin: "9000", expectedCurrency: "MYR" }} />);
  expect(get).not.toHaveBeenCalled();
  expect(screen.queryByText(/≈ RM/)).toBeNull();
});

it("shows nothing when the rates cannot be read (a role that may not see salaries)", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(failure("FORBIDDEN", "No.", undefined, 403));
  renderWithClient(<Receipt initial={{ currentAmount: "316667", currentCurrency: "INR" }} />);
  await vi.waitFor(() => { expect(get).toHaveBeenCalled(); });
  expect(screen.queryByText(/≈ RM/)).toBeNull();
  expect(screen.getByLabelText("Current salary amount")).toBeTruthy();
});

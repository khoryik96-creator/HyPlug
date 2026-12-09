import { cleanup, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient } from "../test-utils";
import { SalaryReceipt } from "./SalaryReceipt";
import { formFromCompensation, type SalaryFormState } from "./salaryFormState";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

const RATES = { source: "Bank Negara Malaysia", items: [
  { currency: "INR", unit: 100, rate: "5.03", date: "2026-12-09", fetchedAt: "2026-12-09T04:20:00Z" },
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
  expect(current.getAttribute("title")).toBe("BNM rate 9 Dec 2026: 100 INR = RM 5.03");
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

it("says which day's rate it is, and shows the day once that rate is more than a week old", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));
  const old = { ...RATES, items: RATES.items.map((r) => (r.currency === "INR" ? { ...r, date: "2026-12-02" } : r)) };
  vi.spyOn(api, "GET").mockResolvedValue(ok(old));
  renderWithClient(<Receipt initial={{ currentAmount: "316667", currentCurrency: "INR", expectedMin: "4800", expectedCurrency: "SGD" }} />);
  const current = await screen.findByText("≈ RM 15,928");
  expect(current.textContent).toBe("≈ RM 15,928 (rate of 2 Dec) at Bank Negara Malaysia's rate of 2 Dec 2026");
  const seen = current.querySelector(".rate-day");
  expect(seen?.textContent, "seen beside the figure: the rate is a week old").toBe(" (rate of 2 Dec)");
  expect(seen?.getAttribute("aria-hidden"), "read out once, by the hidden text").toBe("true");
  expect(current.querySelector(".visually-hidden")?.textContent).toBe(" at Bank Negara Malaysia's rate of 2 Dec 2026");

  const expected = figures("Expected salary figures");
  expect(expected.textContent, "today's rate: no day shown").not.toContain("rate of 9 Dec)");
  expect(expected.querySelector(".rate-day")).toBeNull();
  expect(expected.querySelector(".visually-hidden")?.textContent, "but screen readers still hear it").toBe(" at Bank Negara Malaysia's rate of 9 Dec 2026");
});

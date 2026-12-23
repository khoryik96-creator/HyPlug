// The salary part on an update call (`left`): each salary is worked out on its
// own, so typing one never changes the other (1.257.0).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { ScreeningSalary } from "./ScreeningSalary";
import { formFromCompensation, salaryProblems, type SalaryFormState } from "./salaryFormState";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const PAY: SalaryFormState = { ...formFromCompensation(null), currentAmount: "9000", currentDescription: "8.5k basic", expectedMin: "10000", expectedDescription: "10k" };
function Harness({ initial = PAY, update = true }: { initial?: SalaryFormState; update?: boolean }) {
  const [form, set] = useState(initial);
  return <><ScreeningSalary form={form} patch={(v) => { set((f) => ({ ...f, ...v })); }} set={(k, v) => { set((f) => ({ ...f, [k]: v })); }} errors={{}} {...(update ? { left: {} } : {})} />
    <output data-testid="problems">{JSON.stringify(salaryProblems(form))}</output></>;
}
const works = (r: Record<string, unknown>) => vi.spyOn(api, "POST").mockResolvedValue(ok({ base: "8500", allowances: "0", bonus: "0", monthly: "8500", annualMonths: 12, hasCurrent: true,
  reviewRequired: false, warnings: [], excluded: [], currentPeriod: "month", expectedPeriod: "month", ...r }));
const figure = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name }).value;
const type = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label, { selector: "input, textarea" }), { target: { value } }); };
const worked = (name: string, value: string) => waitFor(() => { expect(figure(name)).toBe(value); }, { timeout: 3000 });
const problems = () => screen.getByTestId("problems").textContent;

it("leaves a current salary set by hand as it was when the expected one is typed", async () => {
  works({ expectedMin: "11000" });
  renderWithClient(<Harness />);
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  expect(figure("Current salary amount")).toBe("9,000");
  expect(problems(), "settled").toBe("{}");
});

it("works both out on a screening call, as before", async () => {
  works({ expectedMin: "11000" });
  renderWithClient(<Harness update={false} />);
  type("Expected salary", "11k");
  await worked("Expected salary from", "11,000");
  expect(figure("Current salary amount")).toBe("8,500");
});

it("has an expectation that goes by the current salary follow a change of it, and one that does not stay", async () => {
  works({ monthly: "10000", expectedMin: "11000" });
  renderWithClient(<Harness initial={{ ...PAY, expectedMin: "9900", expectedDescription: "10%" }} />);
  type("Current salary breakdown", "10k");
  await worked("Current salary amount", "10,000");
  expect(figure("Expected salary from")).toBe("11,000");
  cleanup();
  renderWithClient(<Harness initial={{ ...PAY, expectedMin: "9900", expectedDescription: "11k" }} />);
  type("Current salary breakdown", "10k");
  await worked("Current salary amount", "10,000");
  expect(figure("Expected salary from"), "set by hand, not typed on the call").toBe("9,900");
});

it("empties the one emptied, the other untouched and nothing said to be filled in", async () => {
  works({ hasCurrent: false, monthly: "0", expectedMin: "10500" });
  renderWithClient(<Harness />);
  type("Current salary breakdown", "");
  await worked("Current salary amount", "");
  expect(figure("Expected salary from")).toBe("10,000");
  expect(problems()).toBe("{}");
  expect(screen.queryByText(/Filled in from the wording/)).toBeNull();
});

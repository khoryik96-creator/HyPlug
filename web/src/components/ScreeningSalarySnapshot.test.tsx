import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";

afterEach(cleanup);

const expectedText = () => screen.getByText("Expected salary").nextElementSibling?.textContent;

it("writes one expected figure when the maximum equals the minimum", () => {
  render(<ScreeningSalarySnapshot value={{ currentSalary: null, expectedSalary: { min: "10000", max: "10000.00", currency: "MYR", period: "month" } }} />);
  expect(expectedText()).toBe("RM 10,000 / month");
});

it("writes a range when the maximum is higher", () => {
  render(<ScreeningSalarySnapshot value={{ currentSalary: null, expectedSalary: { min: "10000", max: "12000", currency: "MYR", period: "month" } }} />);
  expect(expectedText()).toBe("RM 10,000 – 12,000 / month");
});

// A rate keeps its cents (review of 1.136.0), so a figure with cents shows both of them.
it("writes both cents of a rate, and none of a whole figure", () => {
  render(<ScreeningSalarySnapshot value={{
    currentSalary: { amount: "12.50", currency: "SGD", period: "hour" },
    expectedSalary: { min: "13.5", max: "15.50", currency: "SGD", period: "hour" },
  }} />);
  expect(screen.getByText("Current salary").nextElementSibling?.textContent).toBe("SGD 12.50 / hour");
  expect(expectedText()).toBe("SGD 13.50 – 15.50 / hour");
  cleanup();
  render(<ScreeningSalarySnapshot value={{ currentSalary: { amount: "9400.00", currency: "MYR", period: "month" }, expectedSalary: { min: "10000.00", max: "12000.004", currency: "MYR", period: "month" } }} />);
  expect(screen.getByText("Current salary").nextElementSibling?.textContent).toBe("RM 9,400 / month");
  expect(expectedText()).toBe("RM 10,000 – 12,000 / month");
});

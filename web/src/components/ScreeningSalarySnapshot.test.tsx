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

import { expect, it } from "vitest";

import { pasteText } from "./pasteText";

it("leaves the words alone: bullets without their dash, bold without its stars, headings as they read", () => {
  expect(pasteText("**Profile summary**\nPayroll specialist with **ten years** of experience.\n\n\n\n- Runs payroll for 400 staff\n• Files EPF and SOCSO\n* Trains juniors\n"))
    .toBe("Profile summary\nPayroll specialist with ten years of experience.\n\nRuns payroll for 400 staff\nFiles EPF and SOCSO\nTrains juniors");
});
it("keeps a dash that belongs to the words", () => {
  expect(pasteText("Jan 2020 - Mar 2022\nend-to-end payroll, 5 * 8 shifts")).toBe("Jan 2020 - Mar 2022\nend-to-end payroll, 5 * 8 shifts");
});

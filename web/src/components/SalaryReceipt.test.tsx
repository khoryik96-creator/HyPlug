// The figures of a call's salary, typed over in place (SalaryReceipt.tsx).
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { SalaryReceipt } from "./SalaryReceipt";
import { formFromCompensation, type SalaryFormState } from "./salaryFormState";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Harness() {
  const [form, set] = useState<SalaryFormState>({ ...formFromCompensation(null), currentAmount: "8500.00" });
  return <SalaryReceipt form={form} set={(k, v) => { set((f) => ({ ...f, [k]: v })); }} errors={{}} />;
}
const chosen = (box: HTMLInputElement) => box.value.slice(box.selectionStart ?? 0, box.selectionEnd ?? 0);

it("has the whole figure selected when it is reached with Tab, so typing replaces it", () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({}));
  renderWithClient(<Harness />);
  const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Current salary amount" });
  expect(box.value).toBe("8,500");
  fireEvent.focus(box);
  expect([box.value, chosen(box)]).toEqual(["8500.00", "8500.00"]);
  fireEvent.blur(box);
  box.setSelectionRange(1, 1);
  fireEvent.pointerDown(box);
  fireEvent.focus(box);
  expect(chosen(box), "pressed with the mouse: the caret stays where it was put").toBe("");
});

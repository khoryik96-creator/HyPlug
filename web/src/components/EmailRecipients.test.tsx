import { cleanup, fireEvent, screen } from "@testing-library/react";
import { type SyntheticEvent, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, testMe } from "../test-utils";
import { EmailRecipients } from "./EmailRecipients";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("reveals Cc and Bcc independently without submitting the email", () => {
  const change = vi.fn(), submit = vi.fn((event: SyntheticEvent) => { event.preventDefault(); });
  renderWithClient(<form onSubmit={submit}><EmailRecipients to="client@example.test" cc="" bcc="" errors={{}} onChange={change}/></form>);
  expect(screen.queryByRole("combobox", { name: "Cc" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Bcc" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cc" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Cc" }), { target: { value: "copy@example.test" } });
  expect(change).toHaveBeenLastCalledWith("cc", "copy@example.test");
  expect(screen.queryByRole("combobox", { name: "Bcc" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Bcc" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Bcc" }), { target: { value: "private@example.test" } });
  expect(change).toHaveBeenLastCalledWith("bcc", "private@example.test");
  expect(submit).not.toHaveBeenCalled();
});

it("always shows filled recipients and fields with validation errors", () => {
  renderWithClient(<EmailRecipients to="client@example.test" cc="copy@example.test" bcc="" errors={{ bcc: "Enter a valid email address" }} onChange={vi.fn()}/>);
  expect(screen.getByRole<HTMLInputElement>("combobox", { name: "Cc" }).value).toBe("copy@example.test");
  expect(screen.getByRole("combobox", { name: "Bcc" }).getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByText("Enter a valid email address")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Cc" })).toBeNull();
});

function Recipients() {
  const [form, setForm] = useState({ to: "", cc: "", bcc: "" });
  return <EmailRecipients {...form} errors={{}} onChange={(field, value) => { setForm((f) => ({ ...f, [field]: value })); }} />;
}

it("suggests addresses in To and Cc as they are typed, in every email window", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/me" ? testMe(["emails:send"])
      : path === "/v1/outlook/addresses" ? { items: [{ address: "aisyah@contoh.example", name: "Aisyah Rahman" }, { address: "hr@contoh.example", name: null }] }
        : { items: [] },
  ))) as never);
  renderWithClient(<Recipients />);
  const to = screen.getByLabelText<HTMLInputElement>("To");
  fireEvent.change(to, { target: { value: "aisy" } });
  fireEvent.mouseDown(await screen.findByRole("option", { name: /Aisyah Rahman/ }));
  expect(to.value).toBe("aisyah@contoh.example, ");

  fireEvent.click(screen.getByRole("button", { name: "Cc" }));
  const cc = screen.getByLabelText<HTMLInputElement>("Cc");
  fireEvent.change(cc, { target: { value: "hr@" } });
  fireEvent.keyDown(await screen.findByRole("combobox", { name: "Cc", expanded: true }), { key: "Enter" });
  expect(cc.value).toBe("hr@contoh.example, ");
});

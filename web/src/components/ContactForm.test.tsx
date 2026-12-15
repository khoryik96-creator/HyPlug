import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import { ContactDetail } from "../pages/ContactDetail";
import { failure, ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear(); // the section last open on a contact (1.204.0), as a link opened it too
});

const contact: Contact = {
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maybank",
  firstName: "Aisyah", lastName: "Rahman", fullName: "Aisyah Rahman", title: "HR Manager", email: "hr@maybank.com",
  emailCheck: { status: "risky", reasons: ["a shared mailbox (hr@), not a person"], checkedAt: "2026-11-01T00:00:00Z" },
  phone: null, mobile: "+60 12-345 6789", linkedinUrl: null, status: "active", role: "hr", notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

/** GET answers: the field settings, else `data`. */
const reads = (data: unknown) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(data))) as never);

const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe("contact form", () => {
  it("asks for the company and finds it by name", async () => {
    reads({ items: [{ id: contact.companyId, name: "Maybank" }], nextCursor: null });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(contact));
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    change("First name", "Aisyah");
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    expect(await screen.findByText("Choose the company they work at.")).toBeTruthy();
    expect(post).not.toHaveBeenCalled();

    change("Company", "may");
    fireEvent.click(await screen.findByRole("button", { name: "Maybank" }));
    change("Email", "josé@maybank.com"); // accepted: the API decides
    await screen.findByRole("option", { name: "Director" });
    change("Role", "director");
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ companyId: contact.companyId, firstName: "Aisyah", email: "josé@maybank.com", status: "active", role: "director" });
  });

  it("marks the fields the company made mandatory and shows what the server says is missing", async () => {
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields"
      ? ok(testFieldSettings([{ form: "contact", field: "mobile" }, { form: "candidate", field: "email" }]))
      : ok({ items: [], nextCursor: null }))) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("VALIDATION_FAILED", "Some fields are invalid.", { fields: [{ field: "mobile", message: "is mandatory in your company's settings" }] }, 400));
    renderWithClient(<ContactForm contact={null} company={{ id: contact.companyId, name: "Maybank" }} onDone={vi.fn()} />);
    expect(await screen.findByLabelText("Mobile *")).toBeTruthy();
    expect(screen.getByLabelText("Email"), "a candidate's mandatory email is not a contact's").toBeTruthy();
    change("First name", "Wei");
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(await screen.findByText("is mandatory in your company's settings")).toBeTruthy();
  });

  it("starts at the company it was opened from", async () => {
    reads({ items: [], nextCursor: null });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(contact));
    renderWithClient(<ContactForm contact={null} company={{ id: contact.companyId, name: "Maybank" }} onDone={vi.fn()} />);
    expect(screen.getByText("Maybank")).toBeTruthy();
    change("First name", "Wei");
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => { expect(sentBody(post)).toMatchObject({ companyId: contact.companyId, role: null }); });
  });

  it("saves a number typed without its + with it, Save pressed before the server has read it (review of 1.136.0)", async () => {
    // How the server reads each number, a moment after it is asked: a contact's phone is saved as sent.
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: { number?: string } } }) => {
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      if (path !== "/v1/candidates/phone-reading") return Promise.resolve(ok({ items: [], nextCursor: null }));
      const e164 = { "919860470944": "+919860470944", "812 3456 7890": "+6281234567890" }[init?.params?.query?.number ?? ""] ?? null;
      return new Promise((answer) => { setTimeout(() => { answer(ok({ e164 })); }, 50); });
    }) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(contact));
    renderWithClient(<ContactForm contact={null} company={{ id: contact.companyId, name: "Maybank" }} onDone={vi.fn()} />);
    change("First name", "Wei");
    change("Office phone", "812 3456 7890"); // a local number where the agency is (Indonesia, say): no "+"
    change("Mobile", "919860470944");
    fireEvent.blur(screen.getByLabelText("Mobile")); // pressing Save leaves the box…
    fireEvent.click(screen.getByRole("button", { name: "Add contact" })); // …and the click saves at once
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toMatchObject({ mobile: "+919860470944", phone: "812 3456 7890" });
    const asked = (get.mock.calls as unknown[][]).filter((call) => call[0] === "/v1/candidates/phone-reading")
      .map((call) => (call[1] as { params: { query: { number: string } } }).params.query.number);
    expect(asked.sort(), "the box's reading waited for, not asked twice").toEqual(["812 3456 7890", "919860470944"]);
  });
});

describe("contact page", () => {
  it("opens on Activity when a call was just saved, to show it", async () => {
    reads(contact);
    window.location.hash = `#/contacts/${contact.id}?tab=activity`;
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "notes:read"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    expect(screen.getByRole("tab", { name: "Activity" }).getAttribute("aria-selected")).toBe("true");
    window.location.hash = "";
  });
  it("explains the email check and lets editors check again", async () => {
    reads(contact);
    const recheck = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...contact, emailCheck: { ...contact.emailCheck, checkedAt: "2026-11-02T00:00:00Z" } }));
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update", "contacts.role:update"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    const details = within(screen.getByRole("region", { name: "Contact details" }));
    expect(details.getByText("⚠ Risky")).toBeTruthy();
    expect(details.getByText(/a shared mailbox \(hr@\), not a person/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => { expect(recheck).toHaveBeenCalled(); });
  });

  it("shows the role pills only to those who may change a contact's role", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    expect(screen.queryByRole("group", { name: "Role" })).toBeNull();
  });

  it("offers Edit roles, to Settings, to those who may change the list", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update", "contacts.role:update", "settings:manage"]} />);
    const edit = await screen.findByRole("link", { name: "Edit roles" });
    expect(edit.getAttribute("href")).toBe("#/settings/lists#contact-roles");
    expect(edit.querySelector("svg"), "with a pencil").toBeTruthy();
  });

  it("opens a business development call or an update call for those who write notes", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "notes:create"]} />);
    expect((await screen.findByRole("link", { name: "Business development call" })).getAttribute("href")).toBe(`#/contacts/${contact.id}/calls/bd`);
    expect(screen.getByRole("link", { name: "Update call" }).getAttribute("href")).toBe(`#/contacts/${contact.id}/calls/update`);
  });

  it("gives viewers no edit or check buttons", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    expect(screen.queryByRole("button", { name: "Edit contact" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Role" })).toBeNull();
    expect(screen.queryByLabelText("Still works there?")).toBeNull();
  });

  it("shows the role down the card in its colour, and saves a new role or status straight away", async () => {
    reads(contact);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...contact, version: 2, role: "hiring_manager" }));
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update", "contacts.role:update"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    const card = screen.getByRole("region", { name: "Contact" });
    await waitFor(() => { expect(card.querySelector<HTMLElement>(".banner-column")?.style.background).toBe("rgb(219, 39, 119)"); });
    expect(card.querySelector(".banner-column")?.textContent).toBe("Role: HR");
    expect(screen.getByRole("button", { name: "HR" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("link", { name: "Edit roles" }), "Settings › Dropdowns needs settings:manage").toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Hiring manager" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 1, role: "hiring_manager" }); });
    await waitFor(() => { expect(card.querySelector(".banner-column")?.textContent).toBe("Role: Hiring manager"); });

    fireEvent.change(screen.getByLabelText("Still works there?"), { target: { value: "left" } });
    await waitFor(() => { expect(sentBody(patch, 1)).toEqual({ version: 2, status: "left" }); });
  });

  it("keeps the card read-only while the edit form is open, so the form never saves a stale version", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update", "contacts.role:update"]} />);
    await screen.findByRole("group", { name: "Role" });
    fireEvent.click(screen.getByRole("button", { name: "Edit contact" }));
    expect(screen.getByRole("form", { name: "Edit contact" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Role" })).toBeNull();
    expect(screen.queryByLabelText("Still works there?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("group", { name: "Role" })).toBeTruthy();
  });

  it("shows each fact once: email and phones on the card, the rest in Details", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read"]} />);
    await screen.findByRole("heading", { name: "Aisyah Rahman" });
    expect(screen.getAllByText("+60 12-345 6789")).toHaveLength(1);
    expect(screen.getAllByText("hr@maybank.com")).toHaveLength(1);
  });

  it("copies the email, mobile or office phone when clicked on the card, like a candidate's", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    reads({ ...contact, phone: "+60 3-2070 8833" });
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read"]} />);
    const card = await screen.findByRole("region", { name: "Contact" });
    fireEvent.click(await within(card).findByRole("button", { name: "hr@maybank.com: copy email" }));
    expect(await within(card).findByText("Copied")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("hr@maybank.com");
    fireEvent.click(within(card).getByRole("button", { name: "+60 12-345 6789: copy mobile number" }));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith("+60 12-345 6789"); });
    fireEvent.click(within(card).getByRole("button", { name: "+60 3-2070 8833: copy office phone number" }));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith("+60 3-2070 8833"); });
  });

  it("clears the role when its pill is clicked again", async () => {
    reads(contact);
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...contact, version: 2, role: null }));
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read", "contacts:update", "contacts.role:update"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "HR" }));
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 1, role: null }); });
    await waitFor(() => { expect(screen.getByRole("region", { name: "Contact" }).querySelector(".banner-column")?.textContent).toBe("Role: Role not set"); });
  });
});

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Company, type Contact, type Permission } from "../api/client";
import { CompanyContacts } from "./CompanyContacts";
import { ContactForm } from "./ContactForm";
import { ok, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  }
  if (typeof HTMLDialogElement.prototype.close !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const company: Company = {
  ownerId: null, ownerName: null,
  id: "comp_01jbz6w0m0k8q9x2r3s4t5v6x1", version: 1, name: "Sinar Data Sdn Bhd", type: "client", category: null, linkedinUrl: null,
  website: null, industry: null, size: null, phone: null, address: null, city: "Cyberjaya", country: "MY", registrationNumber: null, about: null,
  createdAt: "2026-12-16T00:00:00Z", updatedAt: "2026-12-16T00:00:00Z",
};

const contact: Contact = {
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6x1", version: 1, companyId: company.id, companyName: company.name,
  firstName: "Nurul", lastName: "Hidayah", fullName: "Nurul Hidayah", title: "Talent Lead", email: null,
  emailCheck: null, phone: null, mobile: null, linkedinUrl: null, status: "active", role: null, notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-12-16T00:00:00Z", updatedAt: "2026-12-16T00:00:00Z",
};

/** The API as the contact form reads it: who is signed in, the field settings, and no company on record by the name typed. */
function api_(permissions: Permission[]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(permissions))
      : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : ok({ items: [], nextCursor: null }))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/companies" ? ok(company) : ok(contact))) as never);
}

const companyBox = () => screen.getByPlaceholderText<HTMLInputElement>("Search companies");
const change = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };

/** Types the contact's name, then a company not on record, and opens Add company from the box. */
async function offerAndOpen(typed: string) {
  change("First name", "Nurul");
  change("Job title", "Talent Lead");
  fireEvent.change(companyBox(), { target: { value: typed } });
  expect(await screen.findByText("No company matches.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: `+ Add company “${typed}”` }));
  return screen.findByRole("dialog", { name: "Add company" });
}

describe("contact form: a company not on record, added without leaving it (1.212.0)", () => {
  it("offers Add company for the name typed, chooses the company saved, and adds the contact there", async () => {
    const post = api_(["contacts:create", "companies:create"]);
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    const dialog = await offerAndOpen("sinar");
    const name = within(dialog).getByLabelText<HTMLInputElement>(/^Name/);
    expect(name.value).toBe("sinar"); // as typed in the company box
    fireEvent.change(name, { target: { value: "Sinar Data Sdn Bhd" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add company" }));

    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(post.mock.calls.map((c) => c[0])).toEqual(["/v1/companies"]); // saving the company does not add the contact
    expect(sentBody(post)).toMatchObject({ name: "Sinar Data Sdn Bhd" });
    expect(screen.getByText("Sinar Data Sdn Bhd [MY]")).toBeTruthy(); // chosen in the contact form
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Nurul");

    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => { expect(post.mock.calls.map((c) => c[0])).toContain("/v1/contacts"); });
    const added = post.mock.calls.findIndex((c) => c[0] === "/v1/contacts");
    expect(sentBody(post, added)).toMatchObject({ companyId: company.id, firstName: "Nurul", title: "Talent Lead" });
  });

  it("goes back to the contact form as it was on Cancel or Escape", async () => {
    const post = api_(["contacts:create", "companies:create"]);
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    let dialog = await offerAndOpen("Sinar Data");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(companyBox().value).toBe("Sinar Data"); // still typed, to choose or change
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Nurul");
    expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Talent Lead");

    fireEvent.click(screen.getByRole("button", { name: "+ Add company “Sinar Data”" }));
    dialog = await screen.findByRole("dialog", { name: "Add company" });
    fireEvent(dialog, new Event("cancel", { cancelable: true })); // Escape
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(screen.getByLabelText<HTMLInputElement>("First name").value).toBe("Nurul");
    expect(screen.getByRole("form", { name: "Add contact" })).toBeTruthy(); // the contact form stays open
    expect(post).not.toHaveBeenCalled();
  });

  it("offers it when editing a contact and on a company's page, where the company box shows", async () => {
    api_(["contacts:create", "contacts:update", "companies:create"]);
    renderWithClient(<ContactForm contact={contact} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(companyBox(), { target: { value: "Sinar Digital" } });
    expect(await screen.findByRole("button", { name: "+ Add company “Sinar Digital”" })).toBeTruthy();
    cleanup();

    api_(["contacts:create", "companies:create"]);
    renderWithClient(<CompanyContacts company={company} canCreate />);
    fireEvent.click(await screen.findByRole("button", { name: "Add contact" }));
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(companyBox(), { target: { value: "Sinar Digital" } });
    expect(await screen.findByRole("button", { name: "+ Add company “Sinar Digital”" })).toBeTruthy();
  });

  it("offers no company to add without the permission to add companies", async () => {
    api_(["contacts:create"]);
    renderWithClient(<ContactForm contact={null} onDone={vi.fn()} />);
    fireEvent.change(companyBox(), { target: { value: "sinar" } });
    expect(await screen.findByText("No company matches. Add it under Companies first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add company/ })).toBeNull();
  });

  it("has no company box, and so no Add company, where the company is fixed (a job's hiring contact)", async () => {
    api_(["contacts:create", "companies:create"]);
    renderWithClient(<ContactForm contact={null} company={{ id: company.id, name: company.name }} companyFixed onDone={vi.fn()} />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalledWith("/v1/me"); });
    expect(screen.queryByPlaceholderText("Search companies")).toBeNull();
    expect(screen.queryByRole("button", { name: /Add company/ })).toBeNull();
  });
});

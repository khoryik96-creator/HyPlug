import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api, type Company, type Contact, type JobOrder, type Permission } from "../api/client";
import { ok, renderWithClient, sentBody, testFieldSettings, testMe } from "../test-utils";
import { JobForm } from "./JobForm";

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
  id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w8", version: 1, name: "Rya Logistik Sdn Bhd", type: "client", category: null, linkedinUrl: null,
  website: null, industry: null, size: null, phone: null, address: null, city: "Shah Alam", country: "MY", registrationNumber: null, about: null,
  createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z",
};

const contact: Contact = {
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w9", version: 1, companyId: company.id, companyName: company.name,
  firstName: "Nadia", lastName: "Rahman", fullName: "Nadia Rahman", title: "HR Manager", email: "nadia@rya.example",
  emailCheck: null, phone: null, mobile: null, linkedinUrl: null, status: "active", role: null, notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-12-15T00:00:00Z", updatedAt: "2026-12-15T00:00:00Z",
};

const job = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w9", companyId: company.id, title: "Warehouse Supervisor" } as JobOrder;

/** The API as the job form reads it: who is signed in, the field settings, and no company or contact on record yet. */
function api_(permissions: Permission[], contacts: Contact[] = []) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/me" ? ok(testMe(permissions))
      : path === "/v1/settings/fields" ? ok(testFieldSettings())
        : path === "/v1/contacts" ? ok({ items: contacts, nextCursor: null })
          : ok({ items: [], nextCursor: null }))) as never);
  return vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/companies" ? ok(company) : path === "/v1/contacts" ? ok(contact) : ok(job))) as never);
}

const companyBox = () => screen.getByPlaceholderText("Search companies");

describe("job form: a company or hiring contact added without leaving it", () => {
  it("adds the company typed when none matches, chooses it, and keeps what was typed in the job form", async () => {
    const post = api_(["jobs:create", "companies:create"]);
    renderWithClient(<JobForm job={null} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Warehouse Supervisor" } });
    fireEvent.change(companyBox(), { target: { value: "rya" } });
    expect(await screen.findByText("No company matches.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Add company “rya”" }));

    const dialog = await screen.findByRole("dialog", { name: "Add company" });
    const name = within(dialog).getByLabelText<HTMLInputElement>("Name");
    expect(name.value).toBe("rya"); // as typed in the company box
    fireEvent.change(name, { target: { value: "Rya Logistik Sdn Bhd" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add company" }));

    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(post.mock.calls.map((c) => c[0])).toEqual(["/v1/companies"]); // saving the company does not add the job
    expect(sentBody(post)).toMatchObject({ name: "Rya Logistik Sdn Bhd" });
    expect(screen.getByText("Rya Logistik Sdn Bhd [MY]")).toBeTruthy(); // chosen in the job form
    expect(screen.getByLabelText<HTMLInputElement>("Job title").value).toBe("Warehouse Supervisor");

    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(post.mock.calls[1]?.[0]).toBe("/v1/jobs");
    expect(sentBody(post, 1)).toMatchObject({ companyId: company.id, title: "Warehouse Supervisor" });
  });

  it("offers it as the last choice when some companies match, and closes without a change on Cancel", async () => {
    const post = api_(["jobs:create", "companies:create"]);
    vi.mocked(api.GET).mockImplementation(((path: string) => Promise.resolve(
      path === "/v1/me" ? ok(testMe(["jobs:create", "companies:create"]))
        : path === "/v1/settings/fields" ? ok(testFieldSettings())
          : path === "/v1/companies" ? ok({ items: [{ ...company, id: "comp_other", name: "Ryan Foods" }], nextCursor: null })
            : ok({ items: [], nextCursor: null }))) as never);
    renderWithClient(<JobForm job={null} onDone={vi.fn()} />);
    fireEvent.change(companyBox(), { target: { value: "Rya Logistik" } });
    const add = await screen.findByRole("button", { name: "+ Add company “Rya Logistik”" });
    const choices = add.parentElement?.querySelectorAll("button") ?? [];
    expect([...choices].map((b) => b.textContent)).toEqual(["Ryan Foods [MY] · Shah Alam", "+ Add company “Rya Logistik”"]);
    fireEvent.click(add);
    const dialog = await screen.findByRole("dialog", { name: "Add company" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(companyBox()).toHaveProperty("value", "Rya Logistik"); // still typed, to choose or change
    expect(post).not.toHaveBeenCalled();
  });

  it("leaves a file dropped on the dialog to it, not to the page behind (which reads a JD dropped on Jobs)", async () => {
    api_(["jobs:create", "companies:create"]);
    const pageTook = vi.fn();
    renderWithClient(
      <div onDrop={(e) => { if (!e.defaultPrevented) pageTook(); }}>
        <JobForm job={null} onDone={vi.fn()} />
      </div>,
    );
    fireEvent.change(companyBox(), { target: { value: "rya" } });
    fireEvent.click(await screen.findByRole("button", { name: "+ Add company “rya”" }));
    fireEvent.drop(await screen.findByRole("dialog", { name: "Add company" }), { dataTransfer: { files: [new File(["x"], "JD.txt")], types: ["Files"] } });
    expect(pageTook).not.toHaveBeenCalled();
  });

  it("adds the company a lead names when none on record has that name, from the note under the box", async () => {
    const post = api_(["jobs:create", "companies:create"]);
    const lead = { leadId: "jlead_1", title: "Warehouse Supervisor", companyId: null, companyName: "Rya Logistik Sdn Bhd", location: "Shah Alam", adText: null };
    renderWithClient(<JobForm job={null} lead={lead} onDone={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "add it as a company" }));
    const dialog = await screen.findByRole("dialog", { name: "Add company" });
    expect(within(dialog).getByLabelText<HTMLInputElement>(/^Name/).value).toBe("Rya Logistik Sdn Bhd");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add company" }));
    expect(await screen.findByText("Rya Logistik Sdn Bhd [MY]")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "add it as a company" })).toBeNull();
    expect(post.mock.calls.map((c) => c[0])).toEqual(["/v1/companies"]);
  });

  it("offers no company to add without the permission to add companies", async () => {
    api_(["jobs:create"]);
    renderWithClient(<JobForm job={null} onDone={vi.fn()} />);
    fireEvent.change(companyBox(), { target: { value: "rya" } });
    expect(await screen.findByText("No company matches. Add it under Companies first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add company/ })).toBeNull();
  });

  it("adds a hiring contact at the job's company from the dropdown, and makes them the hiring contact", async () => {
    const post = api_(["jobs:create", "contacts:create"]);
    renderWithClient(<JobForm job={null} company={{ id: company.id, name: company.name }} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Job title"), { target: { value: "Warehouse Supervisor" } });
    const hiring = screen.getByLabelText<HTMLSelectElement>("Hiring contact");
    await screen.findByRole("option", { name: "+ Add contact…" });
    fireEvent.change(hiring, { target: { value: "+add" } });
    expect(hiring.value).toBe(""); // the choice opens the form; it is never the hiring contact

    const dialog = await screen.findByRole("dialog", { name: `Add a contact at ${company.name}` });
    expect(within(dialog).queryByPlaceholderText("Search companies")).toBeNull(); // the job's company: not to be changed here
    fireEvent.change(within(dialog).getByLabelText("First name"), { target: { value: "Nadia" } });
    fireEvent.change(within(dialog).getByLabelText("Last name"), { target: { value: "Rahman" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add contact" }));

    await waitFor(() => { expect(screen.queryByRole("dialog")).toBeNull(); });
    expect(post.mock.calls.map((c) => c[0])).toEqual(["/v1/contacts"]);
    expect(sentBody(post)).toMatchObject({ companyId: company.id, firstName: "Nadia", lastName: "Rahman" });
    expect(hiring.value).toBe(contact.id);
    expect(screen.getByRole("option", { name: "Nadia Rahman, HR Manager" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(sentBody(post, 1)).toMatchObject({ companyId: company.id, contactId: contact.id, title: "Warehouse Supervisor" });
  });

  it("offers no contact to add before a company is chosen, or without the permission to add contacts", async () => {
    api_(["jobs:create", "contacts:create"]);
    renderWithClient(<JobForm job={null} onDone={vi.fn()} />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalledWith("/v1/me"); });
    expect(screen.queryByRole("option", { name: "+ Add contact…" })).toBeNull();
    cleanup();
    api_(["jobs:create"]);
    renderWithClient(<JobForm job={null} company={{ id: company.id, name: company.name }} onDone={vi.fn()} />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalledWith("/v1/contacts", expect.anything()); });
    expect(screen.queryByRole("option", { name: "+ Add contact…" })).toBeNull();
  });
});

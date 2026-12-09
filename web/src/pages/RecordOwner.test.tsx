// A contact's and a company's owner, on their pages: shown to everyone,
// changed by whoever may edit the record.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Company, type Contact, type Permission } from "../api/client";
import { ok, RECRUITER, renderWithClient, testFieldSettings } from "../test-utils";
import { CompanyDetail } from "./CompanyDetail";
import { ContactDetail } from "./ContactDetail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const AINA = "usr_01jbz6w0m0k8q9x2r3s4t5v6a1";
const WEI = "usr_01jbz6w0m0k8q9x2r3s4t5v6b1";
const USERS = { items: [{ id: AINA, name: "Aina Rahman", role: "recruiter", canInterview: true }, { id: WEI, name: "Wei Ling", role: "sourcer", canInterview: false }] };

const contact: Contact = {
  ownerId: AINA, ownerName: "Aina Rahman",
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 3, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maju Foods",
  firstName: "Mei", lastName: "Tan", fullName: "Mei Tan", title: "HR Manager", email: null, emailCheck: null,
  phone: null, mobile: null, linkedinUrl: null, status: "active", role: "hr", notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};
const company: Company = {
  ownerId: null, ownerName: null,
  id: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 2, name: "Maju Foods", type: "client", category: null, linkedinUrl: null,
  website: null, industry: null, size: null, phone: null, address: null, city: "Penang", country: "MY", registrationNumber: null, about: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

function serve(record: unknown) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/settings/fields" ? testFieldSettings()
      : path === "/v1/users" ? USERS
        : path === "/v1/contacts/{contactId}" || path === "/v1/companies/{companyId}" ? record
          : { items: [], nextCursor: null, suggestions: [], status: "idle", checkedAt: null, error: null }))) as never);
}

it("shows a contact's owner and lets whoever may edit them give them to someone else", async () => {
  serve(contact);
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...contact, version: 4, ownerId: WEI, ownerName: "Wei Ling" }));
  renderWithClient(<ContactDetail id={contact.id} permissions={RECRUITER.concat("contacts:update")} />);
  const select = await screen.findByLabelText<HTMLSelectElement>("Owner of this contact");
  await waitFor(() => { expect(select.options.length).toBe(3); });
  expect(select.value).toBe(AINA);
  fireEvent.change(select, { target: { value: WEI } });
  await waitFor(() => { expect(put).toHaveBeenCalled(); });
  expect(put.mock.calls[0]?.[0]).toBe("/v1/contacts/{contactId}/owner");
  expect(put.mock.calls[0]?.[1]).toMatchObject({ params: { path: { contactId: contact.id } }, body: { ownerId: WEI } });
  await waitFor(() => { expect(select.value, "the page shows the change").toBe(WEI); });
});

it("shows a company's owner (nobody) as words to those who may not change it", async () => {
  serve(company);
  renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.filter((p): p is Permission => p !== "companies:update")} />);
  expect(await screen.findByText("Nobody")).toBeTruthy();
  expect(screen.queryByLabelText("Owner of this company")).toBeNull();
});

it("gives a company to someone, or back to nobody", async () => {
  serve(company);
  const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ...company, version: 3, ownerId: AINA, ownerName: "Aina Rahman" }));
  renderWithClient(<CompanyDetail id={company.id} permissions={RECRUITER.concat("companies:update")} />);
  const select = await screen.findByLabelText<HTMLSelectElement>("Owner of this company");
  await waitFor(() => { expect(select.options.length).toBe(3); });
  fireEvent.change(select, { target: { value: AINA } });
  await waitFor(() => { expect(put.mock.calls[0]?.[1]).toMatchObject({ params: { path: { companyId: company.id } }, body: { ownerId: AINA } }); });
  await waitFor(() => { expect(select.value).toBe(AINA); });
  fireEvent.change(select, { target: { value: "" } });
  await waitFor(() => { expect(put.mock.calls[1]?.[1]).toMatchObject({ body: { ownerId: null } }); });
});

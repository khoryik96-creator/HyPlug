import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Contact } from "../api/client";
import { ContactDetail } from "../pages/ContactDetail";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { ContactForm } from "./ContactForm";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

const contact: Contact = {
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", version: 1, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Northwind Trading Sdn Bhd",
  firstName: "Dana", lastName: "Lim", fullName: "Dana Lim", title: "HR Manager", email: null, emailCheck: null,
  phone: null, mobile: null, linkedinUrl: null, status: "active", role: "hr", notes: null, employment: null, mailboxCheck: null, linkedinCheck: null,
  createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
};

const reads = (data: unknown) =>
  vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok(data))) as never);

const change = (label: string, value: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const SEARCH = "https://www.linkedin.com/search/results/people/?keywords=";

describe("Search LinkedIn for a contact", () => {
  it("on a new contact's form: waits for a name, then searches the name and company in a new tab", () => {
    reads({ items: [], nextCursor: null });
    renderWithClient(<ContactForm contact={null} company={{ id: contact.companyId, name: "Northwind Trading" }} onDone={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Search LinkedIn" }).hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("link", { name: "Search LinkedIn" })).toBeNull();

    change("First name", "Dana");
    change("Last name", "Lim");
    const link = screen.getByRole("link", { name: "Search LinkedIn" });
    expect(link.getAttribute("href")).toBe(`${SEARCH}Dana+Lim+Northwind+Trading`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByText(/then Fill in from LinkedIn/)).toBeTruthy();
  });

  it("on the edit form of a contact with no LinkedIn profile, and not of one with a profile", () => {
    reads({ items: [], nextCursor: null });
    renderWithClient(<ContactForm contact={contact} onDone={vi.fn()} />);
    expect(screen.getByRole("link", { name: "Search LinkedIn" }).getAttribute("href")).toBe(`${SEARCH}Dana+Lim+Northwind+Trading`);
    cleanup();
    renderWithClient(<ContactForm contact={{ ...contact, linkedinUrl: "https://www.linkedin.com/in/dana-lim" }} onDone={vi.fn()} />);
    expect(screen.queryByRole("link", { name: "Search LinkedIn" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Search LinkedIn" })).toBeNull();
  });

  it("on a contact's card: in place of a missing LinkedIn profile only", async () => {
    reads(contact);
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read"]} />);
    const card = await screen.findByRole("region", { name: "Contact" });
    const link = within(card).getByRole("link", { name: "Search LinkedIn" });
    expect(link.getAttribute("href")).toBe(`${SEARCH}Dana+Lim+Northwind+Trading`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    cleanup();

    reads({ ...contact, linkedinUrl: "https://www.linkedin.com/in/dana-lim" });
    renderWithClient(<ContactDetail id={contact.id} permissions={["contacts:read"]} />);
    const withProfile = await screen.findByRole("region", { name: "Contact" });
    expect(within(withProfile).getByRole("link", { name: "dana-lim" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Search LinkedIn" })).toBeNull();
  });
});

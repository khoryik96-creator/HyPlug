// Contacts and companies (the owner's ask, 24 Dec 2026): Columns hides and shows a list's columns, and a
// column's heading sorts the list by it (again: Z to A), page by page by position; both kept in the browser.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type CompanySummary, type ContactSummary } from "../api/client";
import { CompanyList } from "../pages/CompanyList";
import { ContactList } from "../pages/ContactList";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.localStorage.clear(); window.location.hash = ""; });

const contact = (id: string, fullName: string): ContactSummary => ({
  ownerId: null, ownerName: null, id, fullName, title: "HR Manager", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7", companyName: "Maju",
  email: "someone@maju.example", emailCheckStatus: null, mailboxStatus: null, mailboxCheckedAt: null, linkedinEmployment: null, phone: null, mobile: null,
  status: "active", role: "hr", updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z",
});
const company = (id: string, name: string): CompanySummary => ({
  ownerId: null, ownerName: null, id, name, type: "client", category: "signed_client", industry: null, city: null, country: null, website: "https://maju.example",
  linkedinUrl: null, updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z",
});

/** The list's reads, answering a page (nextOffset when sorted and the first page). */
function serve(path: string, page: (query: Record<string, unknown>) => unknown) {
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((p: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (p === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (p !== path) return Promise.resolve(ok({ items: [] }));
    const query = init?.params?.query ?? {};
    asked.push(query);
    return Promise.resolve(ok(page(query)));
  }) as never);
  return asked;
}

it("sorts contacts by a column's heading, again Z to A, page by page by position, and keeps the order chosen", async () => {
  const asked = serve("/v1/contacts", (q) => (q.offset === 100
    // Ali moved down meanwhile: the next page brings him again, shown once (review of 1.265.0).
    ? { nextCursor: null, nextOffset: null, items: [contact("cont_01jbz6w0m0k8q9x2r3s4t5v6w7", "Ali Hassan"), contact("cont_01jbz6w0m0k8q9x2r3s4t5v6w9", "Zara Tan")] }
    : { nextCursor: q.sort ? null : "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", nextOffset: q.sort ? 100 : null, items: [contact("cont_01jbz6w0m0k8q9x2r3s4t5v6w7", "Ali Hassan")] }));
  renderWithClient(<ContactList canCreate={false} />);
  await screen.findByRole("link", { name: "Ali Hassan" });
  expect(asked[0]?.sort, "newest first to start with").toBeUndefined();
  expect(within(screen.getByRole("table")).queryByRole("button", { name: "Phone" }), "a column it does not sort by").toBeNull();
  /** The Role heading's order, once the list is drawn again. */
  const role = async () => (await screen.findByRole("button", { name: "Role" })).closest("th")?.getAttribute("aria-sort");
  fireEvent.click(screen.getByRole("button", { name: "Role" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, sort: "role" }); });
  await screen.findByRole("link", { name: "Ali Hassan" });
  expect(await role()).toBe("ascending");
  fireEvent.click(screen.getByRole("button", { name: "Role" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, sort: "role_desc" }); });
  await screen.findByRole("link", { name: "Ali Hassan" });
  expect(await role()).toBe("descending");
  await screen.findByRole("button", { name: "Show more" });
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  await screen.findByRole("link", { name: "Zara Tan" });
  expect(asked.at(-1)).toEqual({ limit: 100, sort: "role_desc", offset: 100 });
  expect(screen.getAllByRole("link", { name: "Ali Hassan" }), "a contact that moved between pages is shown once").toHaveLength(1);
  // Kept: the list opens in that order next time.
  cleanup();
  renderWithClient(<ContactList canCreate={false} />);
  await screen.findByRole("link", { name: "Ali Hassan" });
  expect(asked.at(-1)).toEqual({ limit: 100, sort: "role_desc" });
  // A third press goes back to newest first, and that is kept too (review of 1.265.0).
  expect(screen.getByRole("button", { name: "Role" }).getAttribute("title")).toBe("Back to newest first");
  fireEvent.click(screen.getByRole("button", { name: "Role" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100 }); });
  expect(window.localStorage.getItem("hiringplug.listSort.contacts")).toBeNull();
  expect((await screen.findByRole("button", { name: "Role" })).getAttribute("title")).toBe("Sort A to Z");
});

it("hides and shows contacts' columns with Columns, kept, and puts them back with Back to the default", async () => {
  serve("/v1/contacts", () => ({ nextCursor: null, items: [contact("cont_01jbz6w0m0k8q9x2r3s4t5v6w7", "Ali Hassan")] }));
  renderWithClient(<ContactList canCreate={false} />);
  await screen.findByRole("link", { name: "Ali Hassan" });
  const headings = () => within(screen.getByRole("table")).getAllByRole("columnheader").map((h) => h.textContent);
  expect(headings()).toEqual(["Name", "Role", "Status", "Job title", "Company", "Email", "Phone", "Owner"]);
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  const menu = screen.getByRole("group", { name: "Columns" });
  fireEvent.click(within(menu).getByRole("checkbox", { name: "Email" }));
  fireEvent.click(within(menu).getByRole("checkbox", { name: "Owner" }));
  expect(headings()).toEqual(["Name", "Role", "Status", "Job title", "Company", "Phone"]);
  expect(screen.queryByText("someone@maju.example")).toBeNull();
  cleanup();
  renderWithClient(<ContactList canCreate={false} />);
  await screen.findByRole("link", { name: "Ali Hassan" });
  expect(headings(), "kept in the browser").toEqual(["Name", "Role", "Status", "Job title", "Company", "Phone"]);
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to the default" }));
  expect(headings()).toEqual(["Name", "Role", "Status", "Job title", "Company", "Email", "Phone", "Owner"]);
});

it("sorts companies by category and hides their website column", async () => {
  const asked = serve("/v1/companies", () => ({ nextCursor: null, nextOffset: null, items: [company("comp_01jbz6w0m0k8q9x2r3s4t5v6a1", "Soft Space")] }));
  renderWithClient(<CompanyList canCreate={false} />);
  await screen.findByRole("link", { name: "Soft Space" });
  fireEvent.click(screen.getByRole("button", { name: "Category" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, sort: "category" }); });
  fireEvent.click(await screen.findByRole("button", { name: "Name" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, sort: "name" }); });
  await screen.findByRole("link", { name: "Soft Space" });
  expect(within(screen.getByRole("table")).queryByRole("button", { name: "Website" }), "not a column it sorts by").toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  fireEvent.click(within(screen.getByRole("group", { name: "Columns" })).getByRole("checkbox", { name: "Website" }));
  expect(within(screen.getByRole("table")).queryByRole("columnheader", { name: "Website" })).toBeNull();
  expect(screen.queryByText("maju.example")).toBeNull();
});

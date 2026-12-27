import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type ContactSummary } from "../api/client";
import { ok, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { ContactList } from "./ContactList";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const contact = (over: Partial<ContactSummary>): ContactSummary => ({
  ownerId: null, ownerName: null,
  id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Mei Tan", title: "HR Manager", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
  companyName: "Maju", email: null, emailCheckStatus: null, mailboxStatus: null, mailboxCheckedAt: null, linkedinEmployment: null, phone: null, mobile: null, status: "active", role: "hr",
  updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z", ...over,
});

it("shows each contact's role and whether they still work there, and filters by both", async () => {
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path !== "/v1/contacts") return Promise.resolve(ok({ items: [] }));
    asked.push(init?.params?.query ?? {});
    return Promise.resolve(ok({ nextCursor: null, items: [
      contact({}),
      contact({ id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w8", fullName: "Ali Hassan", role: null, status: "left" }),
    ] }));
  }) as never);
  renderWithClient(<ContactList canCreate={false} />);
  const mei = (await screen.findByRole("link", { name: "Mei Tan" })).closest("tr");
  const ali = screen.getByRole("link", { name: "Ali Hassan" }).closest("tr");
  if (!mei || !ali) throw new Error("rows");
  await waitFor(() => { expect(within(mei).getByText("HR").getAttribute("style")).toContain("border-color: rgb(219, 39, 119)"); });
  // Their initials in a disc of their role's colour, beside the name (as a candidate's in their status's).
  const disc = within(mei).getByRole("img", { name: "Role: HR" });
  expect(disc.textContent).toBe("MT");
  expect(disc.getAttribute("style")).toContain("rgb(219, 39, 119) 0px 0px 0px 4px"); // its ring the HR chip's pink
  expect(within(ali).getByRole("img", { name: "Role: Not set" }).getAttribute("style")).toContain("rgb(107, 114, 128) 0px 0px 0px 4px");
  expect(within(mei).queryByText("Works there"), "only what stands out").toBeNull();
  expect(within(ali).getByText("Not set")).toBeTruthy();
  expect(within(ali).getByText("Has left")).toBeTruthy();

  expect(screen.queryByRole("combobox", { name: "Role" }), "in the Filters panel, not the bar").toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  await screen.findByRole("option", { name: "Director" });
  fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "hiring_manager" } });
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, role: "hiring_manager" }); });
  fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "left" } });
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, role: "hiring_manager", status: "left" }); });
  fireEvent.change(screen.getByRole("combobox", { name: "Role" }), { target: { value: "-" } });
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, roleNotSet: true, status: "left" }); });
  expect(screen.getByRole("button", { name: "Filters, 2 on" })).toBeTruthy();

  // Closed: the two shown as chips under the bar, each taken off with its ×.
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Role" }), { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
  const chips = screen.getByLabelText("Search filters");
  expect([...chips.querySelectorAll(".filter-chip")].map((c) => c.firstChild?.textContent)).toEqual(["Role not set", "Has left"]);
  fireEvent.click(within(chips).getByRole("button", { name: "Remove Has left" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, roleNotSet: true }); });
  expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
});

it("pages through more than one page of contacts and says when there are more", async () => {
  const cursors: unknown[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path !== "/v1/contacts") return Promise.resolve(ok({ items: [] }));
    const cursor = init?.params?.query?.cursor;
    cursors.push(cursor);
    return Promise.resolve(ok(cursor
      ? { nextCursor: null, items: [contact({ id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w9", fullName: "Older Contact" })] }
      : { nextCursor: "cont_01jbz6w0m0k8q9x2r3s4t5v6w7", items: [contact({})] }));
  }) as never);
  renderWithClient(<ContactList canCreate={false} />);
  await screen.findByRole("link", { name: "Mei Tan" });
  expect(screen.getByText("1+ contact, more below")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(await screen.findByRole("link", { name: "Older Contact" })).toBeTruthy();
  expect(cursors).toEqual([undefined, "cont_01jbz6w0m0k8q9x2r3s4t5v6w7"]);
  expect(screen.getByRole("link", { name: "Mei Tan" }), "the first page stays").toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  expect(screen.getByText("2 contacts")).toBeTruthy();
});

it("tags contacts nobody touched for a year and lists only them on asking (or from the morning email's link)", async () => {
  window.location.hash = "#/contacts?stale=1";
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path !== "/v1/contacts") return Promise.resolve(ok({ items: [] }));
    asked.push(init?.params?.query ?? {});
    return Promise.resolve(ok({ nextCursor: null, items: [
      contact({ touchedAt: "2025-03-01T00:00:00Z" }),
      contact({ id: "cont_01jbz6w0m0k8q9x2r3s4t5v6w8", fullName: "Ali Hassan" }),
    ] }));
  }) as never);
  renderWithClient(<ContactList canCreate={false} />);
  const mei = (await screen.findByRole("link", { name: "Mei Tan" })).closest("tr");
  const ali = screen.getByRole("link", { name: "Ali Hassan" }).closest("tr");
  if (!mei || !ali) throw new Error("rows");
  expect(within(mei).getByText("Not touched in a year")).toBeTruthy();
  expect(within(ali).queryByText("Not touched in a year")).toBeNull();
  expect(screen.getByRole("button", { name: "Filters, 1 on" }), "from the link: on, and counted").toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Filters, 1 on" }));
  const tick = screen.getByRole("checkbox", { name: "Not touched in a year" });
  expect(tick).toHaveProperty("checked", true);
  expect(asked[0]).toEqual({ limit: 100, stale: true });
  fireEvent.click(tick);
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100 }); });
  window.location.hash = "";
});

it("says under each name what no column says, the open jobs of their company, and reaches them from their row", async () => {
  const mei = contact({ email: "mei@maju.example", mobile: "+60 12-555 0001", mailboxStatus: "accepted", mailboxCheckedAt: "2026-12-20T00:00:00Z" });
  const others = [contact({ id: "cont_2", fullName: "Ali Hassan", companyId: "comp_2", companyName: "Contoh Digital", status: "left", title: null, email: "ali@contoh.example", mailboxStatus: "invalid" })];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings()
    : path === "/v1/me" ? testMe(["contacts:read", "companies:read", "jobs:read", "notes:read", "notes:create", "emails:send"])
      : { items: path === "/v1/contacts" ? [mei, ...others] : [], nextCursor: null }))) as never);
  vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok({ items: path === "/v1/companies/facts" ? [
    { id: mei.companyId, openJobs: { count: 2, titles: ["Buyer"] }, placed: null, jobAds: null, fee: null },
    { id: "comp_2", openJobs: { count: 0, titles: [] }, placed: null, jobAds: null, fee: null },
  ] : [] }))) as never);
  renderWithClient(<ContactList canCreate={false} canEmail />);
  await screen.findByText("2 open jobs");
  const row = (name: string) => screen.getByRole("link", { name }).closest("tr") as HTMLElement;
  expect(row("Mei Tan").querySelector(".name-cell")?.textContent).toContain("HR Manager");
  expect(row("Mei Tan").querySelector(".col-email")?.textContent).toBe("mei@maju.example\u00a0✓+60 12-555 0001");
  expect(within(row("Mei Tan")).getByRole("img", { name: "Mailbox exists" })).toBeTruthy();
  expect(row("Ali Hassan").querySelector(".col-company")?.textContent).toContain("No open job");
  expect(within(row("Ali Hassan")).getByText("Has left")).toBeTruthy();
  expect(row("Ali Hassan").querySelector(".col-email")?.textContent, "what is wrong is said in words").toContain("Bounces");
  const call = within(row("Mei Tan")).getByLabelText("Call Mei Tan").closest("details") as HTMLElement;
  expect([...call.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Ring +60 12-555 0001", "BD call", "Update call", "Meeting"]);

  // An email to one from their row: those chosen stay chosen once it is closed.
  fireEvent.click(within(row("Ali Hassan")).getByRole("checkbox", { name: "Choose Ali Hassan" }));
  fireEvent.click(within(row("Mei Tan")).getByRole("button", { name: "Email Mei Tan" }));
  const panel = await screen.findByRole("region", { name: "Email each separately" });
  expect([...panel.querySelectorAll(".person-chip")].map((p) => p.textContent)).toEqual([expect.stringContaining("Mei Tan")]);
  expect(screen.queryByText("1 chosen"), "one thing at a time").toBeNull();
  fireEvent.click(within(panel).getByRole("button", { name: /Close|Cancel/ }));
  expect(screen.getByText("1 chosen")).toBeTruthy();
});

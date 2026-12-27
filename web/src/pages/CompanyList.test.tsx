import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type CompanySummary } from "../api/client";
import { drawHeadings, ok, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { companyInitials } from "../components/ColourDisc";
import { CompanyList } from "./CompanyList";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.location.hash = "";
});

const company = (id: string, name: string, country: string | null = null): CompanySummary => ({
  ownerId: null, ownerName: null,
  id, name, type: "client", category: null, industry: null, city: null, country, website: null, linkedinUrl: null, updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z",
});

it("pages through every company, 100 at a time", async () => {
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path !== "/v1/companies") return Promise.resolve(ok({ items: [] }));
    const query = init?.params?.query ?? {};
    asked.push(query);
    return Promise.resolve(ok(query.cursor
      ? { items: [company("comp_01jbz6w0m0k8q9x2r3s4t5v6b1", "Maju Holdings")], nextCursor: null }
      : { items: [company("comp_01jbz6w0m0k8q9x2r3s4t5v6a1", "Acme Foods")], nextCursor: "comp_01jbz6w0m0k8q9x2r3s4t5v6a1" }));
  }) as never);
  renderWithClient(<CompanyList canCreate={false} />);
  expect(await screen.findByRole("link", { name: "Acme Foods" })).toBeTruthy();
  expect(asked[0]).toEqual({ limit: 100 });
  fireEvent.click(screen.getByRole("button", { name: "Show more" }));
  expect(await screen.findByRole("link", { name: "Maju Holdings" })).toBeTruthy();
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, cursor: "comp_01jbz6w0m0k8q9x2r3s4t5v6a1" }); });
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
});

/** Who may see all of a company's figures. */
const EVERYTHING = testMe(["companies:read", "contacts:read", "jobs:read", "jobs:create", "placements:read", "notes:read"]);

it("moves a column, cells and all, by dragging its heading", async () => {
  vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [] }));
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? EVERYTHING
    : { items: [{ ...company("comp_01jbz6w0m0k8q9x2r3s4t5v6a1", "Acme Foods"), city: "Penang", industry: "Food" }], nextCursor: null }))) as never);
  drawHeadings();
  renderWithClient(<CompanyList canCreate={false} />);
  const row = (await screen.findByRole("link", { name: "Acme Foods" })).closest("tr");
  const names = () => screen.getAllByRole("columnheader").map((h) => h.getAttribute("aria-label"));
  await waitFor(() => { expect(names()).toEqual(["Name", "Category", "Open jobs", "Placed", "Terms", "Last contact", "Actions"]); });
  expect(row?.textContent, "under the name").toContain("Food, Penang");
  fireEvent.click(screen.getByRole("button", { name: "Columns" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "City" }));
  expect(row?.children[0]?.textContent, "not said twice").not.toContain("Penang");
  fireEvent.pointerDown(screen.getByRole("columnheader", { name: "City" }), { button: 0, clientX: 650 });
  fireEvent.pointerMove(document, { clientX: 110 }); // over the left half of Category
  fireEvent.pointerUp(document, { clientX: 110 });
  fireEvent.click(screen.getByRole("columnheader", { name: "City" })); // the browser's click as the press ends
  expect(names()).toEqual(["Name", "City", "Category", "Open jobs", "Placed", "Terms", "Last contact", "Actions"]);
  expect(row?.children[1]?.textContent, "the cells follow").toBe("Penang");
  fireEvent.click(screen.getByRole("button", { name: "Reset column order" }));
  expect(names(), "what is ticked stays").toEqual(["Name", "Category", "Open jobs", "Placed", "Terms", "Last contact", "City", "Actions"]);
});

/** Answers the list (keeping what it was asked for), the settings and the teammates. */
function serve() {
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Record<string, unknown> } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/users") return Promise.resolve(ok({ items: [] }));
    asked.push(init?.params?.query ?? {});
    return Promise.resolve(ok({ items: [company("comp_01jbz6w0m0k8q9x2r3s4t5v6a1", "Acme Foods")], nextCursor: null }));
  }) as never);
  return asked;
}

it("keeps its filters behind one Filters button: chosen in its panel, counted on it, shown as chips, the owner kept in the address", async () => {
  window.location.hash = "#/companies";
  const asked = serve();
  renderWithClient(<CompanyList canCreate={false} meId="usr_01jbz6w0m0k8q9x2r3s4t5v6m1" />);
  await screen.findByRole("link", { name: "Acme Foods" });
  const filters = screen.getByRole("button", { name: "Filters" });
  expect(filters.closest(".list-top"), "beside the search").toBe(screen.getByLabelText("Search companies").closest(".list-top"));
  expect(screen.getByLabelText("Search companies").getAttribute("placeholder")).toBe("Name, website or phone");
  expect(screen.queryByRole("combobox", { name: "Type" }), "not in the bar until Filters is clicked").toBeNull();
  expect(screen.queryByRole("combobox", { name: "Category" })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Owner:/ })).toBeNull();
  expect(screen.queryByText("Not touched in a year")).toBeNull();
  expect(filters.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(filters);
  expect(filters.getAttribute("aria-expanded"), "lit while open").toBe("true");
  const panel = screen.getByRole("group", { name: "Filters" });
  const type = within(panel).getByRole("combobox", { name: "Type" });
  expect(document.activeElement, "the keyboard starts in the panel").toBe(type);
  expect(within(panel).getByRole("combobox", { name: "Category" })).toBeTruthy();
  fireEvent.change(type, { target: { value: "prospect" } });
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, type: "prospect" }); });
  fireEvent.click(within(panel).getByRole("checkbox", { name: "Not touched in a year" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, type: "prospect", stale: true }); });
  fireEvent.click(within(panel).getByRole("button", { name: "Owner: Anyone" }));
  const whose = await screen.findByRole("group", { name: "Whose to show" });
  fireEvent.click(within(whose).getByLabelText("Me"));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, type: "prospect", stale: true, owner: ["me"] }); });
  expect(window.location.hash, "the owner kept in the address").toBe("#/companies?owner=me");
  expect(screen.getByRole("button", { name: "Filters, 3 on" })).toBe(filters);

  // Escape closes the owner's list first, then the panel, back on the button.
  fireEvent.keyDown(within(whose).getByLabelText("Me"), { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Whose to show" })).toBeNull();
  expect(screen.getByRole("group", { name: "Filters" })).toBeTruthy();
  fireEvent.keyDown(within(panel).getByRole("combobox", { name: "Type" }), { key: "Escape" });
  expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
  expect(document.activeElement).toBe(filters);

  const chips = screen.getByLabelText("Search filters");
  expect([...chips.querySelectorAll(".filter-chip")].map((c) => c.firstChild?.textContent)).toEqual(["Type: Prospect", "Owner: Me", "Not touched in a year"]);
  fireEvent.click(within(chips).getByRole("button", { name: "Remove Owner: Me" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100, type: "prospect", stale: true }); });
  expect(window.location.hash).toBe("#/companies");
  expect(screen.getByRole("button", { name: "Filters, 2 on" })).toBeTruthy();

  // A click elsewhere closes it too; Clear all takes every filter off.
  fireEvent.click(filters);
  expect(screen.getByRole("group", { name: "Filters" })).toBeTruthy();
  fireEvent.pointerDown(screen.getByRole("link", { name: "Acme Foods" }));
  expect(screen.queryByRole("group", { name: "Filters" })).toBeNull();
  fireEvent.click(within(screen.getByLabelText("Search filters")).getByRole("button", { name: "Clear all" }));
  await waitFor(() => { expect(asked.at(-1)).toEqual({ limit: 100 }); });
  expect(screen.getByRole("button", { name: "Filters" })).toBeTruthy();
  expect(screen.queryByLabelText("Search filters")).toBeNull();
});

it("keeps Possible duplicates with the view tools, off the search bar", async () => {
  serve();
  renderWithClient(<CompanyList canCreate={false} />);
  await screen.findByRole("link", { name: "Acme Foods" });
  const dupes = screen.getByRole("link", { name: "Possible duplicates" });
  expect(dupes.getAttribute("href")).toBe("#/companies/duplicates");
  expect(dupes.closest(".list-top"), "not in the search bar's row, where it ran past the edge").toBeNull();
  expect(dupes.closest(".list-tools")).not.toBeNull();
});

it("shows each company's initials in a disc of its category's colour, beside its name", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/settings/fields" ? ok(testFieldSettings())
    : ok({ items: [{ ...company("comp_01jbz6w0m0k8q9x2r3s4t5v6a1", "Soft Space"), category: "signed_client" },
      company("comp_01jbz6w0m0k8q9x2r3s4t5v6a2", "Microlink Solutions Berhad")], nextCursor: null }))) as never);
  renderWithClient(<CompanyList canCreate={false} />);
  const soft = (await screen.findByRole("link", { name: "Soft Space" })).closest("tr");
  const micro = screen.getByRole("link", { name: "Microlink Solutions Berhad" }).closest("tr");
  if (!soft || !micro) throw new Error("rows");
  const signed = await within(soft).findByRole("img", { name: "Category: Signed client" });
  expect(signed.textContent).toBe("SS");
  expect(signed.getAttribute("style")).toContain("rgb(22, 163, 74) 0px 0px 0px 4px"); // the Signed client chip's green
  const unknown = within(micro).getByRole("img", { name: "Category: Unknown" });
  expect(unknown.textContent).toBe("MS"); // its legal ending left out
  expect(unknown.getAttribute("style")).toContain("rgb(107, 114, 128) 0px 0px 0px 4px");
});

it("writes a company's initials from its first two words, its legal ending left out", () => {
  expect(companyInitials("Soft Space")).toBe("SS");
  expect(companyInitials("Binance")).toBe("B");
  expect(companyInitials("Mettler-Toledo International, Inc")).toBe("MT");
  expect(companyInitials("Maju Sdn. Bhd.")).toBe("M");
  expect(companyInitials("A & B Holdings")).toBe("AB");
  expect(companyInitials("Applecrumby®")).toBe("A");
  expect(companyInitials("")).toBe("?");
});

it("says at a glance how things stand with each company, and opens its contacts or a new job from its row", async () => {
  const [busy, ads, quiet] = [company("comp_1", "Contoh Digital"), company("comp_2", "Bluewater Logistics"), company("comp_3", "Maju Foods Bhd")];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? EVERYTHING
    : { items: [busy, ads, quiet], nextCursor: null }))) as never);
  const facts = [
    { id: "comp_1", openJobs: { count: 4, titles: ["QA Engineer", "Data Analyst"] }, placed: 2, jobAds: 1, fee: { lowest: "20", highest: "22" } },
    { id: "comp_2", openJobs: { count: 0, titles: [] }, placed: 0, jobAds: 2, fee: { lowest: "18", highest: "18" } },
    { id: "comp_3", openJobs: { count: 0, titles: [] }, placed: 0, jobAds: 0, fee: null },
  ];
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok({ items: path === "/v1/companies/facts" ? facts : [] }))) as never);
  renderWithClient(<CompanyList canCreate={false} />);
  await screen.findByText("QA Engineer, Data Analyst and 2 more");
  const said = (name: string, col: string) => screen.getByRole("link", { name }).closest("tr")?.querySelector(`.col-${col}`)?.textContent;
  expect(["openJobs", "placed", "terms", "lastContact"].map((c) => said("Contoh Digital", c))).toEqual(["4QA Engineer, Data Analyst and 2 more", "2", "20% to 22%Of a year's pay", "Not yet"]);
  expect(["openJobs", "placed", "terms"].map((c) => said("Bluewater Logistics", c))).toEqual(["02 job ads out, none with us", "0", "18%Of a year's pay"]);
  expect(["openJobs", "terms"].map((c) => said("Maju Foods Bhd", c))).toEqual(["0None", "No terms saved"]);
  expect(post.mock.calls.filter((c) => (c[0] as string) === "/v1/companies/facts"), "asked once for all of them").toHaveLength(1);
  expect(screen.getByRole("link", { name: "Contacts at Contoh Digital" }).getAttribute("href")).toBe("#/companies/comp_1?tab=contacts");
  expect(screen.getByRole("link", { name: "Create a job for Contoh Digital" }).getAttribute("href")).toBe("#/companies/comp_1?tab=jobs&add=job");
});

it("shows no figure, column or action that this person may not have", async () => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : path === "/v1/me" ? testMe(["companies:read"])
    : { items: [company("comp_1", "Contoh Digital")], nextCursor: null }))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [{ id: "comp_1", openJobs: null, placed: null, jobAds: null, fee: null }] }));
  renderWithClient(<CompanyList canCreate={false} />);
  await screen.findByText("No terms saved");
  expect(screen.getAllByRole("columnheader").map((h) => h.getAttribute("aria-label"))).toEqual(["Name", "Category", "Terms", "Actions"]);
  await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
  expect(post.mock.calls.map((c) => c[0] as string).sort(), "last contacts are not asked for").toEqual(["/v1/companies/counts", "/v1/companies/facts"]);
  expect(document.querySelector(".row-acts")?.children).toHaveLength(0);
});

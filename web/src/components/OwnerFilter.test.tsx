// The owner filter on the candidate, contact and company lists: anyone, me,
// one or more teammates, or nobody's; kept in the page's address and sent
// with every other filter (and with the exports). It sits in each list's
// Filters panel (1.198.0), and shows as a chip under the bar once chosen.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { api, type CompanySummary, type ContactSummary } from "../api/client";
import * as files from "../api/files";
import { ok, renderWithClient, sentBody, testFieldSettings } from "../test-utils";
import { CandidateList } from "../pages/CandidateList";
import { CompanyList } from "../pages/CompanyList";
import { ContactList } from "../pages/ContactList";
import { ownersLabel } from "./OwnerFilter";

const ME = "usr_01jbz6w0m0k8q9x2r3s4t5v6m1";
const AINA = "usr_01jbz6w0m0k8q9x2r3s4t5v6a1";
const WEI = "usr_01jbz6w0m0k8q9x2r3s4t5v6b1";
const EX = "usr_01jbz6w0m0k8q9x2r3s4t5v6e1";
const USERS = [{ id: ME, name: "Siti Me" }, { id: WEI, name: "Wei Ling" }, { id: AINA, name: "Aina Rahman" }];
const FORMER = [{ id: EX, name: "Ex Recruiter" }];

beforeEach(() => { window.location.hash = "#/contacts"; });
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
});

type Query = Record<string, unknown>;
/** Answers the lists' reads, keeping what each list was asked for. */
function serve(items: unknown[]) {
  const asked: { path: string; query: Query }[] = [];
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { query?: Query } }) => {
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/users") {
      const users = init?.params?.query?.former ? FORMER : USERS;
      return Promise.resolve(ok({ items: users.map((u) => ({ ...u, role: "recruiter", canInterview: true })) }));
    }
    if (path === "/v1/me" || path === "/v1/saved-views") return Promise.resolve(ok({ items: [] }));
    asked.push({ path, query: init?.params?.query ?? {} });
    return Promise.resolve(ok({ items, nextCursor: null, tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never);
  return { asked, get };
}

/** Opens the Filters panel (unless open) and the owner filter in it, and ticks these, in order. */
async function choose(...labels: string[]) {
  if (!screen.queryByRole("button", { name: /^Owner:/ })) fireEvent.click(await screen.findByRole("button", { name: /^Filters/ }));
  fireEvent.click(await screen.findByRole("button", { name: /^Owner:/ }));
  const list = await screen.findByRole("group", { name: "Whose to show" });
  await within(list).findByLabelText("Aina Rahman");
  for (const l of labels) fireEvent.click(within(list).getByLabelText(l));
  return list;
}

it("says whose records are shown in a few words", () => {
  const names = new Map(USERS.map((u) => [u.id, u.name]));
  expect(ownersLabel([], names)).toBe("Anyone");
  expect(ownersLabel(["me"], names)).toBe("Me");
  expect(ownersLabel([AINA, "me"], names)).toBe("Me, Aina Rahman");
  expect(ownersLabel(["none"], names)).toBe("No owner");
  expect(ownersLabel(["me", AINA, WEI], names)).toBe("3 people");
  expect(ownersLabel([AINA, WEI, "none"], names), "nobody is not a person").toBe("2 people + no owner");
});

it("filters the contacts by two teammates, in the address and the export, with the other filters", async () => {
  const contact = (fullName: string, ownerName: string | null): ContactSummary => ({
    id: `cont_01jbz6w0m0k8q9x2r3s4t5v6${fullName === "Mei Tan" ? "w7" : "w8"}`, fullName, title: null, companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
    companyName: "Maju", email: null, emailCheckStatus: null, mailboxStatus: null, mailboxCheckedAt: null, linkedinEmployment: null, phone: null, mobile: null,
    status: "active", role: "hr", updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z", ownerId: ownerName ? AINA : null, ownerName,
  });
  const { asked } = serve([contact("Mei Tan", "Aina Rahman"), contact("Ali Hassan", null)]);
  const exported = vi.spyOn(files, "downloadExport").mockResolvedValue(undefined);
  renderWithClient(<ContactList canCreate={false} canExport meId={ME} />);
  await screen.findByRole("link", { name: "Mei Tan" });
  fireEvent.click(screen.getByLabelText("Columns"));
  fireEvent.click(await screen.findByRole("checkbox", { name: "Owner" })); // off until ticked (1.287.0)
  const mei = screen.getByRole("link", { name: "Mei Tan" }).closest("tr");
  expect(within(mei as HTMLElement).getByText("Aina Rahman"), "an Owner column").toBeTruthy();
  expect(within(screen.getByRole("link", { name: "Ali Hassan" }).closest("tr") as HTMLElement).getByText("Nobody")).toBeTruthy();

  expect(screen.queryByRole("button", { name: /^Owner:/ }), "in the Filters panel, not the bar").toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Status" }), { target: { value: "left" } });
  const list = await choose("Aina Rahman", "Wei Ling");
  expect(within(list).getByLabelText("Anyone")).toHaveProperty("checked", false);
  await waitFor(() => { expect(asked.at(-1)?.query).toEqual({ limit: 100, status: "left", owner: [AINA, WEI] }); });
  expect(screen.getByRole("button", { name: "Owner: Aina Rahman, Wei Ling" })).toBeTruthy();
  expect(window.location.hash, "kept in the address").toBe(`#/contacts?owner=${AINA},${WEI}`);

  fireEvent.click(screen.getByLabelText("Export contacts"));
  fireEvent.click(await screen.findByRole("menuitem", { name: "CSV" }));
  await waitFor(() => { expect(exported).toHaveBeenCalled(); });
  const url = new URL(String(exported.mock.calls[0]?.[0]), "http://x");
  expect(url.searchParams.getAll("owner"), "the export keeps it").toEqual([AINA, WEI]);

  fireEvent.click(within(list).getByLabelText("Anyone"));
  await waitFor(() => { expect(asked.at(-1)?.query).toEqual({ limit: 100, status: "left" }); });
  expect(window.location.hash).toBe("#/contacts");
});

it("filters the companies by me and those nobody owns, from the address too", async () => {
  window.location.hash = `#/companies?owner=${WEI}`;
  const company: CompanySummary = { id: "comp_01jbz6w0m0k8q9x2r3s4t5v6a1", name: "Acme Foods", type: "client", category: null, industry: null, city: null, country: null,
    website: null, linkedinUrl: null, updatedAt: "2026-11-01T00:00:00Z", touchedAt: "2026-11-01T00:00:00Z", ownerId: WEI, ownerName: "Wei Ling" };
  const { asked } = serve([company]);
  renderWithClient(<CompanyList canCreate={false} meId={ME} />);
  await screen.findByRole("link", { name: "Acme Foods" });
  expect(asked[0]?.query, "a link with an owner opens filtered").toEqual({ limit: 100, owner: [WEI] });
  expect(await screen.findByText("Owner: Wei Ling"), "a chip under the bar").toBeTruthy();
  expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
  await choose("Wei Ling", "Me", "No owner");
  fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "prospect" } });
  await waitFor(() => { expect(asked.at(-1)?.query).toEqual({ limit: 100, type: "prospect", owner: ["me", "none"] }); });
  expect(screen.getByRole("button", { name: "Owner: Me, No owner" })).toBeTruthy();
});

it("filters the candidates by owner, in the plain list and the advanced search", async () => {
  window.location.hash = "#/candidates";
  const { asked, get } = serve([]);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ items: [], nextCursor: null, terms: [] }));
  renderWithClient(<CandidateList meId={ME} />);
  expect(screen.queryByRole("button", { name: /^Owner:/ }), "in the Filters panel, not the bar").toBeNull();
  await choose("Aina Rahman", "No owner");
  fireEvent.click(screen.getByRole("button", { name: "Search" })); // the panel's choices count once searched
  await waitFor(() => { expect(asked.filter((a) => a.path === "/v1/candidates").at(-1)?.query).toEqual({ owner: [AINA, "none"] }); });
  expect(get).toHaveBeenCalled();
  expect(window.location.hash, "kept in the address").toBe(`#/candidates?owner=${AINA},none`);
  expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeTruthy();
  expect(await screen.findByText("Owner: Aina Rahman, No owner"), "a chip under the bar, with the others").toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Filters, 1 on" }));
  expect(screen.getByRole("button", { name: "Owner: Aina Rahman, No owner" }), "shown as chosen in the panel").toBeTruthy();
  fireEvent.change(await screen.findByLabelText("Location"), { target: { value: "Penang" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post, post.mock.calls.length - 1)).toMatchObject({ owners: [AINA, "none"], location: "Penang" });
});

it("finds what someone who has left still owns, under Former teammates", async () => {
  window.location.hash = "#/companies";
  const { asked } = serve([]);
  renderWithClient(<CompanyList canCreate={false} meId={ME} />);
  const list = await choose();
  const ex = await within(list).findByLabelText("Ex Recruiter");
  expect(within(list).getByText("Former teammates")).toBeTruthy();
  fireEvent.click(ex);
  await waitFor(() => { expect(asked.at(-1)?.query).toEqual({ limit: 100, owner: [EX] }); });
  expect(screen.getByRole("button", { name: "Owner: Ex Recruiter" }), "named, not \"someone who left\"").toBeTruthy();
});

it("shows your own id in a shared link as Me, ticked, to untick", async () => {
  window.location.hash = `#/contacts?owner=${ME}`;
  const { asked } = serve([]);
  renderWithClient(<ContactList canCreate={false} canExport={false} meId={ME} />);
  expect(await screen.findByText("Owner: Me")).toBeTruthy();
  const list = await choose();
  const me = within(list).getByLabelText("Me");
  expect(me).toHaveProperty("checked", true);
  fireEvent.click(me);
  await waitFor(() => { expect(asked.at(-1)?.query).toEqual({ limit: 100 }); });
  expect(screen.getByRole("button", { name: "Owner: Anyone" })).toBeTruthy();
});

it("takes up to 50 owners at once, what the lists accept", async () => {
  const many = Array.from({ length: 50 }, (_, i) => `usr_01jbz6w0m0k8q9x2r3s4t5v${String(i).padStart(3, "0")}`);
  window.location.hash = `#/companies?owner=${many.join(",")}`;
  serve([]);
  renderWithClient(<CompanyList canCreate={false} meId={ME} />);
  const list = await choose();
  expect(within(list).getByLabelText("Aina Rahman")).toHaveProperty("disabled", true);
  expect(within(list).getByText("Up to 50 at once.")).toBeTruthy();
  fireEvent.click(within(list).getAllByLabelText("Someone who left")[0] as HTMLElement);
  expect(within(list).getByLabelText("Aina Rahman")).toHaveProperty("disabled", false);
});

it("keeps its list on the screen wherever the pill sits: in the Filters panel on a large phone", async () => {
  const width = window.innerWidth;
  window.innerWidth = 412;
  // The pill starts 245px from the left; its list is 224px wide (14rem): rightwards it would end at 469px.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return { left: this.classList.contains("owner-filter") ? 245 : 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
  });
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.classList.contains("people-picker-list") ? 224 : 0;
  });
  try {
    serve([]);
    renderWithClient(<ContactList canCreate={false} canExport={false} meId={ME} />);
    const list = await choose();
    expect(list.style.left, "moved left to end 16px from the edge: 412 - 16 - 224 - 245").toBe("-73px");
  } finally {
    window.innerWidth = width;
  }
});

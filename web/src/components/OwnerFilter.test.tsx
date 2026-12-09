// The owner filter on the candidate, contact and company lists: anyone, me,
// one or more teammates, or nobody's; kept in the page's address and sent
// with every other filter (and with the exports).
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
const USERS = [{ id: ME, name: "Siti Me" }, { id: WEI, name: "Wei Ling" }, { id: AINA, name: "Aina Rahman" }];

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
    if (path === "/v1/users") return Promise.resolve(ok({ items: USERS.map((u) => ({ ...u, role: "recruiter", canInterview: true })) }));
    asked.push({ path, query: init?.params?.query ?? {} });
    return Promise.resolve(ok({ items, nextCursor: null, tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never);
  return { asked, get };
}

/** Opens the filter and ticks these, in order. */
async function choose(...labels: string[]) {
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
  expect(ownersLabel([AINA, WEI, "none"], names)).toBe("3 people");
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
  const mei = (await screen.findByRole("link", { name: "Mei Tan" })).closest("tr");
  expect(within(mei as HTMLElement).getByText("Aina Rahman"), "an Owner column").toBeTruthy();
  expect(within(screen.getByRole("link", { name: "Ali Hassan" }).closest("tr") as HTMLElement).getByText("Nobody")).toBeTruthy();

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
  expect(await screen.findByRole("button", { name: "Owner: Wei Ling" })).toBeTruthy();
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
  await choose("Aina Rahman", "No owner");
  await waitFor(() => { expect(asked.filter((a) => a.path === "/v1/candidates").at(-1)?.query).toEqual({ owner: [AINA, "none"] }); });
  expect(get).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.change(await screen.findByLabelText("Location"), { target: { value: "Penang" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(sentBody(post, post.mock.calls.length - 1)).toMatchObject({ owners: [AINA, "none"], location: "Penang" });
});

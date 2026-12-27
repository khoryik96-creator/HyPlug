import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { CandidateList } from "./CandidateList";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
  window.location.hash = "";
  vi.restoreAllMocks();
});

const summary = {
  email: null, phone: null, currentCompany: null, location: null, workAuthorizationStatus: null, tags: [], updatedAt: "2026-11-01T00:00:00Z",
  availability: null, availabilitySince: null, noticePeriod: null, currentSalary: null, expectedSalary: null, salaryRestricted: false,
  workAuthorizationBasis: null, nationality: null, residenceCountry: null, source: null, industry: null,
};
const hit = (id: string, fullName: string, currentTitle: string, fit: unknown) => ({ candidate: { ...summary, id, fullName, currentTitle }, matchedIn: ["cv"], cvSnippet: null, fit });
const FOUND = [
  hit("cand_1", "Dana Lim", "Business Analyst", { held: "now", title: "Business Analyst", when: "now", apart: false }),
  hit("cand_2", "Arif Rahman", "Product Owner", { held: "past", title: "Business Analyst", when: "until 2023", apart: false }),
  hit("cand_3", "Mei Tan", "Office Clerk", { held: "mentioned", apart: false }),
  hit("cand_4", "Farah Aziz", "Chief Executive Officer", { held: "mentioned", apart: true, mismatch: "Far more senior and another job function" }),
];

/** The page's reads, and the searches sent. */
function app() {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me/preferences") return Promise.resolve(ok({ candidateColumns: null }));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/candidates" || path === "/v1/users" || path === "/v1/folders") return Promise.resolve(ok({ items: [], nextCursor: null }));
    return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { body: { role?: string } }) => Promise.resolve(ok({
    items: init.body.role ? FOUND : [...FOUND].reverse().map((h) => ({ ...h, fit: null })), nextCursor: null, terms: [],
    ranking: init.body.role ? { role: "business analyst", fits: 3, apart: 1, more: false, meaning: "ready" } : null,
  }))) as never);
  renderWithClient(<CandidateList />);
  return () => post.mock.calls.filter((c) => (c[0] as string) === "/v1/candidates/search").map((c) => (c[1] as { body: Record<string, unknown> }).body);
}
const people = () => [...document.querySelectorAll("td.name-cell")].map((td) => FOUND.find((h) => td.textContent.includes(h.candidate.fullName))?.candidate.fullName);

describe("a search for a role on the Candidates page (Bola's Open in search, 1.254.8)", () => {
  it("lists the same people best for the role first, with how each stands to it in the Match column", async () => {
    window.location.hash = "#/candidates?boolean=business+analyst*&role=business+analyst";
    localStorage.setItem("hiringplug.candidates.sort", "name");
    const searches = app();
    expect(await screen.findByText(/^Best for business analyst first/)).toBeTruthy();
    expect(searches()).toEqual([{ limit: 25, skillsMatch: "all", boolean: "business analyst*", role: "business analyst" }]); // no order of its own
    expect(people()).toEqual(["Dana Lim", "Arif Rahman", "Mei Tan", "Farah Aziz"]);
    expect(screen.getByRole("columnheader", { name: "Match" })).toBeTruthy();
    expect([...document.querySelectorAll("td.col-match")].map((td) => td.textContent)).toEqual([
      "Role nowBusiness Analyst now", "Past roleWas Business Analyst until 2023", "Words onlyIn their CV, not as a title of theirs",
      "Words onlyIn their CV, not as a title of theirsFar more senior and another job function: listed last",
    ]);
  });

  it("says how each stands to the role beside their CV too", async () => {
    window.location.hash = "#/candidates?boolean=business+analyst*&role=business+analyst";
    localStorage.setItem("hiringplug.candidates.openAs", "resume");
    app();
    const people = await screen.findByRole("list", { name: "Candidates" });
    expect([...people.querySelectorAll(".cvs-found")].map((t) => t.lastElementChild?.textContent)).toEqual([
      "Role now", "Past role", "Words only", "Far more senior and another job function",
    ]);
    expect(document.querySelector(".cvs-why")?.textContent).toBe("Role nowBusiness Analyst now");
  });

  it("shows the role as a chip that can be taken off: then newest first", async () => {
    window.location.hash = "#/candidates?boolean=business+analyst*&role=business+analyst";
    const searches = app();
    await screen.findByText(/^Best for business analyst first/);
    const chip = screen.getByText("Best for: business analyst").closest("span, li, button") as HTMLElement;
    fireEvent.click(chip.tagName === "BUTTON" ? chip : within(chip.parentElement as HTMLElement).getAllByRole("button", { name: /Best for: business analyst/ })[0] as HTMLElement);
    await waitFor(() => { expect(searches().at(-1)).toEqual({ limit: 25, skillsMatch: "all", boolean: "business analyst*" }); });
    await waitFor(() => { expect(screen.queryByRole("columnheader", { name: "Match" })).toBeNull(); });
    expect(screen.queryByText(/best for .* first/i)).toBeNull();
  });

  it("a role in the address that is no job title ranks nobody, and does not claim to", async () => {
    window.location.hash = "#/candidates?boolean=snowflake&role=people";
    app();
    vi.mocked(api.POST).mockImplementation((() => Promise.resolve(ok({ items: FOUND.map((h) => ({ ...h, fit: null })), nextCursor: null, terms: [], ranking: null }))) as never);
    expect(await screen.findByText("4 candidates")).toBeTruthy();
    expect(screen.queryByText(/best for .* first/i)).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Match" })).toBeNull();
  });

  it("choosing an order puts the role aside", async () => {
    window.location.hash = "#/candidates?boolean=business+analyst*&role=business+analyst";
    const searches = app();
    await screen.findByText(/^Best for business analyst first/);
    fireEvent.click(within(screen.getByRole("columnheader", { name: /^Name/ })).getByRole("button"));
    await waitFor(() => { expect(searches().at(-1)).toMatchObject({ boolean: "business analyst*", sort: "name" }); });
    expect(searches().at(-1)).not.toHaveProperty("role");
  });

  it("a boolean typed there stays newest first: no role is read from it", async () => {
    window.location.hash = "#/candidates?boolean=business+analyst*";
    const searches = app();
    await waitFor(() => { expect(searches()).toEqual([{ limit: 25, skillsMatch: "all", boolean: "business analyst*" }]); });
    await screen.findByText("4 candidates");
    expect(people()[0]).toBe("Farah Aziz");
    expect(screen.queryByRole("columnheader", { name: "Match" })).toBeNull();
  });
});

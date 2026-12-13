// The candidates list's headings sort like a spreadsheet. A column that can be
// dragged to a new place still shows a hand (not the drag cursor) over its
// label, so it reads as something to click; and the Updated date sorts both
// ways, the most recently updated first.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { flipSort } from "../components/search/candidateSearch";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { CandidateList } from "./CandidateList";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.removeItem("hiringplug.candidates.sort");
  document.head.innerHTML = "";
  vi.restoreAllMocks();
});

const summary = {
  id: "cand_01jbz6w0m0k8q9x2r3s4t5v6w7", fullName: "Siti Aisyah", email: null, phone: null, currentTitle: "Accountant",
  currentCompany: null, location: null, workAuthorizationStatus: null, tags: [], updatedAt: "2026-11-01T00:00:00Z",
  availability: null, availabilitySince: null, noticePeriod: null, currentSalary: null, expectedSalary: null, salaryRestricted: false,
  workAuthorizationBasis: null, nationality: null, residenceCountry: null, source: null, industry: null,
};

it("sorts by the Updated date: the newest first, then the oldest first", async () => {
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/candidates") return Promise.resolve(ok({ items: [summary], nextCursor: null }));
    if (path === "/v1/me/preferences") return Promise.resolve(ok({ candidateColumns: ["currentRole", "noticePeriod", "updated"] }));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
    if (path === "/v1/email-templates") return Promise.resolve(ok({ items: [], fields: [] }));
    return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never);
  renderWithClient(<CandidateList />);
  fireEvent.click(await screen.findByRole("button", { name: /^Updated/ }));
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates", { params: { query: { sort: "updated_desc" } } }); });
  expect(screen.getByRole("columnheader", { name: /^Updated/ }).getAttribute("aria-sort")).toBe("descending");
  fireEvent.click(screen.getByRole("button", { name: /^Updated/ }));
  await waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/candidates", { params: { query: { sort: "updated_asc" } } }); });
  expect(screen.getByRole("columnheader", { name: /^Updated/ }).getAttribute("aria-sort")).toBe("ascending");
  const mark = (name: RegExp) => screen.getByRole("columnheader", { name }).querySelector("svg.sort-arrow");
  expect(mark(/^Updated/)?.getAttribute("data-way")).toBe("ascending");
  expect(mark(/^Updated/)?.querySelectorAll("path.lit")).toHaveLength(1);
  expect(mark(/^Notice period/)?.getAttribute("data-way")).toBe("none"); // can be sorted, not sorted now
  // The other headings still start A to Z, shortest or lowest first.
  expect(flipSort("updated_asc", "noticePeriod")).toBe("notice");
  expect(flipSort("newest", "updated")).toBe("updated_desc");
});

it("draws the sort mark big enough to see: two arrows, the list's order lit, the other faded", () => {
  const style = document.createElement("style");
  style.textContent = readFileSync(join(process.cwd(), "src", "styles.css"), "utf8");
  document.head.append(style);
  document.body.innerHTML = `<button class="sort-header"><svg class="sort-arrow"><path></path><path></path></svg></button>
    <button class="sort-header on"><svg class="sort-arrow"><path class="lit"></path><path></path></svg></button>`;
  const [idle, sorted] = [...document.querySelectorAll<SVGElement>(".sort-arrow")];
  if (!idle || !sorted) throw new Error("not rendered");
  expect(getComputedStyle(idle).width).toBe("10px");
  expect(getComputedStyle(idle).height).toBe("16px");
  const opacity = (svg: SVGElement, i: number) => getComputedStyle(svg.querySelectorAll("path")[i] as Element).opacity;
  expect(opacity(idle, 0)).toBe("0.6");
  expect([opacity(sorted, 0), opacity(sorted, 1)]).toEqual(["1", "0.22"]);
});

it("shows a hand over a movable heading's sort label, and the drag cursor around it", () => {
  const style = document.createElement("style");
  style.textContent = ["styles.css", "folders.css"].map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  document.body.innerHTML = `<table><thead><tr><th class="movable"><button type="button" class="sort-header">Notice period</button></th></tr></thead></table>`;
  const th = document.querySelector<HTMLElement>("th.movable");
  const label = document.querySelector<HTMLElement>(".sort-header");
  if (!th || !label) throw new Error("not rendered");
  expect(getComputedStyle(label).cursor).toBe("pointer");
  expect(getComputedStyle(th).cursor).toBe("grab");
});

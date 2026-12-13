import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, RECRUITER, renderWithClient, testFieldSettings, testMe } from "../test-utils";
import { CandidateList } from "./CandidateList";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

const person = (id: string, fullName: string) => ({
  id, fullName, email: null, phone: null, currentTitle: "Accountant", currentCompany: null, location: null, workAuthorizationStatus: null,
  tags: [], updatedAt: "2026-11-01T00:00:00Z", availability: null, availabilitySince: null, noticePeriod: null, currentSalary: null,
  expectedSalary: null, salaryRestricted: false, workAuthorizationBasis: null, nationality: null, residenceCountry: null, source: null, industry: null,
});
const farid = person("cand_01jbz6w0m0k8q9x2r3s4t5v6w1", "Farid Hassan");
const nurul = person("cand_01jbz6w0m0k8q9x2r3s4t5v6w2", "Nurul Huda");
const job = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Finance Manager", companyName: "Maju Foods Bhd" };

function answer(path: string) {
  if (path === "/v1/candidates") return Promise.resolve(ok({ items: [farid, nurul], nextCursor: null }));
  if (path === "/v1/me/preferences") return Promise.resolve(ok({ candidateColumns: null }));
  if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
  if (path === "/v1/me") return Promise.resolve(ok(testMe(RECRUITER)));
  if (path === "/v1/jobs") return Promise.resolve(ok({ items: [job], nextCursor: null }));
  return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
}

describe("Add to a job from the chosen candidates (1.188.0)", () => {
  it("puts the chosen on an open job in one click and says who was on it already", async () => {
    const get = vi.spyOn(api, "GET").mockImplementation(answer as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ added: [farid.id], alreadyOn: [nurul.id], notFound: [] }));
    renderWithClient(<CandidateList canAddToJob />);
    fireEvent.click((await screen.findByText("Farid Hassan")).closest("tr")?.querySelector("td:last-child") as Element);
    fireEvent.click(screen.getByRole("button", { name: "Select all 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 to a job ▾" }));
    const menu = screen.getByRole("group", { name: "Open jobs to add them to" });
    fireEvent.change(within(menu).getByRole("textbox", { name: "Find an open job" }), { target: { value: "finance" } });
    fireEvent.click(await within(menu).findByRole("button", { name: /Finance Manager/ }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(get).toHaveBeenCalledWith("/v1/jobs", { params: { query: { q: "finance", status: "open", limit: 8 } } });
    expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/applications/batch", {
      params: { path: { jobId: job.id } }, body: { candidateIds: [farid.id, nurul.id] },
    });
    expect((await screen.findByText(/Added 1 · 1 was already on it/)).textContent).toContain("Finance Manager");
    expect(screen.queryByRole("group", { name: "Open jobs to add them to" }), "the menu closes").toBeNull();
  });

  it("lets those who may only add to jobs choose rows, and is not offered to those who may not", async () => {
    vi.spyOn(api, "GET").mockImplementation(answer as never);
    renderWithClient(<CandidateList canAddToJob />);
    fireEvent.click((await screen.findByText("Farid Hassan")).closest("tr")?.querySelector("td:last-child") as Element);
    expect(screen.getByText("1 chosen")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 1 to a job ▾" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Email each separately/ }), "no email without emails:send").toBeNull();
    cleanup();
    renderWithClient(<CandidateList canEmail />);
    fireEvent.click((await screen.findByText("Farid Hassan")).closest("tr")?.querySelector("td:last-child") as Element);
    expect(screen.getByText("1 chosen")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /to a job/ })).toBeNull();
  });
});

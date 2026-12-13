import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, testFieldSettings } from "../test-utils";
import { AiSearch } from "./AiSearch";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const job = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w7", title: "Finance Manager", companyName: "Maju Foods Bhd" };
const other = { id: "jo_01jbz6w0m0k8q9x2r3s4t5v6w8", title: "Plant Accountant", companyName: "Maju Foods Bhd" };
const search = {
  id: "tsr_01jbz6w0m0k8q9x2r3s4t5v6w7", status: "done", jd: "Finance Manager", boolean: null, strict: false, considered: 2, sent: 2,
  error: null, summary: null, mustHaves: [], niceToHaves: [], suggestedBoolean: null,
  results: [{ candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w1", name: "Farid Hassan", currentTitle: "Finance Manager", fit: 88, verdict: "strong", reasons: ["Leads a finance team"], gaps: [], round: 1 }],
  createdAt: "2026-12-01T00:00:00Z", finishedAt: "2026-12-01T00:01:00Z", rounds: 1, ranking: 0, left: 0, roundError: null,
};

function serve() {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/talent-searches") return Promise.resolve(ok({ items: [search] }));
    if (path === "/v1/talent-searches/{searchId}") return Promise.resolve(ok(search));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/jobs") return Promise.resolve(ok({ items: [job, other], nextCursor: null }));
    if (path === "/v1/jobs/{jobId}") return Promise.resolve(ok({ ...job, description: "Lead the finance team of a food maker.\nACCA." }));
    return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
  }) as never);
}

describe("AI candidate search from a job (1.188.0)", () => {
  it("fills the search from a job used, and Add puts a result on that job", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/talent-searches" ? search : {}))) as never);
    renderWithClient(<AiSearch canSeeSalary={false} canReadJd={false} canUseJob canAddToJob />);
    fireEvent.change(screen.getByPlaceholderText("Type an open job's title"), { target: { value: "finance" } });
    fireEvent.click(await screen.findByRole("button", { name: /Finance Manager/ }));
    const jd = screen.getByPlaceholderText<HTMLTextAreaElement>(/Responsibilities, requirements/);
    await waitFor(() => { expect(jd.value).toBe("Finance Manager\n\nLead the finance team of a food maker.\nACCA."); });
    fireEvent.click(screen.getByRole("button", { name: "Find candidates" }));
    fireEvent.click(await screen.findByRole("button", { name: "Add Farid Hassan to Finance Manager" }));
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
    expect(post).toHaveBeenLastCalledWith("/v1/jobs/{jobId}/applications", { params: { path: { jobId: job.id } }, body: { candidateId: search.results[0]?.candidateId } });
    expect((await screen.findByText(/Added to/)).textContent).toBe("Added to Finance Manager");
    cleanup();
    renderWithClient(<AiSearch canSeeSalary={false} canReadJd={false} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: search.id } });
    expect(await screen.findByRole("link", { name: "Farid Hassan" })).toBeTruthy();
    expect(screen.queryByPlaceholderText("Type an open job's title"), "not for those who may not read jobs").toBeNull();
    expect(screen.queryByRole("button", { name: /Add/ }), "not for those who may not add to jobs").toBeNull();
  });

  it("adds a shortlist's people to the job its search was started from, never to a job chosen since", async () => {
    const earlier = { ...search, id: "tsr_01jbz6w0m0k8q9x2r3s4t5v6w0", jd: "Plant Accountant", createdAt: "2026-11-20T00:00:00Z" };
    vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { searchId?: string; jobId?: string } } }) => {
      if (path === "/v1/talent-searches") return Promise.resolve(ok({ items: [search, earlier] }));
      if (path === "/v1/talent-searches/{searchId}") return Promise.resolve(ok(init?.params?.path?.searchId === earlier.id ? earlier : search));
      if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
      if (path === "/v1/jobs") return Promise.resolve(ok({ items: [job, other], nextCursor: null }));
      if (path === "/v1/jobs/{jobId}") {
        const used = init?.params?.path?.jobId === other.id ? other : job;
        return Promise.resolve(ok({ ...used, description: `${used.title} for a food maker.` }));
      }
      return Promise.resolve(ok({ tags: [], skills: [], industries: [], specializations: [], certifications: [] }));
    }) as never);
    vi.spyOn(api, "POST").mockResolvedValue(ok(search));
    renderWithClient(<AiSearch canSeeSalary={false} canReadJd={false} canUseJob canAddToJob />);
    fireEvent.change(screen.getByPlaceholderText("Type an open job's title"), { target: { value: "finance" } });
    fireEvent.click(await screen.findByRole("button", { name: /Finance Manager/ }));
    const jd = screen.getByPlaceholderText<HTMLTextAreaElement>(/Responsibilities, requirements/);
    await waitFor(() => { expect(jd.value).toContain("Finance Manager for a food maker."); });
    fireEvent.click(screen.getByRole("button", { name: "Find candidates" }));
    expect(await screen.findByRole("button", { name: "Add Farid Hassan to Finance Manager" })).toBeTruthy();
    // Another job chosen for the next search: this shortlist was ranked for Finance Manager, and still adds to it.
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    fireEvent.change(screen.getByPlaceholderText("Type an open job's title"), { target: { value: "plant" } });
    fireEvent.click(await screen.findByRole("button", { name: /Plant Accountant/ }));
    await waitFor(() => { expect(jd.value).toContain("Plant Accountant for a food maker."); });
    expect(screen.getByRole("button", { name: "Add Farid Hassan to Finance Manager" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Farid Hassan to Plant Accountant" })).toBeNull();
    // An earlier search: which job it was for is not known, so Add asks.
    fireEvent.change(screen.getByRole("combobox", { name: "Earlier searches" }), { target: { value: earlier.id } });
    expect(await screen.findByRole("button", { name: "Add Farid Hassan to a job" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Farid Hassan to Plant Accountant" })).toBeNull();
  });

  it("asks which job when none is used, and says when the person is on it already", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("APPLICATION_EXISTS", "The candidate is already on this job.", {}, 409));
    renderWithClient(<AiSearch canSeeSalary={false} canReadJd={false} canUseJob canAddToJob />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Earlier searches" }), { target: { value: search.id } });
    fireEvent.click(await screen.findByRole("button", { name: "Add Farid Hassan to a job" }));
    const menu = screen.getByRole("group", { name: "Which job to add Farid Hassan to" });
    fireEvent.click(await within(menu).findByRole("button", { name: /Plant Accountant/ }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(post).toHaveBeenCalledWith("/v1/jobs/{jobId}/applications", { params: { path: { jobId: other.id } }, body: { candidateId: search.results[0]?.candidateId } });
    expect((await screen.findByText(/Already on/)).textContent).toBe("Already on Plant Accountant");
    expect(screen.queryByRole("alert"), "not an error").toBeNull();
  });
});

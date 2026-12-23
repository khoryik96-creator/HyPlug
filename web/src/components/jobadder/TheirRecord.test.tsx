import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { CandidateDetail } from "../../pages/CandidateDetail";
import { failure, ok, RECRUITER, renderWithClient, testCandidate, testFieldSettings } from "../../test-utils";
import { TheirJobAdderRecord } from "./TheirRecord";

afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });

const DANA = testCandidate({ firstName: "Dana", lastName: "Lim", fullName: "Dana Lim" });
const record = (id: string, jobadderId: string, fullName: string) => ({ id, jobadderId, fullName, candidateId: DANA.id });

/** The page's reads, and the archive's records of them. */
function serve(records: ReturnType<typeof record>[]) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/candidates/{candidateId}" ? ok(DANA)
    : path === "/v1/settings/fields" ? ok(testFieldSettings())
    : path === "/v1/jobadder/people" ? ok({ items: records, more: false, next: null }) : ok({ items: [] }))) as never);
}

describe("where a candidate's older CVs are", () => {
  it("leads from the CV tab to their JobAdder record", async () => {
    const get = serve([record("jap_1", "1042", "DANA LIM")]);
    renderWithClient(<CandidateDetail id={DANA.id} permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("tab", { name: "CV & files" }));
    const link = await screen.findByRole("link", { name: "DANA LIM (1042)" });
    expect(link.getAttribute("href")).toBe("#/jobadder/jap_1");
    expect(link.closest("p")?.textContent).toBe("From JobAdder. Older CVs, salary and files of notes that did not come along are in their JobAdder record: DANA LIM (1042)");
    expect(get).toHaveBeenCalledWith("/v1/jobadder/people", { params: { query: { candidateId: DANA.id } } });
  });

  it("names each record of someone JobAdder kept twice", async () => {
    serve([record("jap_1", "1042", "Dana Lim"), record("jap_2", "2203", "Dana Lim Siew Ling")]);
    renderWithClient(<TheirJobAdderRecord candidateId={DANA.id} />);
    expect((await screen.findByText(/^From JobAdder\./)).textContent).toMatch(/are in their JobAdder records: Dana Lim \(1042\), Dana Lim Siew Ling \(2203\)$/);
  });

  it("says nothing about someone who did not come from JobAdder, nor when it cannot tell", async () => {
    const get = serve([]);
    const { client } = renderWithClient(<TheirJobAdderRecord candidateId={DANA.id} />);
    await vi.waitFor(() => { expect(get).toHaveBeenCalledTimes(1); });
    expect(document.body.textContent).toBe("");
    get.mockResolvedValue(failure("INTERNAL", "Something went wrong.", {}, 500));
    await client.invalidateQueries();
    expect(document.body.textContent).toBe("");
  });
});

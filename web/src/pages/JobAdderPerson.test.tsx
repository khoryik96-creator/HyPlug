import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { FromJobAdder } from "../components/jobadder/FromJobAdder";
import { failure, ok, renderWithClient } from "../test-utils";
import { JobAdderPerson } from "./JobAdderPerson";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const RECRUITER: Permission[] = ["candidates:read", "candidates:create", "candidates.compensation:read", "notes:read", "documents:read"];

/** A made-up archive person, as the API gives them. */
function aina(over: Partial<Schemas["JobadderPerson"]> = {}): Schemas["JobadderPerson"] {
  return {
    id: "jap_1", jobadderId: "7", fullName: "Aina Rahman", email: "aina@example.test", phone: "+60 12-345 6701",
    currentTitle: "Finance Manager", currentEmployer: "Contoh Foods", lastActiveAt: "2024-03-05T10:00:00Z",
    fields: [{ path: ["firstName"], value: "Aina" }, { path: ["status", "name"], value: "Active  " }],
    record: '{"firstName":"Aina","status":{"name":"Active  "}}',
    compensation: [{ path: ["employment", "current", "salary", "rateHigh"], value: "187654" }], compensationRestricted: false,
    notes: [{ id: "jan_1", jobadderId: "n-1", kind: "Phone call", subject: null, body: "Called about a CFO role.\n  Keep the spacing.", author: "Siti", notedAt: "2023-02-01T03:00:00Z" }],
    notesRestricted: false,
    files: [
      { id: "jaf_1", fileName: "Aina Rahman CV.pdf", contentType: "application/pdf", sizeBytes: 20480, kind: "Resume", noteId: null, importedAt: "2026-12-01T00:00:00Z" },
      { id: "jaf_2", fileName: "call summary.txt", contentType: "text/plain", sizeBytes: 100, kind: null, noteId: "jan_1", importedAt: "2026-12-01T00:00:00Z" },
    ],
    filesRestricted: false, candidateId: null, broughtAt: null, importedAt: "2026-12-01T00:00:00Z",
    inHyplug: null, alsoInJobadder: [],
    ...over,
  };
}

function serve(person: Schemas["JobadderPerson"]) {
  return vi.spyOn(api, "GET").mockResolvedValue(ok(person));
}

describe("a JobAdder archive page", () => {
  it("shows the record as extracted, badged, read-only, with their pay, notes and files", async () => {
    serve(aina());
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect(await screen.findByRole("heading", { name: /Aina Rahman/ })).toBeTruthy();
    expect(screen.getByText("From JobAdder · last active 2024")).toBeTruthy();
    expect(screen.getByText(/nothing here can be changed/)).toBeTruthy();
    const record = screen.getByRole("region", { name: "Their record" });
    expect(within(record).getByText("status › name")).toBeTruthy();
    expect(within(record).getByText("Active", { exact: false }).textContent).toBe("Active  ");
    expect(within(screen.getByRole("region", { name: "Salary" })).getByText("187654")).toBeTruthy();
    const notes = screen.getByRole("region", { name: "Notes" });
    expect(within(notes).getByText(/Called about a CFO role/).textContent).toBe("Called about a CFO role.\n  Keep the spacing.");
    expect(within(notes).getByRole("button", { name: "call summary.txt" })).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Files" })).getByRole("button", { name: "Aina Rahman CV.pdf" })).toBeTruthy();
  });

  it("hides pay from a role that does not see salaries, and offers no Bring into HyPlug to one that cannot add candidates", async () => {
    serve(aina({ compensation: null, compensationRestricted: true }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={["candidates:read", "notes:read", "documents:read"]} />);
    const salary = await screen.findByRole("region", { name: "Salary" });
    expect(within(salary).getByText("Hidden: your role does not see salaries.")).toBeTruthy();
    expect(screen.queryByText("187654")).toBeNull();
    expect(screen.queryByRole("button", { name: "Bring into HyPlug" })).toBeNull();
  });

  it("brings them into HyPlug and says what it did, with a link to the candidate", async () => {
    // The page is read again once they are brought in: what was done stays said.
    vi.spyOn(api, "GET").mockResolvedValueOnce(ok(aina())).mockResolvedValue(ok(aina({ candidateId: "cand_9", broughtAt: "2026-12-10T00:00:00Z" })));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidateId: "cand_9", joined: true, by: "email", filled: ["phone"], notesAdded: 1, filesAdded: 1, filesLeft: 1, alsoBrought: 0 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Bring into HyPlug" }));
    const said = await screen.findByRole("status");
    expect(said.textContent).toContain("They were in HyPlug already (the same email): joined to that candidate, filling in phone. 1 note and 1 CV brought in. 1 file stays on this page.");
    expect(within(said).getByRole("link", { name: "Open Aina Rahman in HyPlug" }).getAttribute("href")).toBe("#/candidates/cand_9");
    expect(post).toHaveBeenCalledWith("/v1/jobadder/people/{personId}/bring", { params: { path: { personId: "jap_1" } } });
    await vi.waitFor(() => { expect(api.GET).toHaveBeenCalledTimes(2); });
    await new Promise((r) => { setTimeout(r, 0); });
    expect(screen.getByRole("status").textContent).toContain("joined to that candidate, filling in phone. 1 note and 1 CV brought in.");
  });

  it("says who already has their email when someone who may not change candidates brings them in", async () => {
    serve(aina());
    vi.spyOn(api, "POST").mockResolvedValue(failure("CANDIDATE_DUPLICATE_EMAIL", "Another candidate (Aina R.) already has this email.", undefined, 409));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Bring into HyPlug" }));
    expect(await screen.findByText(/already has this email/)).toBeTruthy();
  });

  it("says who they are in HyPlug already, and the other records JobAdder kept of them", async () => {
    serve(aina({
      inHyplug: { candidateId: "cand_4", candidateName: "Nurul Aina Rahman", by: "email", possible: false },
      alsoInJobadder: [{ id: "jap_2", jobadderId: "8", fullName: "Aina binti Rahman", by: "phone", candidateId: null }],
    }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect((await screen.findByText(/Already in HyPlug \(same email\)/)).textContent).toBe("Already in HyPlug (same email): Nurul Aina Rahman");
    expect(screen.getByRole("link", { name: "Nurul Aina Rahman" }).getAttribute("href")).toBe("#/candidates/cand_4");
    const also = screen.getByRole("region", { name: "Also in JobAdder" });
    expect(within(also).getByRole("link", { name: "Aina binti Rahman" }).getAttribute("href")).toBe("#/jobadder/jap_2");
    expect(within(also).getByText("candidate 8 · same phone and name")).toBeTruthy();
  });

  it("says a possible match plainly, and that their other records came in with them", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(aina({ inHyplug: { candidateId: "cand_5", candidateName: "Siti Aminah", by: "phone", possible: true } })));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ candidateId: "cand_9", joined: false, by: null, filled: [], notesAdded: 3, filesAdded: 2, filesLeft: 0, alsoBrought: 1 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect(await screen.findByText(/Possible match \(same phone, another name\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bring into HyPlug" }));
    expect((await screen.findByRole("status")).textContent).toContain("Added as a new candidate. 3 notes and 2 CVs brought in. Their 1 other JobAdder record came in with them, as the same candidate.");
  });

  it("links to the candidate once they were brought in", async () => {
    serve(aina({ candidateId: "cand_9", broughtAt: "2026-12-10T00:00:00Z" }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect((await screen.findByRole("link", { name: "Open Aina Rahman in HyPlug" })).getAttribute("href")).toBe("#/candidates/cand_9");
    expect(screen.getByText(/Brought into HyPlug on 10 Dec 2026/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring into HyPlug" })).toBeNull();
  });
});

describe("archive people under a candidate search", () => {
  it("lists those who match, badged, and nothing when none do", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ more: false, items: [{ id: "jap_1", jobadderId: "7", fullName: "Aina Rahman",
      email: null, phone: "+60 12-345 6701", currentTitle: "Finance Manager", currentEmployer: null, lastActiveAt: "2019-06-01T00:00:00Z",
      inHyplug: { candidateId: "cand_4", candidateName: "Aina R.", by: "linkedin", possible: false }, alsoInJobadder: 2 }], next: null }));
    renderWithClient(<FromJobAdder q="aina" />);
    const section = await screen.findByRole("region", { name: "From JobAdder" });
    expect(within(section).getByRole("link", { name: "Aina Rahman" }).getAttribute("href")).toBe("#/jobadder/jap_1");
    expect(within(section).getByText("From JobAdder · last active 2019")).toBeTruthy();
    expect(within(section).getByText(/Already in HyPlug \(same LinkedIn profile\)/)).toBeTruthy();
    expect(within(section).getByText("Also in JobAdder ×2")).toBeTruthy();
    expect(within(section).getByRole("link", { name: "Open the JobAdder archive" }).getAttribute("href")).toBe("#/jobadder?q=aina");
    expect(get).toHaveBeenCalledWith("/v1/jobadder/people", { params: { query: { q: "aina", limit: 10 } } });
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(ok({ more: false, items: [], next: null }));
    const { client } = renderWithClient(<FromJobAdder q="nobody" />);
    await vi.waitFor(() => { expect(client.isFetching()).toBe(0); });
    expect(screen.queryByRole("region", { name: "From JobAdder" })).toBeNull();
  });
});

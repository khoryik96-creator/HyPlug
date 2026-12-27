import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { FromJobAdder } from "../components/jobadder/FromJobAdder";
import { failure, ok, renderWithClient } from "../test-utils";
import { JobAdderPerson } from "./JobAdderPerson";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const RECRUITER: Permission[] = ["candidates:read", "candidates:create", "candidates.compensation:read", "notes:read", "documents:read", "pipeline:read"];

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
    filesRestricted: false, applications: [], applicationsRestricted: false, candidateId: null, broughtAt: null, importedAt: "2026-12-01T00:00:00Z",
    inHyplug: null, alsoInJobadder: [],
    ...over,
  };
}

const NOT_READ: Schemas["JobadderPersonCvCheck"] = { status: "not_read", fileName: null, readAt: null, error: null, reader: null, fixes: [] };

/** The archive page's calls: the person, then what their résumé said (the CV check, 1.206.0). */
function serve(person: Schemas["JobadderPerson"], check = NOT_READ) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(ok(path.endsWith("/cv-check") ? check : person))) as never);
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

  it("lists the jobs they were on, in JobAdder's words, with the job here once it is live", async () => {
    const none = { company: null, jobReference: null, status: null, source: null, addedAt: null, updatedAt: null, jobId: null, onJob: false };
    serve(aina({ applications: [
      { ...none, id: "jar_1", jobadderId: "31", jobTitle: "Finance Manager", company: "Contoh Foods", status: "Client Interview 1", source: "LinkedIn", jobReference: "FM-1",
        addedAt: "2024-02-01T03:00:00Z", updatedAt: "2024-03-05T03:00:00Z", jobId: "jo_1", onJob: true },
      { ...none, id: "jar_2", jobadderId: "32", jobTitle: null, status: "Applied", addedAt: "2023-02-01T03:00:00Z", updatedAt: "2023-02-01T03:00:00Z" },
    ] }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    const jobs = within(await screen.findByRole("region", { name: "Jobs" }));
    expect(jobs.getByRole("heading").textContent).toBe("Jobs they were on (2)");
    expect(jobs.getByRole("link", { name: "Finance Manager" }).getAttribute("href")).toBe("#/jobs/jo_1");
    expect(jobs.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Finance Manager · Contoh FoodsClient Interview 1On this job in HyPlugAdded 1 Feb 2024 · last changed 5 Mar 2024 · source: LinkedIn · reference FM-1",
      "A job with no titleAppliedAdded 1 Feb 2023"]);
  });

  it("says when they were on no job, or the user may not see it", async () => {
    serve(aina());
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect(await screen.findByText("On no job in JobAdder.")).toBeTruthy();
    cleanup();
    serve(aina({ applicationsRestricted: true }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect(await screen.findByText("Hidden: your role does not see who is on which job.")).toBeTruthy();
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
    let pages = 0;
    vi.spyOn(api, "GET").mockImplementation(((path: string) => {
      if (path.endsWith("/cv-check")) return Promise.resolve(ok(NOT_READ));
      pages++;
      return Promise.resolve(ok(pages === 1 ? aina() : aina({ candidateId: "cand_9", broughtAt: "2026-12-10T00:00:00Z" })));
    }) as never);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ candidateId: "cand_9", joined: true, by: "email", filled: ["phone"], notesAdded: 1, filesAdded: 1, filesLeft: 1, alsoBrought: 0, applications: 0 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    fireEvent.click(await screen.findByRole("button", { name: "Bring into HyPlug" }));
    const said = await screen.findByRole("status");
    expect(said.textContent).toContain("They were in HyPlug already (the same email): joined to that candidate, filling in phone. 1 note and 1 CV brought in. 1 file stays on this page.");
    expect(within(said).getByRole("link", { name: "Open Aina Rahman in HyPlug" }).getAttribute("href")).toBe("#/candidates/cand_9");
    expect(post).toHaveBeenCalledWith("/v1/jobadder/people/{personId}/bring", { params: { path: { personId: "jap_1" } } });
    await vi.waitFor(() => { expect(pages).toBe(2); });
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
    serve(aina({ inHyplug: { candidateId: "cand_5", candidateName: "Siti Aminah", by: "phone", possible: true } }));
    vi.spyOn(api, "POST").mockResolvedValue(ok({ candidateId: "cand_9", joined: false, by: null, filled: [], notesAdded: 3, filesAdded: 2, filesLeft: 0, alsoBrought: 1, applications: 2 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect(await screen.findByText(/Possible match \(same phone, another name\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Bring into HyPlug" }));
    expect((await screen.findByRole("status")).textContent).toContain("Added as a new candidate. 3 notes and 2 CVs brought in. Their 1 other JobAdder record came in with them, as the same candidate.");
  });

  it("says so too of someone with their email and another name", async () => {
    serve(aina({ inHyplug: { candidateId: "cand_5", candidateName: "Mei Tan", by: "email", possible: true } }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect((await screen.findByText(/^Possible match/)).textContent).toBe("Possible match (same email, another name): Mei Tan");
  });

  it("links to the candidate once they were brought in", async () => {
    serve(aina({ candidateId: "cand_9", broughtAt: "2026-12-10T00:00:00Z" }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    expect((await screen.findByRole("link", { name: "Open Aina Rahman in HyPlug" })).getAttribute("href")).toBe("#/candidates/cand_9");
    expect(screen.getByText(/Brought into HyPlug on 10 Dec 2026/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bring into HyPlug" })).toBeNull();
  });
});

describe("what their CV says, on an archive page (1.206.0)", () => {
  const READ: Schemas["JobadderPersonCvCheck"] = { status: "read", fileName: "Resume.txt", readAt: "2026-12-14T00:00:00Z", error: null, reader: "rules@16",
    fixes: [
      { personId: "jap_1", jobadderName: "Resume", field: "name", kind: "fix", reason: "junk", jobadderValue: "Resume", cvValue: "Nurul Huda binti Azman", state: "accepted", decidedAt: null },
      { personId: "jap_1", jobadderName: "Resume", field: "title", kind: "fix", reason: "empty", jobadderValue: null, cvValue: "Senior Accountant", state: "skipped", decidedAt: "2026-12-14T01:00:00Z" },
    ] };

  it("shows JobAdder's values beside the CV's and lets an owner undo or accept a fix", async () => {
    serve(aina({ fullName: "Resume" }), READ);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ changed: 1 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={[...RECRUITER, "jobadder.cv_check:manage"]} />);
    const panel = await screen.findByRole("region", { name: "From their CV" });
    expect(await within(panel).findByText("Read from their résumé (Resume.txt) on 14 Dec 2026.", { exact: false })).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Archive CV check" }).getAttribute("href")).toBe("#/jobadder/cv-check");
    const name = within(panel).getByRole("row", { name: /Name/ });
    expect(name.textContent).toContain("Nurul Huda binti Azman");
    expect(name.textContent).toContain("Will be fixed from the CV");
    expect(screen.getByText(/Will be brought into HyPlug as/).textContent).toBe("Will be brought into HyPlug as Nurul Huda binti Azman, the name on their CV");
    expect(within(panel).getByRole("row", { name: /Job title/ }).textContent).toContain("JobAdder's kept");
    fireEvent.click(within(name).getByRole("button", { name: "Undo" }));
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalledWith("/v1/jobadder/cv-check/decide", { body: { field: "name", kind: "fix", state: "accepted", accept: false, personIds: ["jap_1"] } });
    });
    fireEvent.click(within(within(panel).getByRole("row", { name: /Job title/ })).getByRole("button", { name: "Accept" }));
    await vi.waitFor(() => { expect(post).toHaveBeenCalledTimes(2); });
  });

  it("reads the person again after a decision: who they are in HyPlug goes by what their CV fixed (1.206.2)", async () => {
    const get = serve(aina({ fullName: "Resume" }), READ);
    vi.spyOn(api, "POST").mockResolvedValue(ok({ changed: 1 }));
    renderWithClient(<JobAdderPerson id="jap_1" permissions={[...RECRUITER, "jobadder.cv_check:manage"]} />);
    const panel = await screen.findByRole("region", { name: "From their CV" });
    const people = () => get.mock.calls.filter((c) => c[0] === "/v1/jobadder/people/{personId}").length;
    const before = people();
    fireEvent.click(within(await within(panel).findByRole("row", { name: /Name/ })).getByRole("button", { name: "Undo" }));
    await vi.waitFor(() => { expect(people()).toBeGreaterThan(before); });
  });

  it("offers no buttons to a recruiter, and nothing to a role that does not open files", async () => {
    serve(aina(), READ);
    renderWithClient(<JobAdderPerson id="jap_1" permissions={RECRUITER} />);
    const panel = await screen.findByRole("region", { name: "From their CV" });
    await within(panel).findByText("Nurul Huda binti Azman");
    expect(within(panel).queryByRole("button")).toBeNull();
    expect(within(panel).queryByRole("link")).toBeNull();
    cleanup();
    serve(aina({ filesRestricted: true, files: [] }), READ);
    renderWithClient(<JobAdderPerson id="jap_1" permissions={["candidates:read"]} />);
    await screen.findByRole("heading", { name: /Aina Rahman/ });
    expect(screen.queryByRole("region", { name: "From their CV" })).toBeNull();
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

  it("shows JobAdder's name beside their CV's, and opens someone brought in as the candidate", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ more: false, items: [{ id: "jap_2", jobadderId: "31", fullName: "Nurul Huda binti Azman", jobadderName: "Resume",
      candidateId: "cand_7", email: null, phone: null, currentTitle: null, currentEmployer: null, lastActiveAt: null,
      inHyplug: { candidateId: "cand_7", candidateName: "Nurul Huda binti Azman", by: "email", possible: false }, alsoInJobadder: 0 }], next: null }));
    renderWithClient(<FromJobAdder q="resume" />);
    const section = await screen.findByRole("region", { name: "From JobAdder" });
    expect(within(section).getByRole("link", { name: "Nurul Huda binti Azman" }).getAttribute("href")).toBe("#/candidates/cand_7");
    expect(within(section).getByText("In HyPlug")).toBeTruthy();
    expect(within(section).getByText("JobAdder: Resume")).toBeTruthy();
  });
});

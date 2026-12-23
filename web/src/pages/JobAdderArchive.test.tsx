import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../api/client";
import { failure, ok, RECRUITER, renderWithClient } from "../test-utils";
import { plan } from "../components/jobadder/bringEveryoneFixtures";
import { BringMany } from "../components/jobadder/BringMany";
import { resolve } from "../routes";
import { JobAdderArchive } from "./JobAdderArchive";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** A made-up archive person, as the list gives them. */
function person(id: string, fullName: string, over: Partial<Schemas["JobadderPersonFound"]> = {}): Schemas["JobadderPersonFound"] {
  return { id, jobadderId: id.slice(4), fullName, email: null, phone: null, currentTitle: null, currentEmployer: null,
    lastActiveAt: "2024-03-05T10:00:00Z", inHyplug: null, alsoInJobadder: 0, ...over };
}

const NURUL = person("jap_1", "Nurul Aina Rahman", { email: "nurul@example.test", inHyplug: { candidateId: "cand_4", candidateName: "Nurul Aina", by: "email", possible: false } });
const HAFIZ = person("jap_2", "Hafiz Ismail", { phone: "+60 12-345 6702", inHyplug: { candidateId: "cand_5", candidateName: "Hafiz Osman", by: "phone", possible: true }, alsoInJobadder: 1 });
const MEI = person("jap_3", "Tan Mei Ling", { currentTitle: "Barista", currentEmployer: "Kopi Hub Sdn Bhd" });

type Batch = Schemas["JobadderBringBatch"];
const batch = (over: Partial<Batch>): Batch => ({ id: "jab_1", status: "running", total: 2, made: 0, joined: 0, refused: 0, results: [], error: null, ...over });

/** Answers the list (first page, then the next) and the batch as it goes. */
function serve(batches: Batch[] = []) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { query?: { after?: number } } }) => {
    if (path === "/v1/jobadder/bring-batches/{batchId}") return Promise.resolve(ok(batches.length > 1 ? batches.shift() : batches[0]));
    const after = init.params.query?.after ?? 0;
    return Promise.resolve(ok(after === 0 ? { items: [NURUL, HAFIZ], more: true, next: 2 } : { items: [MEI], more: false, next: null }));
  }) as never);
}

describe("the JobAdder archive list", () => {
  it("says who is in HyPlug already or may be, filters, and shows more", async () => {
    const get = serve();
    renderWithClient(<JobAdderArchive canBring />);
    const list = await screen.findByRole("list", { name: "Archive people" });
    expect(screen.getByText("Bringing people over uses no paid AI: HyPlug's free rules read their CVs.")).toBeTruthy();
    expect(within(list).getByText("Already in HyPlug (same email):", { exact: false })).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Nurul Aina" }).getAttribute("href")).toBe("#/candidates/cand_4");
    expect(within(list).getByText("Possible match (same phone, another name):", { exact: false })).toBeTruthy();
    expect(within(list).getByText("Also in JobAdder ×1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("link", { name: "Tan Mei Ling" })).toBeTruthy();
    expect(screen.getByText(/Barista · Kopi Hub Sdn Bhd/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith("/v1/jobadder/people", { params: { query: { q: "", show: "all", after: 2, limit: 50 } } });
    fireEvent.click(screen.getByRole("button", { name: "Not in HyPlug yet" }));
    await vi.waitFor(() => { expect(get).toHaveBeenCalledWith("/v1/jobadder/people", { params: { query: { q: "", show: "new", after: 0, limit: 50 } } }); });
  });

  it("brings the ones ticked into HyPlug and says what it did, with why some were refused", async () => {
    serve([batch({}), batch({ status: "done", made: 1, refused: 1, results: [
      { personId: "jap_1", fullName: "Nurul Aina Rahman", outcome: "refused", candidateId: null, message: "Another candidate already has this email." },
      { personId: "jap_2", fullName: "Hafiz Ismail", outcome: "made", candidateId: "cand_7", message: null },
    ] })]);
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(batch({})));
    renderWithClient(<JobAdderArchive canBring />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Select Nurul Aina Rahman" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Hafiz Ismail" }));
    fireEvent.click(screen.getByRole("button", { name: "Bring in selected (2)" }));
    await vi.waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/jobadder/bring-batches", { body: { personIds: ["jap_1", "jap_2"] } }); });
    const said = await screen.findByText(/Done: 1 made as new candidates, 0 joined to candidates already in HyPlug, 1 refused\./, {}, { timeout: 5000 });
    expect(said).toBeTruthy();
    const refused = screen.getByRole("list", { name: "Refused" });
    expect(refused.textContent).toBe("Nurul Aina Rahman: Another candidate already has this email.");
    expect(within(screen.getByRole("status")).getByRole("link", { name: "Hafiz Ismail" }).getAttribute("href")).toBe("#/candidates/cand_7");
  });

  it("brings in everyone the search and filter find, and says when there is no one", async () => {
    serve();
    const post = vi.spyOn(api, "POST").mockResolvedValue(failure("JOBADDER_NOTHING_TO_BRING", "No one here is left to bring in.", undefined, 422));
    renderWithClient(<JobAdderArchive canBring />);
    fireEvent.click(await screen.findByRole("button", { name: "Possible match" }));
    fireEvent.click(screen.getByRole("button", { name: "Bring in all matching (up to 200)" }));
    await vi.waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/jobadder/bring-batches", { body: { matching: { q: "", show: "possible" } } }); });
    expect(await screen.findByText("No one here is left to bring in.")).toBeTruthy();
  });

  it("offers no bringing in to a role that cannot add candidates", async () => {
    serve();
    renderWithClient(<JobAdderArchive canBring={false} />);
    expect(await screen.findByRole("link", { name: "Nurul Aina Rahman" })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Bring in/ })).toBeNull();
  });
});

describe("a filter that finds no one in the part of the archive read", () => {
  it("offers to read on", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [], more: true, next: 2000 }));
    renderWithClient(<JobAdderArchive canBring={false} />);
    expect(await screen.findByText("None yet among those read: show more to read on.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Show more" })).toBeTruthy();
  });
});

describe("names their CV fixed (1.206.0)", () => {
  it("shows the CV's name with JobAdder's beside it, and someone brought in as the candidate, not to tick", async () => {
    const renamed = person("jap_4", "Nurul Huda binti Azman", { jobadderName: "Resume" });
    const brought = person("jap_5", "Priya a/p Subramaniam", { jobadderName: "Priya", candidateId: "cand_8",
      inHyplug: { candidateId: "cand_8", candidateName: "Priya a/p Subramaniam", by: "email", possible: false } });
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [renamed, brought], more: false, next: null }));
    renderWithClient(<JobAdderArchive canBring />);
    const list = await screen.findByRole("list", { name: "Archive people" });
    expect(within(list).getByRole("link", { name: "Nurul Huda binti Azman" }).getAttribute("href")).toBe("#/jobadder/jap_4");
    expect(within(list).getByText("JobAdder: Resume")).toBeTruthy();
    expect(within(list).getByRole("link", { name: "Priya a/p Subramaniam" }).getAttribute("href")).toBe("#/candidates/cand_8");
    expect(within(list).getByText("In HyPlug")).toBeTruthy();
    expect(within(list).queryByRole("checkbox", { name: "Select Priya a/p Subramaniam" })).toBeNull();
    expect(within(list).getByRole("checkbox", { name: "Select Nurul Huda binti Azman" })).toBeTruthy();
  });
});

describe("more ticked than one bring-in takes (1.206.2)", () => {
  it("says to untick some, instead of sending them to be refused", () => {
    const post = vi.spyOn(api, "POST");
    const ticked = Array.from({ length: 203 }, (_, i) => `jap_${String(i)}`);
    renderWithClient(<BringMany selected={ticked} q="" show="all" onStarted={() => undefined} />);
    const bring = screen.getByRole("button", { name: "Bring in selected (203)" });
    expect((bring as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toBe("At most 200 at once: untick 3.");
    fireEvent.click(bring);
    expect(post).not.toHaveBeenCalled();
  });
});

describe("Bring in everyone (1.261.0)", () => {
  const all = (permissions: Permission[]) => {
    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/jobadder/bring-all" ? { run: null } : path === "/v1/jobadder/bring-all/plan" ? plan() : { items: [NURUL], more: false, next: null }))) as never);
    renderWithClient(<>{resolve("#/jobadder", permissions).route.render({ permissions } as never)}</>);
    return get;
  };

  it("is offered to owners and admins, apart from the two buttons of 200", async () => {
    all([...RECRUITER, "jobadder.bring_all:manage"]);
    const offer = await screen.findByRole("button", { name: "Bring in everyone (5,995)" });
    expect(within(screen.getByRole("region", { name: "Bring in everyone" })).getAllByRole("button")).toEqual([offer]);
    expect(screen.getByRole("button", { name: "Bring in all matching (up to 200)" })).toBeTruthy();
  });

  it("is not shown to anyone else, and their browser never asks about it", async () => {
    const get = all(RECRUITER);
    expect(await screen.findByRole("link", { name: "Nurul Aina Rahman" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Bring in all matching (up to 200)" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Bring in everyone" })).toBeNull();
    expect(get.mock.calls.filter((c) => String(c[0]).includes("bring-all"))).toEqual([]);
  });
});

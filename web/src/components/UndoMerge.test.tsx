import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type ActivityEntry, type Schemas } from "../api/client";
import { CandidateMerges } from "../pages/CandidateMerges";
import { describe as sentence } from "./activityText";
import { failure, ok, renderWithClient } from "../test-utils";
import { Timeline } from "./Timeline";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const keptId = "cand_01jbz6w0m0k8q9x2r3s4t5v6w7";
const merge: Schemas["CandidateMergeRecord"] = {
  id: "cmg_1", keptId, keptName: "Farid Hassan", duplicateId: "cand_dup", duplicateName: "Farid Hasan",
  mergedByName: "Aina", mergedAt: "2026-12-10T09:00:00Z", undoUntil: "2027-01-09T09:00:00Z",
};
const merged: ActivityEntry = {
  id: "aud_1", action: "candidate.merged", actorName: "Aina", at: "2026-12-10T09:00:00Z",
  changes: { duplicateId: "cand_dup", duplicateName: "Farid Hasan", filled: ["email"], mergeId: "cmg_1" },
};
const undone: ActivityEntry = { id: "aud_2", action: "candidate.merge_undone", actorName: "Aina", at: "2026-12-11T09:00:00Z", changes: { duplicateId: "cand_dup", mergeId: "cmg_1" } };

function mockReads(activity: ActivityEntry[], merges: Schemas["CandidateMergeRecord"][]) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path === "/v1/notes" ? ok({ items: [], hiddenSensitive: 0 })
      : path === "/v1/candidate-merges" ? ok({ items: merges })
        : ok({ items: path === "/v1/activity" ? activity : [] }))) as never);
}

it("says what undoing a merge, and the purge after 30 days, did, by ids only", () => {
  expect(sentence(undone)).toBe("undid a merge: the duplicate merged in is back, with their own CVs, notes and jobs");
  expect(sentence({ ...undone, action: "candidate.unmerged", changes: { keptId, mergeId: "cmg_1" } })).toBe("undid this record's merge into another one: it is back");
  expect(sentence({ ...undone, action: "candidate.merge_purged", changes: { keptId, mergeId: "cmg_1" } })).toContain("deleted this merged duplicate for good");
  expect(sentence({ ...undone, action: "candidate.not_duplicate", changes: { otherId: "cand_x" } })).toBe("said this is not the same person as a possible duplicate");
});

it("offers Undo merge on the kept candidate's history while it can be undone", async () => {
  const get = mockReads([merged], [merge]);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ keptId, duplicateId: "cand_dup" }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<Timeline subjectType="candidate" subjectId={keptId} permissions={["notes:read", "notes.activity:read", "candidates:merge"]} />);
  const line = (await screen.findByText(/merged in a duplicate record \(Farid Hasan\)/)).closest("li") as HTMLElement;
  fireEvent.click(await within(line).findByRole("button", { name: "Undo merge" }));
  expect(get).toHaveBeenCalledWith("/v1/candidate-merges", { params: { query: { candidateId: keptId } } });
  expect(confirm.mock.calls[0]?.[0]).toBe("Undo the merge of Farid Hasan into Farid Hassan? Farid Hasan comes back with their own CVs, notes, jobs and links, and what the merge filled in on Farid Hassan is emptied again.");
  await vi.waitFor(() => { expect(post).toHaveBeenCalled(); });
  expect(post.mock.calls[0]).toEqual(["/v1/candidate-merges/{mergeId}/undo", { params: { path: { mergeId: "cmg_1" } } }]);
});

it("offers no Undo merge once its 30 days are over, or without the right to merge; links to the duplicate once undone", async () => {
  mockReads([merged, undone], []);
  renderWithClient(<Timeline subjectType="candidate" subjectId={keptId} permissions={["notes:read", "notes.activity:read", "candidates:merge"]} />);
  const line = (await screen.findByText(/undid a merge/)).closest("li") as HTMLElement;
  expect(within(line).getByRole("link", { name: "Open them" }).getAttribute("href")).toBe("#/candidates/cand_dup");
  expect(screen.queryByRole("button", { name: "Undo merge" })).toBeNull();
  cleanup();
  vi.restoreAllMocks();
  const get = mockReads([merged], [merge]);
  renderWithClient(<Timeline subjectType="candidate" subjectId={keptId} permissions={["notes:read", "notes.activity:read"]} />);
  await screen.findByText(/merged in a duplicate record/);
  expect(screen.queryByRole("button", { name: "Undo merge" })).toBeNull();
  expect(get.mock.calls.some((c) => c[0] === "/v1/candidate-merges")).toBe(false);
});

it("lists the merges of the last 30 days in Settings, and undoes one", async () => {
  vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: [merge] })).mockResolvedValue(ok({ items: [] }));
  vi.spyOn(api, "POST").mockResolvedValue(ok({ keptId, duplicateId: "cand_dup" }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<CandidateMerges />);
  const row = (await screen.findByText("Farid Hasan")).closest("li") as HTMLElement;
  expect(within(row).getByRole("link", { name: "Farid Hassan" }).getAttribute("href")).toBe(`#/candidates/${keptId}`);
  expect(row.textContent).toContain("By Aina on 10 Dec 2026 · can be undone until 9 Jan 2027");
  fireEvent.click(within(row).getByRole("button", { name: "Undo merge" }));
  const back = await screen.findByRole("status");
  expect(within(back).getByRole("link", { name: "Farid Hasan" }).getAttribute("href")).toBe("#/candidates/cand_dup");
  expect(await screen.findByText("No merges in the last 30 days.")).toBeTruthy();
});

it("says why an undo was refused, and changes nothing", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [merge] }));
  vi.spyOn(api, "POST").mockResolvedValue(failure("CANDIDATE_MERGE_CHANGED", "This merge cannot be undone: since the merge, a note that moved was deleted. Nothing was changed.", undefined, 409));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<CandidateMerges />);
  fireEvent.click(await screen.findByRole("button", { name: "Undo merge" }));
  expect(await screen.findByText(/a note that moved was deleted/)).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
});

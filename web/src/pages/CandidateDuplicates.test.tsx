import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testCandidate } from "../test-utils";
import { CandidateDuplicates } from "./CandidateDuplicates";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Side = Schemas["CandidateDuplicateSide"];
const side = (o: Partial<Side>): Side => ({
  id: "cand_a", fullName: "Nurul Huda", version: 2, email: null, altEmail: null, phone: null, altPhone: null, linkedinUrl: null,
  currentTitle: null, currentCompany: null, location: null, createdAt: "2026-11-01T00:00:00Z", ...o,
});
const nurul = side({ id: "cand_a", fullName: "Nurul Huda", phone: "+60132223333", currentTitle: "Accountant", currentCompany: "Maju Foods Bhd" });
const farid = side({ id: "cand_b", fullName: "Farid Hassan", version: 5, phone: "+60 13-222 3333", email: "farid@example.com", createdAt: "2026-12-01T00:00:00Z" });
const phonePair: Schemas["CandidateDuplicatePair"] = { a: nurul, b: farid, reasons: ["same_phone"], via: "add_candidate" };
const meiPair: Schemas["CandidateDuplicatePair"] = {
  a: side({ id: "cand_c", fullName: "Mei Tan", email: "mei.tan@example.com" }), b: side({ id: "cand_d", fullName: "mei TAN", email: "mei@example.org" }),
  reasons: ["same_name", "similar_name"], via: null,
};

it("shows each pair side by side with why, marking what matches", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [phonePair, meiPair] }));
  renderWithClient(<CandidateDuplicates />);
  const pairs = await screen.findAllByRole("listitem");
  expect(get.mock.calls[0]?.[0]).toBe("/v1/candidates/duplicates");
  const first = (pairs[0] as HTMLElement);
  expect(within(first).getByText("same phone")).toBeTruthy();
  expect(within(first).getByText("Flagged when Farid Hassan was added with Add candidate")).toBeTruthy();
  expect(within(first).getByRole("link", { name: "Nurul Huda" }).getAttribute("href")).toBe("#/candidates/cand_a");
  expect(within(first).getByText("Accountant · Maju Foods Bhd")).toBeTruthy();
  // The same number written two ways is marked the same on both sides; the email only one has is not.
  expect(within(first).getAllByText("(the same)")).toHaveLength(2);
  expect(within(first).getByText("+60 13-222 3333").className).toContain("dupe-same");
  expect(within(first).getByText("farid@example.com").className).not.toContain("dupe-same");
  expect(within((pairs[1] as HTMLElement)).getByText("same name, similar name")).toBeTruthy();
  expect(within((pairs[1] as HTMLElement)).getByRole("link", { name: "Mei Tan" }).className).toContain("dupe-same");
});

// Brought in from the archive without the email someone else here has (1.262.0): their own side shows none.
it("says the email is JobAdder's when it is why someone from the archive is on the list", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [{ a: side({ id: "cand_e", fullName: "Mei Tan", email: "family@example.test" }),
    b: side({ id: "cand_f", fullName: "Arif Rahman" }), reasons: ["same_email"], via: "jobadder" }] }));
  renderWithClient(<CandidateDuplicates />);
  expect(await screen.findByText("same email in JobAdder")).toBeTruthy();
  expect(screen.getByText("Flagged when Arif Rahman was added from the JobAdder archive")).toBeTruthy();
});

it("says when there are none", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
  renderWithClient(<CandidateDuplicates />);
  expect(await screen.findByText("No possible duplicates among your candidates.")).toBeTruthy();
});

it("remembers Not the same person: the pair leaves the list", async () => {
  const get = vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: [phonePair, meiPair] })).mockResolvedValue(ok({ items: [meiPair] }));
  const post = vi.spyOn(api, "POST").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
  renderWithClient(<CandidateDuplicates />);
  const first = (await screen.findAllByRole("listitem"))[0] as HTMLElement;
  fireEvent.click(within(first).getByRole("button", { name: "Not the same person" }));
  await waitFor(() => { expect(screen.queryByText("Farid Hassan")).toBeNull(); });
  expect(post.mock.calls[0]?.[0]).toBe("/v1/candidates/duplicates/not-same");
  expect(sentBody(post)).toEqual({ candidateId: "cand_a", otherId: "cand_b" });
  expect(get).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("link", { name: "Mei Tan" })).toBeTruthy();
});

it("merges into the one chosen, with their version, after asking, and says it can be undone", async () => {
  vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: [phonePair] })).mockResolvedValue(ok({ items: [] }));
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok(testCandidate({ id: "cand_b", fullName: "Farid Hassan" })));
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
  renderWithClient(<CandidateDuplicates />);
  await screen.findByText("Farid Hassan");
  const keepFarid = (screen.getAllByRole("button", { name: "Merge into this one" })[1] as HTMLElement);
  fireEvent.click(keepFarid);
  expect(post).not.toHaveBeenCalled(); // asked, and said no
  fireEvent.click(keepFarid);
  expect(confirm.mock.calls[1]?.[0]).toBe("Merge Nurul Huda into Farid Hassan? Their CVs, jobs and notes move to Farid Hassan, and empty fields there are filled from theirs. You can undo this for 30 days.");
  const done = await screen.findByRole("status");
  expect(post.mock.calls[0]?.[0]).toBe("/v1/candidates/{candidateId}/merge");
  expect(post.mock.calls[0]?.[1]).toEqual({ params: { path: { candidateId: "cand_b" } }, body: { duplicateId: "cand_a", version: 5 } });
  expect(done.textContent).toContain("Nurul Huda was merged into Farid Hassan. Undo it from their history");
  expect(within(done).getByRole("link", { name: "Merged candidates" }).getAttribute("href")).toBe("#/merged-candidates");
  expect(await screen.findByText("No possible duplicates among your candidates.")).toBeTruthy();
});

it("says why a merge was refused", async () => {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [phonePair] }));
  vi.spyOn(api, "POST").mockResolvedValue(failure("APPLICATIONS_OVERLAP", "Both are on Finance Manager, each with interviews, offers or a placement.", undefined, 409));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<CandidateDuplicates />);
  await screen.findByText("Farid Hassan");
  fireEvent.click((screen.getAllByRole("button", { name: "Merge into this one" })[0] as HTMLElement));
  expect(await screen.findByText(/Both are on Finance Manager/)).toBeTruthy();
});

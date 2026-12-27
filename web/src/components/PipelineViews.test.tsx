import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Application } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { PipelineBoard } from "./PipelineBoard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
beforeEach(() => { localStorage.removeItem("hp.pipelineView"); });

const ago = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const app = (n: number, stage: Application["stage"], days: number): Application => ({
  id: `appl_${String(n)}`, version: 2, jobId: "jo_1", jobTitle: "Risk Analyst", companyId: "comp_1", companyName: "Contoh", candidateId: `cand_${String(n)}`,
  candidateName: `Person ${String(n)}`, candidateTitle: "Analyst", candidateAvailability: null, stage, reason: null, reasonNote: null, category: null, channel: null,
  stageChangedAt: ago(days), createdAt: ago(30), updatedAt: ago(1),
});

function show(items: Application[]) {
  vi.spyOn(api, "GET").mockResolvedValue(ok({ items }));
  renderWithClient(<PipelineBoard jobId="jo_1" canUpdate permissions={["pipeline:read", "pipeline:update"]} />);
}

describe("pipeline steps", () => {
  it("opens on Steps at the stage where someone waits longest, with the button that moves them on", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...app(2, "interview", 0), version: 3 }));
    show([app(1, "applied", 1), app(4, "screening", 9), app(2, "submitted", 18), app(5, "submitted", 8), app(3, "submitted", 2)]);
    const stages = await screen.findByRole("tablist", { name: "Stages" });
    const submitted = within(stages).getByRole("tab", { name: /Submitted/ });
    expect(submitted.getAttribute("aria-selected")).toBe("true");
    expect(submitted.textContent).toContain("2 waiting 7+ days"); // more than Screening's 1, so it opens here
    const rows = within(screen.getByRole("list", { name: "Submitted" })).getAllByRole("listitem");
    expect(rows.map((r) => within(r).getByRole("link").textContent)).toEqual(["Person 2", "Person 5", "Person 3"]); // longest waiting first
    fireEvent.click(within(rows[0] as HTMLElement).getByRole("button", { name: "Interview" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ version: 2, stage: "interview", step: "interview" }); // names the stage (one per category)

    fireEvent.click(within(stages).getByRole("tab", { name: /All/ }));
    expect(within(screen.getByRole("list", { name: "Everyone" })).getAllByRole("listitem")).toHaveLength(5);
  });

  it("keeps the stage it opened at when people move on (it does not jump)", async () => {
    let moved = false;
    vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ items: moved
      ? [app(4, "screening", 9), app(2, "interview", 0), app(5, "submitted", 8)]
      : [app(4, "screening", 9), app(2, "submitted", 18), app(5, "submitted", 8)] }))) as never);
    vi.spyOn(api, "POST").mockImplementation((() => { moved = true; return Promise.resolve(ok({ ...app(2, "interview", 0), version: 3 })); }) as never);
    renderWithClient(<PipelineBoard jobId="jo_1" canUpdate permissions={["pipeline:read", "pipeline:update"]} />);
    const stages = await screen.findByRole("tablist", { name: "Stages" });
    expect(within(stages).getByRole("tab", { name: /Submitted/ }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(within(screen.getByRole("list", { name: "Submitted" })).getAllByRole("button", { name: "Interview" })[0] as HTMLElement);
    await waitFor(() => { expect(within(screen.getByRole("list", { name: "Submitted" })).getAllByRole("listitem")).toHaveLength(1); });
    // Now Screening and Submitted each have one waiting: it stays on Submitted.
    expect(within(stages).getByRole("tab", { name: /Submitted/ }).getAttribute("aria-selected")).toBe("true");
  });

  it("chooses a person in Steps with Space on their name, as on the board", async () => {
    show([app(1, "applied", 1)]);
    const name = await screen.findByRole("link", { name: "Person 1" });
    fireEvent.keyDown(name, { key: " " });
    expect(screen.getByRole("status").textContent).toContain("1 chosen");
  });

  it("switches to the board and remembers it; a crowded column shows 8 and folds the rest", async () => {
    show(Array.from({ length: 12 }, (_, i) => app(i + 1, "submitted", 12 - i)));
    fireEvent.click(await screen.findByRole("button", { name: "Board" }));
    expect(localStorage.getItem("hp.pipelineView")).toBe("board");
    const column = screen.getByRole("list", { name: "Submitted" });
    expect(within(column).getAllByRole("listitem")).toHaveLength(8);
    expect(within(column).getAllByRole("link")[0]?.textContent).toBe("Person 1"); // 12 days: longest first
    fireEvent.click(within(column).getByRole("button", { name: "+4 more" }));
    expect(within(column).getAllByRole("listitem")).toHaveLength(12);
  });

  describe("Rejected, left of the button that moves them on (1.268.0, the owner's ask)", () => {
    /** Two at Submitted; a move answers as the API does, and the lists follow. */
    function two() {
      let items = [app(2, "submitted", 18), app(5, "submitted", 8)];
      vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok({ items }))) as never);
      const post = vi.spyOn(api, "POST").mockImplementation(((_: string, init: { params: { path: { applicationId: string } }; body: { stage: Application["stage"]; version: number } }) => {
        const was = items.find((a) => a.id === init.params.path.applicationId) as Application;
        const moved = { ...was, stage: init.body.stage, version: init.body.version + 1 };
        items = items.map((a) => (a.id === moved.id ? moved : a));
        return Promise.resolve(ok(moved));
      }) as never);
      renderWithClient(<PipelineBoard jobId="jo_1" canUpdate permissions={["pipeline:read", "pipeline:update", "documents:read"]} />);
      return post;
    }
    const rows = () => within(screen.getByRole("list", { name: "Submitted" })).queryAllByRole("listitem");
    const rejectOf = (row: HTMLElement) => within(row).getByRole("button", { name: "Rejected" });

    it("rejects in one press without asking a reason, and Undo puts them back where they were", async () => {
      const post = two();
      await screen.findByRole("list", { name: "Submitted" });
      const first = rows()[0] as HTMLElement;
      expect(within(first).getAllByRole("button").map((b) => b.textContent)).toEqual(["Rejected", "Interview"]);
      fireEvent.click(rejectOf(first));
      const undo = await screen.findByRole("button", { name: "Undo: put Person 2 back" });
      expect(sentBody(post), "straight away, no reason").toEqual({ version: 2, stage: "rejected" });
      expect(undo.closest("[role=status]")?.textContent).toBe("Person 2 is rejected. Undo");
      await waitFor(() => { expect(rows().map((r) => within(r).getByRole("link").textContent)).toEqual(["Person 5"]); });

      fireEvent.click(undo);
      await waitFor(() => { expect(rows()).toHaveLength(2); });
      expect(post.mock.lastCall?.[1]).toMatchObject({ params: { path: { applicationId: "appl_2" } }, body: { version: 3, stage: "submitted", step: "submitted" } });
      expect(screen.queryByText(/is rejected/)).toBeNull();
    });

    it("rejects one person for a double-click, not the next one too", async () => {
      const post = two();
      await screen.findByRole("list", { name: "Submitted" });
      fireEvent.click(rejectOf(rows()[0] as HTMLElement), { detail: 1 });
      await waitFor(() => { expect(rows()).toHaveLength(1); });
      fireEvent.click(rejectOf(rows()[0] as HTMLElement), { detail: 2 });
      await waitFor(() => { expect((rejectOf(rows()[0] as HTMLElement) as HTMLButtonElement).disabled).toBe(false); });
      expect(post).toHaveBeenCalledTimes(1);
    });

    it("unchooses the one rejected, so a move of those chosen never brings them back", async () => {
      two();
      await screen.findByRole("list", { name: "Submitted" });
      for (const n of ["Person 2", "Person 5"]) fireEvent.click(screen.getByRole("link", { name: n }), { detail: 1 });
      expect(screen.getByText("2 chosen")).toBeTruthy();
      fireEvent.click(rejectOf(rows()[0] as HTMLElement));
      expect(await screen.findByText("1 chosen")).toBeTruthy();
    });

    it("offers no Undo once they were moved again, and no Rejected for someone placed", async () => {
      two();
      await screen.findByRole("list", { name: "Submitted" });
      fireEvent.click(rejectOf(rows()[0] as HTMLElement));
      await screen.findByText(/is rejected/);
      fireEvent.change(screen.getByLabelText("Move Person 2 on Risk Analyst"), { target: { value: "screening" } }); // from Rejected or withdrawn
      await waitFor(() => { expect(screen.queryByText(/is rejected/)).toBeNull(); });
      cleanup();
      show([app(1, "placed", 1)]);
      await screen.findByRole("link", { name: "Person 1" });
      expect(screen.queryByRole("button", { name: "Rejected" })).toBeNull();
    });
  });

  it("keeps room for the move arrow on a board line only for those who may move people", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [app(1, "submitted", 3)] }));
    renderWithClient(<PipelineBoard jobId="jo_1" canUpdate={false} permissions={["pipeline:read"]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Board" }));
    const line = (await screen.findByRole("link", { name: "Person 1" })).closest(".board-line") as HTMLElement;
    expect(line.classList.contains("movable")).toBe(false);
    cleanup();
    show([app(1, "submitted", 3)]);
    const movable = (await screen.findByRole("link", { name: "Person 1" })).closest(".board-line") as HTMLElement;
    expect(movable.classList.contains("movable")).toBe(true);
  });

  it("colours each person's initials by their status, in Steps and on the board", async () => {
    show([{ ...app(1, "submitted", 3), candidateAvailability: "placed" }, app(2, "submitted", 2)]);
    const placed = await screen.findByTitle("Person 1 · Placed");
    expect(placed.style.background).toBe("rgb(224, 212, 247)"); // Placed's purple, as on their page
    expect(screen.getByTitle("Person 2 · Not set")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(within(screen.getByRole("list", { name: "Submitted" })).getByTitle("Person 1 · Placed")).toBeTruthy();
  });
});

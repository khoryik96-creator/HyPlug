import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { arrange, type Block, type BlockId, DashboardBlocks, moved } from "./DashboardBlocks";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const blocks: Block[] = [
  { id: "numbers", label: "the numbers", node: <p>Numbers</p> },
  { id: "import", label: "Import profiles", node: <p>Needs</p> },
  { id: "openJobs", label: "Open jobs", node: <p>Jobs</p> },
];
const texts = () => [...document.querySelectorAll(".dash-block p")].map((p) => p.textContent);

describe("arranging the dashboard", () => {
  it("keeps a saved order, and puts blocks it does not name after it", () => {
    expect(arrange(blocks, null).map((b) => b.id)).toEqual(["numbers", "import", "openJobs"]);
    expect(arrange(blocks, ["openJobs", "activity"]).map((b) => b.id)).toEqual(["openJobs", "numbers", "import"]); // activity: not shown here
    expect(moved(["numbers", "import", "openJobs"], "openJobs", 0)).toEqual(["openJobs", "numbers", "import"]);
    expect(moved(["numbers", "import", "openJobs"], "numbers", 9)).toEqual(["import", "openJobs", "numbers"]);
  });

  it("puts the Today list first in an order saved before it, which may still name the five blocks it replaced (1.191.0)", () => {
    const today: Block = { id: "today", label: "Today", lead: true, node: <p>Today</p> };
    const withToday = [blocks[0], today, ...blocks.slice(1)].filter((b): b is Block => !!b);
    expect(arrange(withToday, null).map((b) => b.id), "by default under the numbers").toEqual(["numbers", "today", "import", "openJobs"]);
    const before = ["openJobs", "needsYou", "numbers", "tasks", "import"] as unknown as BlockId[]; // as saved before 1.191.0
    expect(arrange(withToday, before).map((b) => b.id)).toEqual(["today", "openJobs", "numbers", "import"]);
    expect(arrange(withToday, ["openJobs", "numbers", "import", "today"]).map((b) => b.id), "once moved, it stays where it was put")
      .toEqual(["openJobs", "numbers", "import", "today"]);
  });

  it("shows the saved order, moves a block with its handle and saves the new order", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ candidateColumns: null, dashboardBlocks: ["import", "numbers", "openJobs"] }));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ candidateColumns: null, dashboardBlocks: ["import", "openJobs", "numbers"] }));
    renderWithClient(<DashboardBlocks blocks={blocks} />);
    await waitFor(() => { expect(texts()).toEqual(["Needs", "Numbers", "Jobs"]); });
    fireEvent.keyDown(screen.getByRole("button", { name: "Move the numbers (arrow keys)" }), { key: "ArrowDown" });
    await waitFor(() => { expect(texts()).toEqual(["Needs", "Jobs", "Numbers"]); }); // before the server answers
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ dashboardBlocks: ["import", "openJobs", "numbers"] }); // only the order: the columns stay
    fireEvent.click(screen.getByRole("button", { name: "Reset order" }));
    await waitFor(() => { expect(((put.mock.calls as unknown[][]).at(-1)?.[1] as { body: unknown }).body).toEqual({ dashboardBlocks: null }); });
  });

  it("moves a block by dragging its handle onto another", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ candidateColumns: null, dashboardBlocks: null }));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({}));
    renderWithClient(<DashboardBlocks blocks={blocks} />);
    await waitFor(() => { expect(texts()).toEqual(["Numbers", "Needs", "Jobs"]); });
    const target = screen.getByText("Numbers").closest(".dash-block") as HTMLElement;
    const handle = screen.getByRole("button", { name: "Move Open jobs (arrow keys)" });
    fireEvent.dragStart(handle, { dataTransfer: { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "" } });
    fireEvent.dragOver(target);
    fireEvent.drop(target);
    await waitFor(() => { expect(sentBody(put)).toEqual({ dashboardBlocks: ["openJobs", "numbers", "import"] }); });
  });
});

it("scrolls the page while a block is dragged near the window's bottom, so it can go all the way down", async () => {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  try {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ candidateColumns: null, dashboardBlocks: null }));
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    renderWithClient(<DashboardBlocks blocks={blocks} />);
    const handle = await screen.findByRole("button", { name: "Move the numbers (arrow keys)" });
    fireEvent.dragStart(handle, { dataTransfer: { setData: vi.fn(), setDragImage: vi.fn() } });
    document.dispatchEvent(new MouseEvent("dragover", { clientY: window.innerHeight - 4 }));
    vi.advanceTimersToNextFrame();
    expect(scroll).toHaveBeenCalledWith(0, expect.any(Number) as number);
    fireEvent.dragEnd(handle);
    scroll.mockClear();
    vi.advanceTimersToNextFrame();
    expect(scroll, "dropped: no more scrolling").not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

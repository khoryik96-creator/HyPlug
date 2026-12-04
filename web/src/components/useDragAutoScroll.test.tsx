import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EDGE, edgeStep, MAX_STEP, QUIET_MS, useDragAutoScroll } from "./useDragAutoScroll";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

/** A dragover at that height (jsdom has no DragEvent: a mouse event of that type carries the position). */
const dragOver = (clientY: number) => { act(() => { document.dispatchEvent(new MouseEvent("dragover", { clientY })); }); };

function Dragging({ active }: { active: boolean }) {
  useDragAutoScroll(active);
  return null;
}

describe("scrolling while dragging", () => {
  it("scrolls faster the nearer the window's edge, and not at all away from it", () => {
    expect(edgeStep(400, 800)).toBe(0);
    expect(edgeStep(EDGE + 1, 800)).toBe(0);
    expect(edgeStep(0, 800)).toBe(-MAX_STEP);
    expect(edgeStep(800, 800)).toBe(MAX_STEP);
    expect(edgeStep(800 - EDGE / 2, 800)).toBe(Math.ceil(MAX_STEP / 2));
    expect(edgeStep(-20, 800)).toBe(-MAX_STEP); // past the edge: as fast as it goes
    expect(Math.abs(edgeStep(5, 800))).toBeGreaterThan(Math.abs(edgeStep(60, 800)));
  });

  it("scrolls the page down while a block is held near the bottom, and stops once dropped", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const view = render(<Dragging active />);
    dragOver(window.innerHeight - 5);
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(scroll).toHaveBeenCalled();
    expect(scroll.mock.calls.every(([, y]) => (y) > 0)).toBe(true);
    view.rerender(<Dragging active={false} />);
    scroll.mockClear();
    vi.advanceTimersToNextFrame();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("does not scroll while nothing is dragged", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Dragging active={false} />);
    dragOver(2);
    vi.advanceTimersToNextFrame();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("stops scrolling once the dragged thing leaves the window (review of 1.123.1)", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Dragging active />);
    dragOver(window.innerHeight - 5);
    vi.advanceTimersToNextFrame();
    expect(scroll).toHaveBeenCalled();
    act(() => { document.dispatchEvent(new MouseEvent("dragleave", { relatedTarget: null })); });
    scroll.mockClear();
    vi.advanceTimersToNextFrame();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("stops scrolling when no dragover has come for a while (the pointer left without a dragleave)", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    render(<Dragging active />);
    dragOver(window.innerHeight - 5);
    vi.advanceTimersByTime(QUIET_MS + 50);
    scroll.mockClear();
    vi.advanceTimersToNextFrame();
    expect(scroll).not.toHaveBeenCalled();
  });
});

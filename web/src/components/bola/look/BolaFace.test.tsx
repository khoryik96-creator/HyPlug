import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BolaFace } from "./BolaFace";
import { nextPace } from "./faces";
import { cannotDraw, showLook } from "./looks";
import type { Mood } from "./painter";

const paint = vi.hoisted(() => ({ can: true, draw: vi.fn<(canvas: HTMLCanvasElement, look: string, mood: { time: number }) => boolean>() }));
vi.mock("./painter", () => ({ canDraw: () => paint.can, paintBall: (c: HTMLCanvasElement, look: string, mood: Mood) => paint.draw(c, look, mood) }));

let now = 0, frames: FrameRequestCallback[] = [];
/** So many frames of the screen, 40 ms each. */
function run(n: number) {
  act(() => { for (let i = 0; i < n; i++) { now += 40; const due = frames; frames = []; due.forEach((f) => { f(now); }); } });
}
let sight: (canvas: Element, seen: boolean) => void = () => undefined;

beforeEach(() => {
  now = 0; frames = []; paint.can = true; paint.draw.mockReset().mockReturnValue(true);
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
});
// One of each serves all balls, so it is there from the first test on.
vi.stubGlobal("ResizeObserver", class { constructor(private tell: (all: unknown[]) => void) {} observe(target: Element) { this.tell([{ target, contentRect: { width: 24 } }]); } unobserve() {} });
vi.stubGlobal("IntersectionObserver", class {
  constructor(tell: (all: unknown[]) => void) { sight = (target, isIntersecting) => { tell([{ target, isIntersecting }]); }; }
  observe(target: Element) { sight(target, true); }
  unobserve() {}
});
afterEach(() => { cleanup(); run(2); act(() => { showLook(undefined); }); vi.restoreAllMocks(); }); // (two frames on, the clock of the balls has stopped)

const looksPainted = () => [...new Set(paint.draw.mock.calls.map((c) => c[1]))];

describe("what is inside Bola's ball", () => {
  it("is the look the person chose, moving, shown once its first picture is there, and changed on every ball at once", () => {
    act(() => { showLook("lights"); });
    paint.draw.mockReturnValue(false); // the browser is still making it ready
    const { container } = render(<><BolaFace /><BolaFace /></>);
    run(3);
    const balls = [...container.querySelectorAll("canvas.bola-face")];
    expect(balls).toHaveLength(2);
    expect(balls.some((b) => b.classList.contains("on")), "nothing to show yet").toBe(false);
    paint.draw.mockReturnValue(true);
    run(2);
    expect(balls.every((b) => b.classList.contains("on"))).toBe(true);
    expect(looksPainted()).toEqual(["lights"]);
    expect(balls.map((b) => (b as HTMLCanvasElement).width), "two dots for each on a plain screen").toEqual([48, 48]);
    const times = paint.draw.mock.calls.slice(-4).map((c) => c[2].time);
    run(2);
    expect(paint.draw.mock.calls.at(-1)?.[2].time, "it moves").toBeGreaterThan(times.at(-1) ?? 0);
    paint.draw.mockClear();
    act(() => { showLook("pearl"); });
    run(2);
    expect(looksPainted()).toEqual(["pearl"]);
  });

  it("rests while it cannot be seen", () => {
    act(() => { showLook("silk"); });
    const { container } = render(<BolaFace />);
    run(3);
    expect(paint.draw.mock.calls.length).toBeGreaterThan(2);
    const canvas = container.querySelector("canvas");
    if (canvas) sight(canvas, false);
    run(2);
    paint.draw.mockClear();
    run(5);
    expect(paint.draw).not.toHaveBeenCalled();
    expect(frames, "not even a frame asked for").toHaveLength(0);
    act(() => { if (canvas) sight(canvas, true); });
    run(3);
    expect(paint.draw, "in sight again, it goes on").toHaveBeenCalled();
  });

  it("is one still picture beside a record's name, and for whoever asked for less motion", () => {
    act(() => { showLook("liquid"); });
    render(<BolaFace still />);
    run(6);
    expect(paint.draw).toHaveBeenCalledTimes(1);
    cleanup(); paint.draw.mockClear();
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    render(<BolaFace />);
    run(6);
    expect(paint.draw).toHaveBeenCalledTimes(1);
    vi.stubGlobal("matchMedia", undefined);
  });

  it("takes little of a slow computer's time: the longer a picture takes to make, the longer until the next", () => {
    act(() => { showLook("lights"); });
    paint.draw.mockImplementation(() => { now += 8; return true; });
    render(<BolaFace />);
    run(150);
    paint.draw.mockClear();
    const from = now;
    run(100);
    const made = paint.draw.mock.calls.length;
    expect(made).toBeGreaterThan(5); // it still moves
    expect((made * 8) / (now - from), "of its time").toBeLessThan(0.06);
  });

  it("draws more seldom on a busy computer, and as before once it has time again", () => {
    expect([nextPace(1, 50), nextPace(5, 50), nextPace(6, 50)]).toEqual([2, 6, 6]);
    expect([nextPace(3, 16), nextPace(1, 16)]).toEqual([2, 1]);
    expect(nextPace(2, 28), "in between: as it is").toBe(2);
  });

  it("is the ball of before when classic is chosen, or the browser cannot draw the others", () => {
    act(() => { showLook("classic"); });
    const { container, unmount } = render(<BolaFace />);
    expect(container.querySelector(".bola-shine")).toBeTruthy();
    expect(container.querySelector("canvas")).toBeNull();
    unmount();
    paint.can = false;
    act(() => { showLook("lights"); });
    expect(render(<BolaFace look="pearl" />).container.querySelector(".bola-shine")).toBeTruthy();
  });

  it("is the ball of before everywhere once a look could not be drawn after all, until it can be again (a laptop woken up)", () => {
    act(() => { showLook("lights"); });
    paint.draw.mockImplementation(() => { throw new Error("no such thing here"); });
    const { container } = render(<><BolaFace /><BolaFace look="pearl" /></>);
    run(2);
    expect(container.querySelectorAll("canvas")).toHaveLength(0);
    expect(container.querySelectorAll(".bola-shine")).toHaveLength(2);
    paint.draw.mockReset().mockReturnValue(true);
    act(() => { cannotDraw(false); });
    run(2);
    expect(looksPainted().sort()).toEqual(["lights", "pearl"]);
    expect(container.querySelectorAll(".bola-shine")).toHaveLength(0);
  });
});

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BolaFlyby } from "./BolaFlyby";
import { showLook } from "./looks";
import type { Trail } from "./trailSky";

const trail = vi.hoisted(() => ({ ready: true, to: vi.fn<(at: { x: number; y: number }) => void>() }));
vi.mock("./trailSky", () => ({ trailIn: (): Trail => ({ warm: () => trail.ready, to: trail.to, press: () => undefined, stop: () => undefined }) }));

let now = 0, frames: FrameRequestCallback[] = [];
/** So many frames of the screen, 20 ms each. */
function run(n: number) {
  act(() => { for (let i = 0; i < n; i++) { now += 20; const due = frames; frames = []; due.forEach((f) => { f(now); }); } });
}
const place = () => document.querySelector<HTMLElement>(".bola-guide-ball")?.style.transform;
beforeEach(() => {
  now = 0; frames = []; trail.ready = true; trail.to.mockReset();
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => frames.push(f));
  act(() => { showLook("lights"); });
});
afterEach(() => { cleanup(); act(() => { showLook(undefined); }); vi.unstubAllGlobals(); });

describe("the ball flying once round the page", () => {
  it("leaves its place, trail behind it, and is home again in under four seconds", () => {
    const home = vi.fn();
    render(<BolaFlyby onEnd={home} />);
    const from = place();
    run(60);
    expect(place()).not.toBe(from);
    expect(trail.to.mock.calls.length).toBeGreaterThan(50);
    expect(home).not.toHaveBeenCalled();
    run(130);
    expect(home).toHaveBeenCalledTimes(1);
  });

  it("waits at home while the browser makes its trail ready, but not for ever", () => {
    trail.ready = false;
    render(<BolaFlyby onEnd={() => undefined} />);
    const from = place();
    run(40);
    expect(place()).toBe(from);
    trail.ready = true;
    run(40);
    expect(place(), "off it goes, the trail from the very start").not.toBe(from);
    cleanup(); trail.ready = false; now = 0;
    render(<BolaFlyby onEnd={() => undefined} />);
    run(170);
    expect(place(), "after 2.5 seconds without one").not.toBe(from);
  });

  it("stays home for whoever asked for less motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") }));
    const home = vi.fn();
    render(<BolaFlyby onEnd={home} />);
    expect(home).toHaveBeenCalledTimes(1);
    expect(trail.to).not.toHaveBeenCalled();
  });
});

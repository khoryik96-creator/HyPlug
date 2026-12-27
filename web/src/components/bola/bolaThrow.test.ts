import { describe, expect, it } from "vitest";

import { START_SIZE as BALL } from "./bolaSize";
import { EDGE, atRest, clampTo, overTopBar, releaseVelocity, sideOf, step, throwVelocity } from "./bolaThrow";

const box = { w: 1200, h: 800 };

describe("throwing Bola's ball", () => {
  it("is thrown at the pointer's speed over its last moves, never faster than a hard flick", () => {
    expect(releaseVelocity([])).toEqual({ x: 0, y: 0 });
    expect(releaseVelocity([{ x: 10, y: 10, t: 5 }]), "a press and let go: no throw").toEqual({ x: 0, y: 0 });
    // An early slow move is left out: only the last 80 ms count.
    const v = releaseVelocity([{ x: 0, y: 0, t: 0 }, { x: 10, y: 0, t: 200 }, { x: 50, y: 20, t: 240 }, { x: 90, y: 40, t: 280 }]);
    expect(v.x).toBeCloseTo(1);
    expect(v.y).toBeCloseTo(0.5);
    const flick = releaseVelocity([{ x: 0, y: 0, t: 0 }, { x: 900, y: 0, t: 10 }]);
    expect(Math.hypot(flick.x, flick.y)).toBeCloseTo(3.5);
  });

  it("is not thrown when held still before it is let go (dropped on the top bar, it goes home)", () => {
    const moves = [{ x: 300, y: 400, t: 1000 }, { x: 600, y: 100, t: 1032 }, { x: 800, y: 20, t: 1064 }];
    expect(throwVelocity(moves, { x: 800, y: 20, t: 1400 })).toEqual({ x: 0, y: 0 });
    const flick = throwVelocity(moves, { x: 820, y: 10, t: 1080 });
    expect(flick.y, "let go while moving: thrown on").toBeLessThan(0);
  });

  it("slows down, bounces off the window's edges and comes to rest inside it", () => {
    const first = step({ x: 600, y: 400 }, { x: 1, y: 0 }, 16, box);
    expect(first.p.x).toBeGreaterThan(600);
    expect(first.v.x).toBeLessThan(1);
    const off = step({ x: box.w - BALL - EDGE - 2, y: 400 }, { x: 2, y: 0 }, 50, box);
    expect(off.v.x, "off the right edge it comes back, slower").toBeLessThan(0);
    expect(Math.abs(off.v.x)).toBeLessThan(2);
    let p = { x: 600, y: 400 }, v = { x: 3.5, y: -3 }, steps = 0;
    while (!atRest(v) && steps < 1000) {
      ({ p, v } = step(p, v, 16, box));
      expect(p.x).toBeGreaterThanOrEqual(EDGE);
      expect(p.x).toBeLessThanOrEqual(box.w - BALL - EDGE);
      expect(p.y).toBeGreaterThanOrEqual(EDGE);
      expect(p.y).toBeLessThanOrEqual(box.h - BALL - EDGE);
      steps++;
    }
    expect(steps, "at rest within a few seconds").toBeLessThan(250);
  });

  it("stays in the window, goes home over the top bar, and docks the chat on its side", () => {
    expect(clampTo({ x: -50, y: 9000 }, box)).toEqual({ x: EDGE, y: box.h - BALL - EDGE });
    expect(overTopBar({ x: 300, y: 20 }, 56)).toBe(true);
    expect(overTopBar({ x: 300, y: 200 }, 56)).toBe(false);
    expect(sideOf({ x: 100, y: 400 }, box)).toBe("left");
    expect(sideOf({ x: 900, y: 400 }, box)).toBe("right");
  });
});

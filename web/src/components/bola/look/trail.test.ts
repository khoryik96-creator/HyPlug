import { describe, expect, it } from "vitest";

import { bends, bitNow, burst, curve, LIFE, ring, shed, type Spot, strip } from "./trail";

/** A way through places, one every 16 ms, 0 being the oldest. */
function way(places: [number, number, "corner"?][]): Spot[] {
  let s = 0;
  return places.map(([x, y, corner], i) => {
    const before = places[i - 1];
    if (before) s += Math.hypot(x - before[0], y - before[1]);
    return { x, y, t: i * 16, s, ...(corner ? { corner: true } : {}) };
  });
}
/** The strip's corners: x, y, u, v, age, strength. */
const corners = (data: number[]) => Array.from({ length: data.length / 6 }, (_, i) => data.slice(i * 6, i * 6 + 6) as [number, number, number, number, number, number]);
const straight = way(Array.from({ length: 12 }, (_, i) => [100 + i * 20, 300]));

describe("the trail behind Bola's ball", () => {
  it("ends at the ball, new there and old at its other end, and is gone after its time", () => {
    const now = 11 * 16;
    for (const look of ["silk", "liquid", "pearl"] as const) {
      const c = corners(strip(look, straight, now, 12));
      const last = c.slice(-2);
      expect((last[0]?.[0] ?? 0) + (last[1]?.[0] ?? 0), look).toBeCloseTo(2 * 320); // both sides of where the ball is
      expect((last[0]?.[1] ?? 0) + (last[1]?.[1] ?? 0), look).toBeCloseTo(2 * 300);
      expect(last[0]?.[4], "new").toBe(0);
      expect(c[0]?.[4], "the oldest").toBeCloseTo(now / LIFE[look]);
      expect(c[0]?.[5], "its oldest end is let out, never cut off").toBe(0);
      expect(corners(strip(look, straight, now + LIFE[look], 12)).every((p) => p[4] === 1), "all of it past its time").toBe(true);
    }
  });

  it("hangs upwards as the northern lights do, whichever way the ball goes", () => {
    const back = way(Array.from({ length: 12 }, (_, i) => [400 - i * 20, 300 + i * 4]));
    for (const w of [straight, back]) {
      const c = corners(strip("lights", w, 200, 12));
      for (let i = 0; i < c.length; i += 2) expect((c[i + 1]?.[1] ?? 0) < (c[i]?.[1] ?? 0)).toBe(true);
    }
  });

  it("turns in a corner where the ball bounced, and nowhere past the wall", () => {
    const bounced = way([[60, 100], [80, 110], [100, 120, "corner"], [80, 130], [60, 140]]);
    const line = curve(bounced);
    expect(Math.max(...line.map((p) => p.x))).toBeLessThanOrEqual(100);
    expect(line.some((p) => p.x === 100 && p.y === 120)).toBe(true);
    const smooth = curve(bounced.map((p) => ({ x: p.x, y: p.y, t: p.t, s: p.s })));
    expect(smooth.length, "as finely drawn").toBe(line.length);
  });

  it("is narrower inside a sharp bend, so it never folds over itself", () => {
    const round = way(Array.from({ length: 24 }, (_, i) => [200 + 9 * Math.cos(i / 3), 200 + 9 * Math.sin(i / 3)]));
    expect(Math.max(...bends(curve(round)).map(Math.abs))).toBeGreaterThan(0.07); // about 1 / 9 px
    const v = corners(strip("silk", round, 400, 12)).map((c) => Math.abs(c[3]));
    expect(Math.min(...v)).toBeLessThan(0.8); // cut at the bend's middle
    expect(Math.max(...corners(strip("silk", straight, 200, 12)).map((c) => Math.abs(c[3])))).toBe(1);
  });

  it("sheds small things that fly off, slow down and are gone after their life", () => {
    const middle = () => 0.5;
    for (const look of ["silk", "lights", "liquid", "pearl"] as const) {
      const b = shed(look, { x: 50, y: 50 }, { x: 1, y: 0 }, 12, 1000, middle);
      expect(bitNow(look, b, 999), "not yet").toBeNull();
      expect(bitNow(look, b, 1000)?.[2], "grows from nothing").toBe(0);
      expect(bitNow(look, b, 1000 + b.life / 2)?.[2], look).toBeGreaterThan(0);
      expect(bitNow(look, b, 1000 + b.life), "gone").toBeNull();
    }
    const up = shed("pearl", { x: 0, y: 0 }, { x: 0, y: 0 }, 12, 0, middle), drop = shed("liquid", { x: 0, y: 0 }, { x: 0, y: 0 }, 12, 0, middle);
    expect(bitNow("pearl", up, 600)?.[1], "bubbles rise").toBeLessThan(-5);
    expect(bitNow("liquid", drop, 600)?.[1], "drops fall").toBeGreaterThan(5);
  });

  it("flings them out all round from a press, or off the edge of a larger ball, and opens a ring", () => {
    const out = burst("lights", { x: 100, y: 100 }, 40, 15, 0, 80);
    expect(out).toHaveLength(40);
    for (const b of out) expect(Math.hypot(b.x - 100, b.y - 100)).toBeGreaterThan(20);
    const far = (age: number) => Math.max(...corners(ring("silk", { x: 0, y: 0 }, age, 15)).map(([x, y]) => Math.hypot(x, y)));
    expect(far(0.8)).toBeGreaterThan(far(0.1));
  });
});

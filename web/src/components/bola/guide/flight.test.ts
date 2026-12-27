import { describe, expect, it } from "vitest";

import { along, drift, flightMs, guideBall, readingMs, sparkles, standBy, wordsAt } from "./flight";

const WIN = { w: 1200, h: 800 }, BUBBLE = { w: 340, h: 140 };
const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h });

describe("Bola's flight", () => {
  it("sets off from one spot and lands on the other, on a curve", () => {
    const a = { x: 100, y: 100 }, b = { x: 900, y: 500 };
    expect(along(a, b, 0)).toEqual(a);
    expect(along(a, b, 1)).toEqual(b);
    const mid = along(a, b, 0.5);
    expect(Math.hypot(mid.x - 500, mid.y - 300)).toBeGreaterThan(30); // not the straight line
    expect(along(a, a, 0.5)).toEqual(a);
  });

  it("takes longer to go farther, never long", () => {
    expect(flightMs({ x: 0, y: 0 }, { x: 60, y: 0 })).toBeLessThan(500);
    expect(flightMs({ x: 0, y: 0 }, { x: 5000, y: 0 })).toBe(1150);
  });

  it("leaves sparkles that drift and go out", () => {
    const all = sparkles({ x: 10, y: 10 }, 12, true);
    expect(all).toHaveLength(12);
    expect(drift(all, 100)[0]?.age).toBe(100);
    expect(drift(all, 1200)).toEqual([]);
  });

  it("stands at the lower right of what it shows, as a cursor does, inside the window", () => {
    expect(standBy(rect(100, 100, 80, 30), WIN)).toEqual({ x: 184, y: 134 });
    const far = standBy(rect(1100, 780, 200, 100), WIN);
    expect(far.x + guideBall() / 2).toBeLessThan(WIN.w);
    expect(far.y + guideBall() / 2).toBeLessThan(WIN.h);
  });

  it("puts its words where they cover nothing it shows", () => {
    const over = (r: ReturnType<typeof rect>) => {
      const p = wordsAt(r, BUBBLE, WIN);
      expect(p.x).toBeGreaterThanOrEqual(12); expect(p.x + BUBBLE.w).toBeLessThanOrEqual(WIN.w - 12);
      expect(p.y).toBeGreaterThanOrEqual(12); expect(p.y + BUBBLE.h).toBeLessThanOrEqual(WIN.h - 12);
      return p.x < r.right && p.x + BUBBLE.w > r.left && p.y < r.bottom && p.y + BUBBLE.h > r.top;
    };
    for (const r of [rect(500, 40, 90, 30), rect(1150, 40, 40, 30), rect(20, 760, 200, 30), rect(100, 60, 300, 700), rect(850, 60, 330, 700)]) expect(over(r)).toBe(false);
    expect(wordsAt(rect(300, 100, 400, 40), BUBBLE, WIN)).toEqual({ x: 300, y: 166 });
    expect(wordsAt(rect(300, 100, 400, 40), BUBBLE, WIN, true), "beside a box to type in").toEqual({ x: 726, y: 100 });
    expect(wordsAt(null, BUBBLE, WIN)).toEqual({ x: 430, y: 330 });
  });

  it("waits longer for longer words", () => {
    expect(readingMs("Then Jobs.")).toBe(1500);
    expect(readingMs("word ".repeat(80))).toBe(4200);
  });
});

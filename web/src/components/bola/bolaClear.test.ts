import { describe, expect, it } from "vitest";

import { START_SIZE as BALL } from "./bolaSize";
import { clearOf, type Rect } from "./bolaClear";

const box = { w: 1440, h: 900 };
const overlaps = (p: { x: number; y: number }, r: Rect) => p.x < r.right && p.x + BALL > r.left && p.y < r.bottom && p.y + BALL > r.top;

describe("Bola's ball steps aside (1.240.0)", () => {
  it("stays where it was let go when it covers nothing", () => {
    expect(clearOf({ x: 600, y: 400 }, [{ left: 100, top: 100, right: 200, bottom: 120 }], box, 64)).toEqual({ x: 600, y: 400 });
  });

  it("moves off a label to the nearest clear spot, not far away", () => {
    const owner = { left: 120, top: 150, right: 260, bottom: 176 }; // "Owner: Dana Lim"
    const at = clearOf({ x: 170, y: 152 }, [owner], box, 64);
    expect(overlaps(at, owner)).toBe(false);
    expect(Math.hypot(at.x - 170, at.y - 152)).toBeLessThan(60);
  });

  it("keeps clear of every control around it, and below the bars at the top", () => {
    const row = [{ left: 0, top: 140, right: 1440, bottom: 180 }, { left: 0, top: 190, right: 700, bottom: 230 }];
    const at = clearOf({ x: 300, y: 150 }, row, box, 64);
    expect(row.some((r) => overlaps(at, r))).toBe(false);
    expect(at.y).toBeGreaterThanOrEqual(64);
  });

  it("stays put when no spot near is clear (a page full of words)", () => {
    expect(clearOf({ x: 300, y: 300 }, [{ left: 0, top: 0, right: 1440, bottom: 900 }], box, 64)).toEqual({ x: 300, y: 300 });
  });
});

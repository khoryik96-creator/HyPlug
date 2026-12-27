import { describe, expect, it } from "vitest";

import { flybyAt } from "./flybyWay";

describe("once round the page", () => {
  it("leaves home, comes back to it, stays in the window and never jumps", () => {
    for (const [win, home] of [[{ w: 1440, h: 900 }, { x: 1018, y: 30 }], [{ w: 390, h: 844 }, { x: 250, y: 28 }]] as const) {
      expect(flybyAt(0, home, win)).toEqual(home);
      expect(flybyAt(1, home, win)).toEqual(home);
      let before = flybyAt(0, home, win), far = 0;
      for (let i = 1; i <= 216; i++) { // 3.6 s at 60 a second
        const at = flybyAt(i / 216, home, win);
        expect(at.x > 0 && at.x < win.w && at.y > 0 && at.y < win.h, `${String(i)}: ${JSON.stringify(at)}`).toBe(true);
        expect(Math.hypot(at.x - before.x, at.y - before.y)).toBeLessThan((win.w + win.h) / 45);
        far += Math.hypot(at.x - before.x, at.y - before.y);
        before = at;
      }
      expect(far, "a real round").toBeGreaterThan(win.w);
    }
  });
});

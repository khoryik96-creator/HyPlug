import { describe, expect, it } from "vitest";

import { asksDance } from "./danceAsk";
import { colourAt, lookOf, MIRRORS, spotsAt } from "./discoBall";
import { BEAT, DANCE, FLY, HOME, middleOf, poseAt, radiusIn } from "./moves";

describe("asking Bola to dance (1.268.0)", () => {
  it.each(["dance", "Dance!", "Bola, dance", "can you dance?", "Can you dance for me please", "do a trick", "show me your dance moves", "turn into a disco ball", "disco time",
    "let's dance", "dance again", "jom menari", "bola boleh joget?", "hey bola, do your little dance lah"])("dances for “%s”", (words) => {
    expect(asksDance(words)).toBe(true);
  });
  it.each(["find a dance teacher", "open Disco Party Sdn Bhd", "what does a dancer earn?", "write an ad for a dance instructor", "Excel tricks for recruiters", "is there a trick to find auditors",
    "who dances", "how do I add a job", "", "is this candidate a fit", `dance ${"please ".repeat(20)}`])("does not for “%s”", (words) => {
    expect(asksDance(words)).toBe(false);
  });
});

describe("the dance", () => {
  const desk = { w: 1366, h: 768 }, phone = { w: 390, h: 844 }, home = { x: 1300, y: 700 };

  it("leaves its place, grows into a disco ball in the middle, and flies home", () => {
    expect(poseAt(0, null, home, desk)).toMatchObject({ ...home, grown: 0, mirrors: 0, lights: 0 });
    const there = poseAt(FLY, null, home, desk);
    expect(there?.x).toBeCloseTo(middleOf(desk).x);
    expect(there).toMatchObject({ grown: 1, mirrors: 0 }); // the orb first, then its mirrors
    expect(poseAt(FLY + 3000, null, home, desk)).toMatchObject({ grown: 1, mirrors: 1, lights: 1 });
    const over = FLY + DANCE;
    expect(poseAt(over + HOME / 2, over, home, desk)?.grown).toBeLessThan(1);
    expect(poseAt(over + HOME, over, home, desk), "home: over").toBeNull();
  });

  it("goes home from wherever it was stopped, without a jump", () => {
    for (const at of [300, FLY + 200, FLY + 5130]) {
      const was = poseAt(at, null, home, desk), next = poseAt(at + 1, at, home, desk);
      expect(Math.hypot((was?.x ?? 0) - (next?.x ?? 0), (was?.y ?? 0) - (next?.y ?? 0))).toBeLessThan(2);
      expect(next?.grown).toBeCloseTo(was?.grown ?? 0, 1);
    }
  });

  it.each([["a desk", desk], ["a phone", phone]])("stays on %s's screen all through", (_, win) => {
    const r = radiusIn(win);
    for (let ms = FLY; ms < FLY + DANCE; ms += BEAT / 10) {
      const p = poseAt(ms, null, { x: win.w - 40, y: win.h - 40 }, win);
      expect(p && p.x - r > 0 && p.x + r < win.w && p.y - r > 0 && p.y + r < win.h, `at ${String(ms)} ms`).toBe(true);
    }
  });

  it("turns: other mirrors face you, and nothing on it or around it flashes", () => {
    const facing = (turn: number) => MIRRORS.map((m, i) => (lookOf(m, turn) ? i : -1)).filter((i) => i >= 0);
    expect(facing(0).length).toBeGreaterThan(50);
    expect(facing(0)).not.toEqual(facing(1.5));
    // The light on the page moves on smoothly: from one frame to the next no spot jumps in brightness.
    const from = middleOf(desk), spots = (turn: number) => spotsAt(from, desk, turn).reduce((sum, s) => sum + s.bright, 0);
    for (let turn = 0; turn < 6; turn += 0.02) expect(Math.abs(spots(turn + 0.02) - spots(turn))).toBeLessThan(spots(turn) * 0.2);
    for (let part = 0; part < 1; part += 0.1) for (const c of colourAt(part)) expect(c >= 0 && c <= 255).toBe(true);
  });
});

import { describe, expect, it } from "vitest";

import { ROWS } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { bubbleAt, nudgeKeys, nudgeLine, nudgesOf, unseenCount, unseenIds } from "./nudgeRows";

const row = (over: Partial<TodayItem>): TodayItem => ({ ...ROWS[6], ...over } as TodayItem);
const match = row({ key: "possible_match:job_1", kind: "possible_match", category: "candidates", label: "Possible match", due: undefined, choices: ["later"] });
const again = row({ key: "call_again:job_1:1", kind: "call_again", category: "candidates", label: "Worth a call", due: undefined, choices: ["done", "later"] });
const pitch = row({ key: "lead_pitch:lead_7:cand_1", kind: "lead_pitch", category: "clients", label: "Worth a pitch", due: undefined, choices: ["done", "later"] });

describe("what Bola nudges about", () => {
  it("is follow-ups due today or before, leads' follow-ups, possible candidates, people worth a call again and candidates worth a pitch; not a task due later or anything else", () => {
    const later = row({ key: "task:task_2", due: "2026-12-21" });
    const n = nudgesOf([...ROWS, later, again, pitch, match], "2026-12-13");
    expect(n.pitch.map((i) => i.key)).toEqual(["lead_pitch:lead_7:cand_1"]);
    expect(n.again.map((i) => i.key)).toEqual(["call_again:job_1:1"]);
    expect(n.follow.map((i) => i.key)).toEqual(["task:task_1", "lead_follow_up:lead_1"]);
    expect(n.matches.map((i) => i.key)).toEqual(["possible_match:job_1"]);
  });

  it("says it in one line, in the singular or plural", () => {
    expect(nudgeLine(nudgesOf([...ROWS, match], "2026-12-13"))).toBe("2 follow-ups due · possible candidates for 1 job");
    expect(nudgeLine(nudgesOf([ROWS[6] as TodayItem], "2026-12-13"))).toBe("1 follow-up due");
    expect(nudgeLine(nudgesOf([match, again, { ...again, key: "call_again:job_2:1" }], "2026-12-13")))
      .toBe("possible candidates for 1 job · people worth a call again for 2 jobs");
    expect(nudgeLine(nudgesOf([pitch], "2026-12-13"))).toBe("1 pitch worth sending");
    expect(nudgeLine(nudgesOf([again, pitch, { ...pitch, key: "lead_pitch:lead_8:cand_2" }], "2026-12-13")))
      .toBe("people worth a call again for 1 job · 2 pitches worth sending");
    expect(nudgeLine(nudgesOf([], "2026-12-13"))).toBe("");
  });

  it("counts only those not seen yet", () => {
    const n = nudgesOf([...ROWS, match], "2026-12-13");
    expect(unseenCount(n, [])).toBe(3);
    expect(unseenCount(n, ["task:task_1@2026-12-13", "possible_match:job_1"])).toBe(1);
    expect(unseenIds(nudgesOf([again, pitch], "2026-12-13"), [])).toEqual(["call_again:job_1:1", "lead_pitch:lead_7:cand_1"]);
  });

  it("nudges again about a lead's next follow-up, though its row keeps the key", () => {
    const first = nudgesOf(ROWS, "2026-12-13");
    const seen = nudgeKeys(first);
    const lead = ROWS.find((r) => r.kind === "lead_follow_up") as TodayItem;
    const next = nudgesOf([ROWS[6] as TodayItem, { ...lead, due: "2026-12-17" }], "2026-12-17");
    expect(unseenIds(next, seen)).toEqual(["lead_follow_up:lead_1@2026-12-17"]);
  });

  it("lists the unseen in a steady order, whatever the list's", () => {
    const a = nudgesOf([...ROWS, match], "2026-12-13");
    const b = nudgesOf([match, ...[...ROWS].reverse()], "2026-12-13");
    expect(unseenIds(a, [])).toEqual(unseenIds(b, []));
  });
});

describe("where the bubble goes", () => {
  const win = { w: 1280, h: 800 };

  it("goes under the ball in the top bar, and under the bar itself when the bar runs lower (a phone's search row)", () => {
    expect(bubbleAt({ top: 16, bottom: 40, left: 700, width: 24 }, win, 50)).toEqual({ left: 562, top: 55 });
    expect(bubbleAt({ top: 12, bottom: 36, left: 300, width: 24 }, { w: 390, h: 800 }, 110)).toEqual({ left: 74, top: 115 });
  });

  it("goes above a ball thrown into the lower half of the window, so it stays on screen", () => {
    const at = bubbleAt({ top: 760, bottom: 784, left: 1240, width: 24 }, win, 50);
    expect(at).toEqual({ left: 964, bottom: 50 });
    expect(at.top).toBeUndefined();
  });
});

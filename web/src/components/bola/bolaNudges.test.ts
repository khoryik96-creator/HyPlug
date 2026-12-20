import { describe, expect, it } from "vitest";

import { ROWS } from "../today/todayFixtures";
import type { TodayItem } from "../today/todayModel";
import { nudgeLine, nudgesOf, unseenCount } from "./bolaNudges";

const row = (over: Partial<TodayItem>): TodayItem => ({ ...ROWS[6], ...over } as TodayItem);
const match = row({ key: "possible_match:job_1", kind: "possible_match", category: "candidates", label: "Possible match", due: undefined, choices: ["later"] });

describe("what Bola nudges about", () => {
  it("is follow-ups due today or before, leads' follow-ups and possible candidates; not a task due later or anything else", () => {
    const later = row({ key: "task:task_2", due: "2026-12-21" });
    const n = nudgesOf([...ROWS, later, match], "2026-12-13");
    expect(n.follow.map((i) => i.key)).toEqual(["task:task_1", "lead_follow_up:lead_1"]);
    expect(n.matches.map((i) => i.key)).toEqual(["possible_match:job_1"]);
  });

  it("says it in one line, in the singular or plural", () => {
    expect(nudgeLine(nudgesOf([...ROWS, match], "2026-12-13"))).toBe("2 follow-ups due · possible candidates for 1 job");
    expect(nudgeLine(nudgesOf([ROWS[6] as TodayItem], "2026-12-13"))).toBe("1 follow-up due");
    expect(nudgeLine(nudgesOf([], "2026-12-13"))).toBe("");
  });

  it("counts only those not seen yet", () => {
    const n = nudgesOf([...ROWS, match], "2026-12-13");
    expect(unseenCount(n, [])).toBe(3);
    expect(unseenCount(n, ["task:task_1", "possible_match:job_1"])).toBe(1);
  });
});

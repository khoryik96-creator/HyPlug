import { describe, expect, it } from "vitest";

import { fullWhen, shortWhen } from "./when";

const now = new Date(2026, 11, 3, 15, 30); // Thu 3 Dec 2026, 3:30 pm, local time
const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).toISOString();

describe("times on notes", () => {
  it("are short: the time today, Yesterday, the weekday this week, the day this year, the year before", () => {
    expect(shortWhen(at(2026, 12, 3, 14, 5), now)).toBe("2:05 pm");
    expect(shortWhen(at(2026, 12, 2, 9, 0), now)).toBe("Yesterday, 9:00 am");
    expect(shortWhen(at(2026, 11, 30, 18, 20), now)).toBe("Mon, 6:20 pm");
    expect(shortWhen(at(2026, 11, 24, 16, 45), now)).toBe("24 Nov");
    expect(shortWhen(at(2025, 11, 24, 16, 45), now)).toBe("24 Nov 2025");
  });

  it("give the whole date in full", () => {
    expect(fullWhen(at(2026, 12, 2, 14, 5))).toBe("Wednesday 2 December 2026, 2:05 pm");
  });
});

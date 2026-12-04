import { describe, expect, it } from "vitest";

import { dateMark, dateShortcutAt, dateShortcutStill, localDay, putDate, remindersIn } from "./noteDates";

describe("/date in a note", () => {
  it("is seen only as its own word, just typed", () => {
    expect(dateShortcutAt("Call back /date", 15)).toBe(10);
    expect(dateShortcutAt("/date", 5)).toBe(0);
    expect(dateShortcutAt("Call back /DATE", 15)).toBe(10);
    expect(dateShortcutAt("see a/date", 10)).toBeNull();
    expect(dateShortcutAt("Call back /dat", 14)).toBeNull();
  });

  it("puts the day in its place, the caret after it", () => {
    expect(dateMark("2026-12-09")).toBe("📅 9 Dec 2026");
    expect(putDate("Call back /date", 10, "2026-12-09")).toEqual({ value: "Call back 📅 9 Dec 2026 ", caret: 24 });
    expect(putDate("Call /date about the offer", 5, "2027-01-15")).toEqual({ value: "Call 📅 15 Jan 2027 about the offer", caret: 19 });
  });

  it("reads back the days written in the note, in order, once each", () => {
    expect(remindersIn("📅 15 Jan 2027 then 📅 9 Dec 2026, and 📅 9 Dec 2026 again; 9 Dec 2026 alone is not one")).toEqual(["2026-12-09", "2027-01-15"]);
    expect(remindersIn("📅 40 Dec 2026, 📅 9 Foo 2026")).toEqual([]);
    expect(remindersIn("📅 31 Feb 2027, 📅 29 Feb 2027, 📅 29 Feb 2028")).toEqual(["2028-02-29"]); // only days that exist
  });

  it("counts days where the agency is (as the bell does), or where you are without its zone", () => {
    expect(localDay(0, new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31");
    expect(localDay(1, new Date(2026, 11, 31, 23, 30))).toBe("2027-01-01");
    const utcAfternoon = new Date(Date.UTC(2026, 11, 4, 16, 30)); // already the 5th in Kuala Lumpur
    expect(localDay(0, utcAfternoon, "Asia/Kuala_Lumpur")).toBe("2026-12-05");
    expect(localDay(27, utcAfternoon, "Asia/Kuala_Lumpur")).toBe("2027-01-01");
    expect(localDay(0, utcAfternoon, "Nowhere/Unknown")).toBe(localDay(0, utcAfternoon)); // a zone it does not know: yours
  });

  it("stays open only while /date is still a word of its own", () => {
    expect(dateShortcutStill("Ping /date", 5)).toBe(true);
    expect(dateShortcutStill("Ping /date then", 5)).toBe(true);
    expect(dateShortcutStill("Ping /dated", 5)).toBe(false);
    expect(dateShortcutStill("", 5)).toBe(false);
  });
});

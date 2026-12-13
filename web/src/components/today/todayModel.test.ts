import { describe, expect, it } from "vitest";

import { listOf, ROWS } from "./todayFixtures";
import { draftHint, tag, type TodayItem, without } from "./todayModel";

const interview = ROWS.find((r) => r.kind === "interview") as TodayItem;
const at = (iso: string): TodayItem => ({ ...interview, at: iso });
const now = Date.parse("2026-12-13T08:00:00Z"); // 4 pm in Kuala Lumpur

describe("the Today list's rows", () => {
  it("tags an interview with when it is, in the agency's time zone like the line under it", () => {
    expect(tag(at("2026-12-13T09:30:00Z"), now, "Asia/Kuala_Lumpur")).toMatch(/^Interview 5:30\sPM$/i);
    expect(tag(at("2026-12-13T17:30:00Z"), now, "Asia/Kuala_Lumpur"), "1:30 am there: tomorrow").toBe("Interview tomorrow");
    expect(tag(at("2026-12-21T02:00:00Z"), now, "Asia/Kuala_Lumpur")).toMatch(/^Interview Mon,? (21 Dec|Dec 21)$/);
    expect(tag(ROWS[0] as TodayItem, now), "other rows: their label").toBe("Offer ends");
  });

  it("says a draft is ready, and for whom", () => {
    expect(draftHint(ROWS.find((r) => r.kind === "client_quiet") as TodayItem)).toBe('Chaser drafted: "Hi Mei, Any thoughts on the 3 profiles I shared for the…"');
    const quiet = ROWS.find((r) => r.kind === "client_quiet") as TodayItem;
    expect(draftHint({ ...quiet, kind: "no_feedback" })).toBe("Chaser drafted for Mei Tan");
    expect(draftHint({ ...quiet, draft: { subject: "s", body: "Hi,\n\nx" } })).toBe("Chaser drafted (the job has no client contact yet)");
    expect(draftHint(ROWS.find((r) => r.kind === "lead_follow_up") as TodayItem), "drafted on Leads › Today").toBeNull();
  });

  it("takes a row off at once: the counts lose it, done today or put off gains it", () => {
    const list = listOf(ROWS);
    const offer = ROWS[0] as TodayItem;
    const done = without(list, offer, "done", true);
    expect([done.items.length, done.total, done.counts.all, done.counts.candidates, done.doneToday, done.totalToday]).toEqual([8, 8, 8, 3, 7, 15]);
    const later = without(list, offer, "later", true);
    expect([later.doneToday, later.totalToday, later.putOff]).toEqual([6, 14, 3]);
    expect(without(list, offer, "later", false).putOff, "later today is not put off").toBe(2);
    const clients = without(listOf(ROWS, 6, 2, "clients"), offer, "done", true);
    expect([clients.items.length, clients.total, clients.counts.all], "another filter keeps its rows, the counts follow").toEqual([3, 3, 8]);
  });
});

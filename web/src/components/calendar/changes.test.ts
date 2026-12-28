// An edit saved on an appointment Outlook changed meanwhile: laid on top of it.
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, sentBody } from "../../test-utils";
import { act, onTopOf, saveChange } from "./changes";

type Event = Schemas["CalendarEvent"];
const was: Event = {
  id: "cev_1", version: 3, title: "Catch-up", notes: "Agenda", notesHtml: "<p><b>Agenda</b></p>", location: "Level 12", startsAt: "2027-01-05T02:00:00Z", endsAt: "2027-01-05T03:00:00Z",
  timeZone: "Asia/Kuala_Lumpur", allDay: false, teams: false, attendees: [{ email: "hr@maju.test", name: "Siti" }, { email: "boss@maju.test" }], source: "local", sourceId: null, status: "active",
  syncStatus: "synced", syncError: null, webUrl: null, joinUrl: null, editable: true, outlookChangedAt: null,
};
/** What the form saves when nothing in it is touched. */
const untouched: Schemas["CalendarEventInput"] = { title: "Catch-up", notes: "Agenda", location: "Level 12", startsAt: "2027-01-05T02:00:00.000Z", endsAt: "2027-01-05T03:00:00.000Z",
  timeZone: "Asia/Kuala_Lumpur", allDay: false, teams: false, attendees: [{ email: "hr@maju.test" }, { email: "boss@maju.test" }] };
/** Renamed, moved, given a room, a Teams link and another guest in Outlook meanwhile. */
const now: Event = { ...was, version: 5, title: "Renamed in Outlook", location: "Level 3", notes: "Typed in Outlook", notesHtml: null, teams: true, startsAt: "2027-01-06T05:00:00Z", endsAt: "2027-01-06T06:00:00Z",
  attendees: [{ email: "HR@maju.test", name: "Siti" }, { email: "boss@maju.test" }, { email: "guest@example.test", name: "Guest" }] };

afterEach(() => { vi.restoreAllMocks(); });

describe("an edit on top of what Outlook changed meanwhile", () => {
  it("changes only what was changed in HyPlug", () => {
    expect(onTopOf(now, was, untouched)).toEqual({ title: "Renamed in Outlook", location: "Level 3", notes: "Typed in Outlook", startsAt: now.startsAt, endsAt: now.endsAt,
      timeZone: "Asia/Kuala_Lumpur", allDay: false, teams: true, attendees: now.attendees });
    const typed = onTopOf(now, was, { ...untouched, notes: "Fees", notesHtml: "<p>Fees</p>" });
    expect(typed).toMatchObject({ title: "Renamed in Outlook", notes: "Fees", notesHtml: "<p>Fees</p>", startsAt: now.startsAt });
    expect(onTopOf(now, was, { ...untouched, notes: "", notesHtml: "" })).toMatchObject({ notes: "", notesHtml: "" });
    expect(onTopOf(now, was, { ...untouched, title: "Fees", location: "Level 9" })).toMatchObject({ title: "Fees", location: "Level 9", notes: "Typed in Outlook" });
    expect(onTopOf(now, was, { ...untouched, endsAt: "2027-01-05T04:00:00Z" }), "its time is one thing").toMatchObject({ startsAt: untouched.startsAt, endsAt: "2027-01-05T04:00:00Z" });
  });

  it("adds and takes off people one by one", () => {
    const people = [{ email: "hr@maju.test", optional: true }, { email: "finance@maju.test" }]; // hr@ made optional, boss@ taken off, finance@ added
    expect(onTopOf(now, was, { ...untouched, attendees: people }).attendees).toEqual([{ email: "guest@example.test", name: "Guest" }, ...people]);
  });

  it("saves again once, on top of the newest, when the appointment moved on", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone else changed this calendar event.")).mockResolvedValueOnce(ok(now));
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok(now));
    await saveChange(was, { ...untouched, notes: "Fees", notesHtml: "<p>Fees</p>" });
    expect(get).toHaveBeenCalledWith("/v1/calendar/events/{eventId}", { params: { path: { eventId: "cev_1" } } });
    expect(sentBody(put)).toMatchObject({ version: 3, title: "Catch-up", notes: "Fees" });
    expect(sentBody(put, 1)).toMatchObject({ version: 5, title: "Renamed in Outlook", notes: "Fees" });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("gives any other answer as it is", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue(failure("CALENDAR_NOT_CONNECTED", "Connect Outlook first."));
    const get = vi.spyOn(api, "GET");
    await expect(saveChange(was, untouched)).rejects.toThrow("Connect Outlook first.");
    expect(get).not.toHaveBeenCalled();
  });

  it("cancels the appointment as it is by now", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(now));
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(failure("CONFLICT_STALE_VERSION", "Someone else changed this calendar event.")).mockResolvedValueOnce(ok(now));
    await act(was, "cancel");
    expect(post).toHaveBeenLastCalledWith("/v1/calendar/events/{eventId}/cancel", { params: { path: { eventId: "cev_1" } }, body: { version: 5 } });
  });
});

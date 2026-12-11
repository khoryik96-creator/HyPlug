import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../test-utils";
import { Calendar } from "../../pages/Calendar";
import { movable, movedTimes, stepsFor, whyFixed } from "./blockMove";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const connection: Schemas["OutlookConnection"] = {
  connected: true, ready: true, status: "ok", callbackUrl: "http://app.test/v1/calendar/callback", version: 1, address: "me@agency.test",
  calendarName: null, lastSyncAt: null, error: null, teamsAvailable: true,
};
const at = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const base = {
  version: 3, notes: "Bring the CVs", location: "Room 2", timeZone: "Asia/Kuala_Lumpur", allDay: false, teams: false, attendees: [],
  status: "active", syncStatus: "synced", syncError: null, webUrl: null, joinUrl: null, outlookChangedAt: null, sourceId: null,
} as const;
const mine = { ...base, id: "cev_1", title: "Plan the week", startsAt: at(9), endsAt: at(10), source: "local", editable: true } as unknown as Schemas["CalendarEvent"];
const invited = { ...mine, id: "cev_2", title: "Client call", startsAt: at(13), endsAt: at(13, 30), attendees: [{ email: "hr@maju.test" }] } as unknown as Schemas["CalendarEvent"];
const interview = { ...base, id: "cev_3", title: "Interview: Aina", startsAt: at(15), endsAt: at(16), source: "interview", sourceId: "int_1", editable: false } as unknown as Schemas["CalendarEvent"];
const outlook = { ...base, id: "cev_4", title: "Team lunch", startsAt: at(11), endsAt: at(12), source: "outlook", editable: false } as unknown as Schemas["CalendarEvent"];

function showDay(items: Schemas["CalendarEvent"][], canMoveInterviews = true) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/interviews/{interviewId}"
    ? ok({ id: "int_1", version: 7 })
    : ok({ items, connection }))) as never);
  try { localStorage.setItem("hp.calendarView.usr_1", "day"); } catch { /* the default view then */ }
  renderWithClient(<Calendar userId="usr_1" canMoveInterviews={canMoveInterviews} />);
}

/** Drags the meeting by its body (or its bottom edge) down by dy pixels (64 an hour). */
function drag(block: HTMLElement, dy: number, edge = false, pointerType = "mouse") {
  const target = edge ? block.querySelector(".calendar-event-stretch") as HTMLElement : block;
  fireEvent.pointerDown(target, { button: 0, pointerId: 1, clientX: 50, clientY: 100, pointerType });
  fireEvent.pointerMove(block, { pointerId: 1, clientX: 50, clientY: 100 + dy });
  fireEvent.pointerUp(block, { pointerId: 1, clientX: 50, clientY: 100 + dy });
  fireEvent.click(block); // the click a drag ends with opens nothing
}

describe("moving a meeting on the calendar (1.173.0)", () => {
  it("drags your appointment to a later time, its length kept, and saves it as it was otherwise", async () => {
    showDay([mine, outlook]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(mine));
    const block = (await screen.findByText("Plan the week")).closest("button") as HTMLElement;
    drag(block, 96); // an hour and a half
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/calendar/events/{eventId}");
    expect(sentBody(put)).toEqual({
      title: "Plan the week", notes: "Bring the CVs", location: "Room 2", startsAt: at(10, 30), endsAt: at(11, 30), timeZone: "Asia/Kuala_Lumpur",
      allDay: false, teams: false, version: 3, attendees: [],
    });
    expect(screen.queryByRole("dialog"), "the drag opened nothing").toBeNull();
  });

  it("drags the bottom edge to make it longer, never shorter than 15 minutes", async () => {
    showDay([mine]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(mine));
    drag((await screen.findByText("Plan the week")).closest("button") as HTMLElement, 32, true);
    await waitFor(() => { expect(sentBody(put)).toMatchObject({ startsAt: at(9), endsAt: at(10, 30) }); });
  });

  it("asks before sending attendees the new time, and keeps it where it was on no", async () => {
    showDay([invited]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(invited));
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const block = (await screen.findByText("Client call")).closest("button") as HTMLElement;
    fireEvent.keyDown(block, { key: "ArrowDown", altKey: true }); // 15 minutes later, with keys
    await waitFor(() => { expect(ask).toHaveBeenCalledWith("Send the new time to its attendee? Outlook sends them an update."); });
    expect(put).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert"), "a no is not an error").toBeNull();
  });

  it("moves an interview through the interview, asking when an interviewer is busy then", async () => {
    showDay([interview]);
    const patch = vi.spyOn(api, "PATCH")
      .mockResolvedValueOnce(failure("INTERVIEW_CLASH", "An interviewer already has an interview at that time."))
      .mockResolvedValueOnce(ok({ id: "int_1", version: 8 }));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    drag((await screen.findByText("Interview: Aina")).closest("button") as HTMLElement, -64); // an hour earlier
    await waitFor(() => { expect(patch).toHaveBeenCalledTimes(2); });
    expect(patch.mock.calls[0]?.[0]).toBe("/v1/interviews/{interviewId}");
    expect(sentBody(patch)).toEqual({ version: 7, startsAt: at(14), durationMinutes: 60 });
    expect(sentBody(patch, 1)).toEqual({ version: 7, startsAt: at(14), durationMinutes: 60, ignoreClashes: true });
  });

  it("leaves a meeting made in Outlook where it is, and says where to move it", async () => {
    showDay([outlook]);
    const put = vi.spyOn(api, "PUT");
    const block = (await screen.findByText("Team lunch")).closest("button") as HTMLElement;
    expect(block.title).toContain("Made in Outlook: move it there");
    expect(block.querySelector(".calendar-event-stretch")).toBeNull();
    drag(block, 64);
    expect(put).not.toHaveBeenCalled();
  });
});

describe("moving a meeting: review of 1.173.0", () => {
  it("scrolls, never moves, when a finger swipes over a meeting", async () => {
    showDay([mine]);
    const put = vi.spyOn(api, "PUT");
    drag((await screen.findByText("Plan the week")).closest("button") as HTMLElement, 96, false, "touch");
    expect(put).not.toHaveBeenCalled();
  });

  it("moves again with the version the last move saved, and not while it is saving", async () => {
    const items = [mine];
    showDay(items);
    let answer: (v: unknown) => void = () => undefined;
    const put = vi.spyOn(api, "PUT")
      .mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }) as never)
      .mockResolvedValueOnce(ok({ ...mine, version: 5 }));
    const block = (await screen.findByText("Plan the week")).closest("button") as HTMLElement;
    fireEvent.keyDown(block, { key: "ArrowDown", altKey: true });
    fireEvent.keyDown(block, { key: "ArrowDown", altKey: true }); // while the first is saving: not sent
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(1); });
    const saved = { ...mine, startsAt: at(9, 15), endsAt: at(10, 15), version: 4 };
    items[0] = saved; // what the calendar reads from now on
    answer(ok(saved));
    await new Promise((r) => setTimeout(r, 0));
    await waitFor(() => { fireEvent.keyDown(screen.getByText("Plan the week").closest("button") as HTMLElement, { key: "ArrowDown", altKey: true }); expect(put).toHaveBeenCalledTimes(2); });
    expect(sentBody(put, 1)).toMatchObject({ version: 4, startsAt: at(9, 30) }); // not 3: the version the first move saved
  });

  it("moves a meeting that began the day before in time only, never a day on", async () => {
    const late = { ...mine, id: "cev_9", title: "Night release", startsAt: at(-1), endsAt: at(1) }; // 11 pm yesterday to 1 am
    showDay([late]);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(late));
    drag((await screen.findByText("Night release")).closest("button") as HTMLElement, 16);
    await waitFor(() => { expect(sentBody(put)).toMatchObject({ startsAt: at(-1, 15), endsAt: at(1, 15) }); });
  });

  it("keeps the attendees' names", async () => {
    const named = { ...invited, attendees: [{ email: "hr@maju.test", name: "Siti (HR)" }, { email: "cfo@maju.test", optional: true }] } as unknown as Schemas["CalendarEvent"];
    showDay([named]);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(named));
    fireEvent.keyDown((await screen.findByText("Client call")).closest("button") as HTMLElement, { key: "ArrowDown", altKey: true });
    await waitFor(() => { expect(sentBody(put)).toMatchObject({ attendees: [{ email: "hr@maju.test", name: "Siti (HR)" }, { email: "cfo@maju.test", optional: true }] }); });
  });

  it("leaves interviews where they are for those who may not schedule them", async () => {
    showDay([interview], false);
    const patch = vi.spyOn(api, "PATCH");
    const block = (await screen.findByText("Interview: Aina")).closest("button") as HTMLElement;
    expect(block.title).toContain("Only those who may schedule interviews move them");
    drag(block, 64);
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("the new times", () => {
  it("are in 15-minute steps, the length kept or only the end moved", () => {
    expect(stepsFor(96, 64)).toBe(6);
    expect(stepsFor(-5, 64)).toBe(0);
    const moved = movedTimes("2026-11-18T01:00:00Z", "2026-11-18T02:00:00Z", 2, 1, false);
    expect(moved.end.getTime() - moved.start.getTime()).toBe(3_600_000);
    expect(movedTimes("2026-11-18T01:00:00Z", "2026-11-18T02:00:00Z", -8, 0, true).end.toISOString()).toBe("2026-11-18T01:15:00.000Z");
  });

  it("are for your appointments and interviews only", () => {
    expect(movable(mine)).toBe("appointment");
    expect(movable(interview)).toBe("interview");
    expect(movable(outlook)).toBeNull();
    expect(movable({ ...mine, allDay: true })).toBeNull();
    expect(movable({ ...mine, status: "cancelled" })).toBeNull();
    expect(whyFixed({ ...outlook, source: "booking" })).toBe("Booked by the candidate: reschedule it from the booking");
  });
});

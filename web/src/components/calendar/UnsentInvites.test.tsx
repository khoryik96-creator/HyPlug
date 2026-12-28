// The invites to come that Outlook does not have as they are in HyPlug: named
// above the calendar with the reason, and sent from there.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient } from "../../test-utils";
import { Calendar } from "../../pages/Calendar";

type Event = Schemas["CalendarEvent"];
const connection: Schemas["OutlookConnection"] = { connected: true, ready: true, status: "ok", callbackUrl: "http://app.test/v1/calendar/callback", version: 1,
  address: "recruiter@agency.test", calendarName: null, lastSyncAt: null, error: null, teamsAvailable: true };
const TEXT = "Some of this invite's text is not in Outlook. Send it again so that everyone gets it.";
const DELETED = "This was deleted in Outlook, so your change was not sent. Send it again to put it back, or cancel it here.";
const invite = (id: string, title: string, more: Partial<Event> = {}): Event => {
  const start = new Date(); start.setDate(start.getDate() + 3); start.setHours(10, 0, 0, 0);
  return { id, version: 4, title, startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3_600_000).toISOString(), timeZone: "Asia/Kuala_Lumpur",
    notes: "Agenda: open roles", notesHtml: null, location: "", attendees: [{ email: "hr@maju.test" }], allDay: false, teams: false, source: "local", sourceId: null,
    status: "active", syncStatus: "failed", syncError: TEXT, webUrl: null, joinUrl: null, editable: true, outlookChangedAt: null, ...more };
};
const catchUp = invite("cev_1", "Catch-up with Maju Foods");
const interview = invite("cev_2", "Interview: Dana Lim", { source: "interview_invitation", sourceId: "int_1", teams: true, editable: false, syncError: "Outlook did not take the people of this invite, so nobody was invited. Send it again." });
const deleted = invite("cev_3", "Fees with Bluewater", { syncStatus: "conflict", syncError: DELETED });
const slow = invite("cev_4", "Site visit", { syncStatus: "pending", syncError: null });

/** The server: what is not in Outlook now (change it to have it read next). */
const server = { unsent: [] as Event[], connection, items: [] as Event[] };
beforeEach(() => {
  Object.assign(server, { unsent: [], connection, items: [] });
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/interviews/{interviewId}" ? { id: "int_1", version: 9 } : { ...server }))) as never);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

const list = () => screen.findByRole("region", { name: "Invites not in Outlook" });
const rows = (box: HTMLElement) => within(box).getAllByRole("listitem").map((li) => li.querySelector("button")?.textContent);

describe("invites not in Outlook", () => {
  it("names each with its reason, and a click on its row opens it", async () => {
    server.unsent = [catchUp, interview, deleted, slow, invite("cev_6", "Call Dana Lim", { attendees: [] })];
    renderWithClient(<Calendar canMoveInterviews />);
    const box = await list();
    expect(box.textContent).toContain("5 upcoming invites are not in Outlook as they are here");
    expect(rows(box), "three, until all are asked for").toEqual(["Catch-up with Maju Foods", "Interview: Dana Lim", "Fees with Bluewater"]);
    fireEvent.click(within(box).getByRole("button", { name: "Show all 5" }));
    expect(rows(box)).toHaveLength(5);
    expect(box.textContent).toContain(TEXT);
    expect(box.textContent).toContain("Waiting for Outlook. It goes out by itself.");
    expect(within(box).queryByRole("button", { name: "Send again: Site visit" }), "nothing to press for one on its way").toBeNull();
    const again = (title: string) => within(box).getByRole("button", { name: `Send again: ${title}` }).className;
    expect(again("Catch-up with Maju Foods"), "people wait for it").toBe("small-button send-again");
    expect(again("Interview: Dana Lim")).toBe("small-button send-again");
    expect(again("Call Dana Lim"), "a reminder of your own").toBe("small-button");
    fireEvent.click(within(box).getByRole("button", { name: "Fees with Bluewater" }));
    const details = screen.getByRole("dialog", { name: "Appointment details" });
    expect(within(details).getByRole("alert").textContent).toBe(DELETED);
    expect(within(details).getByRole("button", { name: "Send again" })).toBeTruthy();
  });

  it("sends all at once but what needs a decision, an interview's through its interview", async () => {
    server.unsent = [catchUp, interview, deleted];
    const post = vi.spyOn(api, "POST").mockImplementation((() => { server.unsent = [deleted]; return Promise.resolve(ok({})); }) as never);
    renderWithClient(<Calendar canMoveInterviews />);
    fireEvent.click(within(await list()).getByRole("button", { name: "Send 2 of 3" }));
    await waitFor(async () => { expect(rows(await list())).toEqual(["Fees with Bluewater"]); });
    expect(post.mock.calls).toEqual([
      ["/v1/calendar/events/{eventId}/retry", { params: { path: { eventId: "cev_1" } }, body: { version: 4 } }],
      ["/v1/interviews/{interviewId}/outlook-invitation", { params: { path: { interviewId: "int_1" } }, body: { version: 9, teams: true, reminderMinutes: 15 } }],
    ]);
    expect((await list()).textContent).toContain("1 upcoming invite is not in Outlook as it is here");
  });

  it("sends the others when one cannot go, and says why it did not on its own row", async () => {
    server.unsent = [catchUp, invite("cev_5", "Career fair")];
    const post = vi.spyOn(api, "POST").mockResolvedValueOnce(failure("CALENDAR_NOT_CONNECTED", "Connect Outlook first.")).mockResolvedValueOnce(ok({}));
    renderWithClient(<Calendar />);
    fireEvent.click(within(await list()).getByRole("button", { name: "Send all" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Connect Outlook first.");
    expect(alert.closest("li")?.textContent, "the one it is about").toContain("Catch-up with Maju Foods");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("says a sent one is on its way, then looks whether it got there", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server.unsent = [catchUp];
    vi.spyOn(api, "POST").mockImplementation((() => { server.unsent = []; return Promise.resolve(ok({})); }) as never);
    renderWithClient(<Calendar />);
    const box = await list();
    expect(within(box).queryByRole("button", { name: "Send all" }), "one has its own button").toBeNull();
    fireEvent.click(within(box).getByRole("button", { name: "Send again: Catch-up with Maju Foods" }));
    expect(await screen.findByText("On the way to Outlook…")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Invites not in Outlook" })).toBeNull();
    server.unsent = [catchUp]; // Outlook did not take it this time either
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(rows(await list())).toEqual(["Catch-up with Maju Foods"]);
    expect(screen.queryByText("On the way to Outlook…")).toBeNull();
  });

  it("asks for the sign-in first when Outlook must be connected again", async () => {
    server.unsent = [catchUp, deleted];
    server.connection = { ...connection, status: "reconnect" };
    renderWithClient(<Calendar />);
    const box = await list();
    expect(box.textContent).toContain("Press Reconnect on your Outlook connection first.");
    expect(within(box).queryByRole("button", { name: /^Send/ })).toBeNull();
  });

  it("leaves an interview's invitation to who may send it", async () => {
    server.unsent = [interview];
    renderWithClient(<Calendar />);
    const box = await list();
    expect(within(box).queryByRole("button", { name: /^Send/ })).toBeNull();
    fireEvent.click(within(box).getByRole("button", { name: "Interview: Dana Lim" }));
    expect(screen.queryByRole("button", { name: "Send again" })).toBeNull();
  });

  it("is not there when everything is in Outlook, or none is connected", async () => {
    renderWithClient(<Calendar />);
    await screen.findByText(/Refreshes every 5 minutes/);
    expect(screen.queryByRole("region", { name: "Invites not in Outlook" })).toBeNull();
  });

  it("marks such an invite in every view of the calendar", async () => {
    const start = new Date(); start.setHours(9, 0, 0, 0);
    const today = { startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3_600_000).toISOString() };
    server.items = [invite("cev_1", "Catch-up", today), invite("cev_6", "Sent one", { ...today, syncStatus: "synced", syncError: null })];
    renderWithClient(<Calendar />);
    for (const view of ["Month", "Week", "Day", "Agenda"]) {
      fireEvent.click(await screen.findByRole("button", { name: view }));
      const marks = await screen.findAllByRole("img", { name: "Not in Outlook as it is here" });
      expect(marks.map((m) => m.closest("button")?.textContent), view).toEqual([expect.stringContaining("Catch-up")]);
    }
  });
});

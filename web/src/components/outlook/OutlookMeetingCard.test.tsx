import { useQuery } from "@tanstack/react-query";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { failure, ok, renderWithClient, sentBody } from "../../test-utils";
import { meetingWhen, OutlookMeetingCard } from "./OutlookMeetingCard";
import { OutlookReadingPane } from "./OutlookReadingPane";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Made-up people and places only.
const meeting = (over: Partial<Schemas["OutlookMeeting"]> = {}): Schemas["OutlookMeeting"] => ({
  kind: "request", title: "Quarterly review with Northwind Trading Sdn Bhd", start: "2026-12-22T02:30:00Z", end: "2026-12-22T03:30:00Z",
  allDay: false, timeZone: "Singapore Standard Time", location: "Level 3 Café", organizer: { name: "Dana Lim", address: "dana.lim@northwind.test" },
  responseRequested: true, response: "none", cancelled: false, inCalendar: true, ...over,
});

const body = (m: Schemas["OutlookMeeting"] | null): Schemas["OutlookMessageBody"] => ({
  text: "Agenda: hiring plan for 2027.", truncated: false, html: null, blockedImages: 0, missingPictures: 0,
  from: { name: "Dana Lim", address: "dana.lim@northwind.test" }, to: [{ name: "Arif Rahman", address: "arif@hyplug.test" }], cc: [],
  sentAt: "2026-12-21T01:00:00Z", importance: "normal", meeting: m,
});

/** The card as the reading pane shows it: from the message's body, which an answer updates. */
function Card({ start }: { start: Schemas["OutlookMeeting"] }) {
  const { data } = useQuery({ queryKey: ["outlook", "body", "omg_invite"], queryFn: () => Promise.resolve(body(start)), staleTime: Infinity });
  return data?.meeting ? <OutlookMeetingCard messageId="omg_invite" meeting={data.meeting} timeZone="Asia/Kuala_Lumpur" /> : null;
}

describe("a meeting invitation in Outlook Mail", () => {
  it("says when, where and who organises it, in the reader's time zone", async () => {
    renderWithClient(<Card start={meeting()} />);
    const card = await screen.findByRole("region", { name: "Meeting invitation" });
    expect(within(card).getByText("Quarterly review with Northwind Trading Sdn Bhd")).toBeTruthy();
    expect(within(card).getByText("Tue 22 Dec 2026, 10:30–11:30 AM")).toBeTruthy();
    expect(within(card).getByText("Level 3 Café")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Get directions" }).getAttribute("href")).toContain("query=Level%203%20Caf%C3%A9");
    expect(within(card).getByText("Organiser: Dana Lim")).toBeTruthy();
    for (const name of ["Accept", "Tentative", "Decline"]) expect(within(card).getByRole("button", { name })).toBeTruthy();
  });

  it("accepts: the buttons wait with a spinner while Microsoft answers, then it says so, with Change response", async () => {
    let answer: (() => void) | undefined;
    const post = vi.spyOn(api, "POST").mockImplementation(() => new Promise((resolve) => { answer = () => { resolve(ok(meeting({ response: "accepted" }))); }; }) as never);
    renderWithClient(<Card start={meeting()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    await waitFor(() => { expect(screen.getByRole("button", { name: "Accept" }).hasAttribute("disabled")).toBe(true); });
    expect(screen.getByRole("button", { name: "Decline" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector(".outlook-meeting-spinner")).not.toBeNull();
    expect(post).toHaveBeenCalledWith("/v1/outlook/messages/{messageId}/invitation", expect.objectContaining({ params: { path: { messageId: "omg_invite" } } }));
    expect(sentBody(post)).toEqual({ answer: "accept" });
    answer?.();
    expect(await screen.findByText(/You accepted/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();

    // Changed to a decline, with a note for the organiser.
    post.mockResolvedValue(ok(meeting({ response: "declined", inCalendar: false })));
    fireEvent.click(screen.getByRole("button", { name: "Change response" }));
    expect(screen.getByRole("button", { name: "Accept" }).getAttribute("aria-pressed")).toBe("true"); // the answer given
    expect(screen.getByRole("button", { name: "Decline" }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    fireEvent.change(screen.getByRole("textbox", { name: /Note to the organiser/ }), { target: { value: " Clashing with an interview, sorry. " } });
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect(await screen.findByText(/You declined/)).toBeTruthy();
    expect(sentBody(post, 1)).toEqual({ answer: "decline", comment: "Clashing with an interview, sorry." });
    // Outlook took it out of the calendar: no Change response, no buttons, no "no longer in your calendar".
    expect(screen.queryByRole("button", { name: "Change response" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.queryByText("This meeting is no longer in your calendar.")).toBeNull();
  });

  it("offers no Change response once declined, even if the calendar still held it", () => {
    renderWithClient(<OutlookMeetingCard messageId="omg_invite" meeting={meeting({ response: "declined" })} />);
    expect(screen.getByText(/You declined/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows why an answer was not sent, and lets it be tried again", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(failure("OUTLOOK_NO_CALENDAR", "Answering an invitation uses your Outlook calendar. Connect Outlook in Calendar.", undefined, 409));
    renderWithClient(<Card start={meeting()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Tentative" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Connect Outlook in Calendar");
    expect(screen.getByRole("button", { name: "Tentative" }).hasAttribute("disabled")).toBe(false);
  });

  it("shows an answer already given, a cancellation, and a meeting gone from the calendar without buttons", async () => {
    renderWithClient(<Card start={meeting({ response: "tentative" })} />);
    expect(await screen.findByText(/You tentatively accepted/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change response" })).toBeTruthy();
    cleanup();

    renderWithClient(<OutlookMeetingCard messageId="omg_invite" meeting={meeting({ kind: "cancellation", cancelled: true })} />);
    const card = screen.getByRole("region", { name: "Cancelled meeting" });
    expect(within(card).getByText("The organiser cancelled this meeting.")).toBeTruthy();
    expect(within(card).queryByRole("button")).toBeNull();
    cleanup();

    renderWithClient(<OutlookMeetingCard messageId="omg_invite" meeting={meeting({ inCalendar: false })} />);
    expect(screen.getByText("This meeting is no longer in your calendar.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("shows above the message in the reading pane, and not for other messages", async () => {
    const message: Schemas["OutlookMessage"] = {
      id: "omg_invite", folderId: "omf_inbox", conversation: "thread", subject: "Quarterly review with Northwind Trading Sdn Bhd", sender: "dana.lim@northwind.test",
      senderName: "Dana Lim", flagged: false, participants: [], receivedAt: "2026-12-21T01:00:00Z", isRead: true, isDraft: false, hasAttachments: false, webUrl: null,
    };
    const pane = (id: string) => <OutlookReadingPane message={{ ...message, id }} folders={[]} linked={false} canImportCv={false} onThread={() => undefined} onOpenDraft={() => undefined} />;
    vi.spyOn(api, "GET").mockImplementation(((_: string, init: { params: { path: { messageId: string } } }) =>
      Promise.resolve(ok(body(init.params.path.messageId === "omg_invite" ? meeting() : null)))) as never);
    renderWithClient(pane("omg_invite"));
    const card = await screen.findByRole("region", { name: "Meeting invitation" });
    const text = screen.getByText("Agenda: hiring plan for 2027.");
    expect(card.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    renderWithClient(pane("omg_plain"));
    await screen.findByText("Agenda: hiring plan for 2027.");
    expect(screen.queryByRole("region", { name: "Meeting invitation" })).toBeNull();
  });
});

describe("meetingWhen", () => {
  const kl = "Asia/Kuala_Lumpur";
  it("says a meeting's time as Outlook does", () => {
    expect(meetingWhen({ start: "2026-12-22T02:30:00Z", end: "2026-12-22T03:30:00Z", allDay: false }, kl)).toBe("Tue 22 Dec 2026, 10:30–11:30 AM");
    expect(meetingWhen({ start: "2026-12-22T03:30:00Z", end: "2026-12-22T05:00:00Z", allDay: false }, kl)).toBe("Tue 22 Dec 2026, 11:30 AM–1:00 PM");
    expect(meetingWhen({ start: "2026-12-22T14:00:00Z", end: "2026-12-23T02:00:00Z", allDay: false }, kl)).toBe("Tue 22 Dec 2026, 10:00 PM – Wed 23 Dec 2026, 10:00 AM");
  });
  it("says an all-day meeting by its days, whatever the reader's zone", () => {
    expect(meetingWhen({ start: "2026-12-22T00:00:00Z", end: "2026-12-23T00:00:00Z", allDay: true }, "America/Los_Angeles")).toBe("Tue 22 Dec 2026, all day");
    expect(meetingWhen({ start: "2026-12-22T00:00:00Z", end: "2026-12-25T00:00:00Z", allDay: true }, kl)).toBe("Tue 22 Dec 2026 – Thu 24 Dec 2026, all day");
  });
});

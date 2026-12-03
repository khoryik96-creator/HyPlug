// Searching the calendar for invites, past and upcoming: the matches show as
// cards in place of the calendar; a card opens the invite; its clock button
// shows that day; Past and Upcoming narrow them.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../../api/client";
import { ok, renderWithClient } from "../../test-utils";
import { Calendar } from "../../pages/Calendar";
import { Marked } from "./CalendarSearch";

type Event = Schemas["CalendarEvent"];
const connection: Schemas["OutlookConnection"] = { connected: true, ready: true, status: "ok", callbackUrl: "http://app.test/v1/calendar/callback", version: 1,
  address: "recruiter@agency.test", calendarName: null, lastSyncAt: null, error: null, teamsAvailable: true };
const at = (days: number) => new Date(Date.now() + days * 86_400_000);
const event = (id: string, title: string, days: number, more: Partial<Event> = {}): Event => ({
  id, version: 1, title, startsAt: at(days).toISOString(), endsAt: new Date(at(days).getTime() + 3_600_000).toISOString(), timeZone: "Asia/Kuala_Lumpur",
  notes: "", location: "", attendees: [], allDay: false, teams: false, source: "local", sourceId: null, status: "active", syncStatus: "local", syncError: null,
  webUrl: null, joinUrl: null, editable: true, outlookChangedAt: null, ...more,
});
const FOUND = [
  event("cev_1", "Contoh Fintech intake call", 3, { source: "outlook", attendees: [{ email: "siti.aminah@contohfintech.example", name: "Siti Aminah" }],
    location: "Teams", webUrl: "https://outlook.office.com/calendar/item/1", editable: false }),
  event("cev_2", "Kevin Tan · Contoh Fintech", -40, { source: "interview" }),
];

/** The server: the month's events (none) and the invites found. */
function server(found: Event[] = FOUND) {
  return vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/calendar/events/search" ? { items: found, more: false } : { items: [], connection },
  ))) as never);
}
const box = () => screen.getByRole<HTMLInputElement>("searchbox", { name: "Search invites" });
const cards = () => screen.getAllByRole("article");

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; });

describe("searching the calendar for invites", () => {
  it("shows the invites found as cards in place of the calendar, and a card opens the invite", async () => {
    const get = server();
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    fireEvent.change(box(), { target: { value: "c" } });
    expect(screen.queryByLabelText("Invites found")).toBeNull(); // one letter: the calendar stays
    fireEvent.change(box(), { target: { value: "contoh" } });
    await waitFor(() => { expect(cards()).toHaveLength(2); });
    expect(get).toHaveBeenCalledWith("/v1/calendar/events/search", { params: { query: { q: "contoh" } } });
    expect(screen.getByRole("status").textContent).toBe("2 invites"); // the count alone is read out
    expect(screen.getByRole("region", { name: "Invites found" })).toBeTruthy();
    const first = cards()[0];
    if (!first) throw new Error("no card");
    expect(first.textContent).toContain("Outlook");
    expect(first.textContent).toContain("Siti Aminah · Teams");
    expect(first.querySelector("mark")?.textContent).toBe("Contoh");

    fireEvent.click(within(first).getByRole("button", { name: /Contoh Fintech intake call/ }));
    const invite = await screen.findByRole("heading", { name: "Contoh Fintech intake call" });
    expect(invite).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open in Outlook" }).getAttribute("href")).toBe("https://outlook.office.com/calendar/item/1");
  });

  it("narrows to past or upcoming invites", async () => {
    server();
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    fireEvent.change(box(), { target: { value: "contoh" } });
    await waitFor(() => { expect(cards()).toHaveLength(2); });
    fireEvent.click(screen.getByRole("button", { name: "Past" }));
    expect(cards().map((c) => c.querySelector(".calendar-hit-open")?.textContent)).toEqual(["Kevin Tan · Contoh Fintech"]);
    fireEvent.click(screen.getByRole("button", { name: "Upcoming" }));
    expect(cards().map((c) => c.querySelector(".calendar-hit-open")?.textContent)).toEqual(["Contoh Fintech intake call"]);
  });

  it("shows an invite's day in the calendar from its card, the search cleared", async () => {
    server();
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    fireEvent.change(box(), { target: { value: "kevin" } });
    await waitFor(() => { expect(cards()).toHaveLength(2); });
    fireEvent.click(screen.getAllByRole("button", { name: /^Show .* in the calendar$/ })[1] as HTMLElement);
    expect(box().value).toBe("");
    expect(screen.queryByLabelText("Invites found")).toBeNull();
    expect(screen.getByRole("button", { name: "Day" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(at(-40).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  });

  it("says when nothing matches, and where it looked", async () => {
    server([]);
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    fireEvent.change(box(), { target: { value: "nobody" } });
    expect(await screen.findByText(/No invites match “nobody”/)).toBeTruthy();
    expect(screen.getByText(/Outlook invites since you connected Outlook/)).toBeTruthy();
  });

  it("marks an invite cancelled in HyPlug (Outlook not yet told) as cancelled", async () => {
    server([event("cev_3", "Contoh lunch", 2, { status: "cancelled", syncStatus: "pending" })]);
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    fireEvent.change(box(), { target: { value: "lunch" } });
    await waitFor(() => { expect(cards()).toHaveLength(1); });
    expect(cards()[0]?.className).toContain("cancelled");
    expect(cards()[0]?.textContent).toContain("Cancelled");
  });

  it("goes back to the calendar with the clear button, or by going to a period or a view", async () => {
    server();
    renderWithClient(<Calendar />);
    await screen.findByRole("button", { name: "Month" });
    for (const leave of ["Clear the search", "Go to today", "Week", "Next period"]) {
      fireEvent.change(box(), { target: { value: "contoh" } });
      await waitFor(() => { expect(cards()).toHaveLength(2); });
      if (leave === "Go to today") fireEvent.click(screen.getByRole("button", { name: "Today" })); // Today opens a small month (1.112.0)
      fireEvent.click(screen.getByRole("button", { name: leave }));
      expect(box().value, leave).toBe("");
      expect(screen.queryByRole("region", { name: "Invites found" }), leave).toBeNull();
    }
  });

  it("marks every word typed, whatever its letters", () => {
    expect(renderToStaticMarkup(<Marked text="Call (C++) with Siti" words={["c++", "siti"]} />)).toBe("Call (<mark>C++</mark>) with <mark>Siti</mark>");
    expect(renderToStaticMarkup(<Marked text="Nothing" words={[""]} />)).toBe("Nothing");
  });
});

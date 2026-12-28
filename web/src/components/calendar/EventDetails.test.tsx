import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { type Schemas } from "../../api/client";
import { renderWithClient } from "../../test-utils";
import { dateLabel, timeLabel } from "./dates";
import { EventDetails } from "./EventDetails";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const invitation: Schemas["CalendarEvent"] = {
  id: "cev_1", version: 3, title: "Final interview with the panel", startsAt: "2026-12-02T02:00:00Z", endsAt: "2026-12-02T03:15:00Z",
  notes: "Bring two forms of ID.", location: "Level 12, Orbit Tower", timeZone: "UTC", allDay: false, teams: false,
  attendees: [{ email: "nadia@example.test" }, { email: "panel.guest@example.test" }], source: "interview_invitation",
  sourceId: "intv_1", status: "active", syncStatus: "synced", syncError: null, webUrl: null, joinUrl: null, editable: false,
  outlookChangedAt: "2026-11-24T06:30:00Z",
};
const none = () => undefined;

it("says when an interview invitation was changed in Outlook, and that Outlook's changes are taken in", () => {
  renderWithClient(<EventDetails event={invitation} onClose={none} onEdit={none} onChanged={none} />);
  const when = `${dateLabel(new Date(invitation.outlookChangedAt ?? ""))} ${timeLabel(invitation.outlookChangedAt ?? "")}`;
  expect(screen.getByText(`Changed in Outlook ${when}`)).toBeTruthy();
  expect(screen.getByText(/panel\.guest@example\.test/)).toBeTruthy();
  expect(screen.getByText("Changes made in Outlook are taken into the interview on the next refresh. Cancel it in HyPlug.")).toBeTruthy();
});

it("links a reminder's notes back to the candidate in HyPlug, and leaves any other address as text", () => {
  const onClose = vi.fn();
  const notes = `A reminder Bola set for you.\nDana Lim: ${window.location.origin}/#/candidates/cand_dana\nhttps://example.test/#/candidates/cand_dana`;
  renderWithClient(<EventDetails event={{ ...invitation, source: "local", outlookChangedAt: null, notes }} onClose={onClose} onEdit={none} onChanged={none} />);
  const link = screen.getByRole("link", { name: "Open in HyPlug" });
  expect(link.getAttribute("href")).toBe("#/candidates/cand_dana");
  expect(screen.getAllByRole("link")).toHaveLength(1);
  fireEvent.click(link);
  expect(onClose).toHaveBeenCalled();
});

it("says nothing about Outlook changes for a meeting never changed there", () => {
  renderWithClient(<EventDetails event={{ ...invitation, source: "interview", outlookChangedAt: null }} onClose={none} onEdit={none} onChanged={none} />);
  expect(screen.queryByText(/Changed in Outlook/)).toBeNull();
  expect(screen.getByText("Change this meeting in its HyPlug interview or booking link.")).toBeTruthy();
});

it("says that only the first 100 people of a big Outlook appointment are listed", () => {
  const people = Array.from({ length: 100 }, (_, i) => ({ email: `guest${i}@example.test` })), said = "The first 100 people (Outlook has everyone):";
  renderWithClient(<EventDetails event={{ ...invitation, source: "outlook", outlookChangedAt: null, attendees: people }} onClose={none} onEdit={none} onChanged={none} />);
  expect(screen.getByText(said)).toBeTruthy();
  cleanup();
  renderWithClient(<EventDetails event={{ ...invitation, source: "outlook", outlookChangedAt: null }} onClose={none} onEdit={none} onChanged={none} />);
  expect(screen.queryByText(said)).toBeNull();
});

it("makes Send again stand out while people wait for the invite, not on a reminder or placeholder of your own", () => {
  const button = (event: Partial<Schemas["CalendarEvent"]>) => {
    cleanup();
    renderWithClient(<EventDetails event={{ ...invitation, source: "local", syncStatus: "failed", syncError: "Outlook did not take it.", ...event }} canSendInterviews onClose={none} onEdit={none} onChanged={none} />);
    return screen.getByRole("button", { name: "Send again" }).className;
  };
  expect(button({})).toBe("send-again");
  expect(button({ source: "interview_invitation", attendees: [] }), "its candidate waits, whoever is on it").toBe("send-again");
  expect(button({ attendees: [] }), "a reminder Bola set").toBe("");
});

// Mail and the calendar switch between their full page and the dock, both
// ways, and the top bar's icon just clicked lights up.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { App } from "./App";
import { clearToken, setToken } from "./auth";
import { ok, RECRUITER, testCandidate, testFieldSettings, testMe } from "./test-utils";

afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
  window.location.hash = "";
  localStorage.removeItem(`hp.calendarView.${testMe([]).user.id}`);
});

const alice = testCandidate({ id: "cand_aaaaaaaaaaaaaaaaaaaaaaaaaa", firstName: "Alice", fullName: "Alice Tan", email: "alice@example.com" });

describe("docking", () => {
  it("switches the mail between its full page and the dock, both ways", async () => {
    mailAndCalendar();
    const candidateHash = `#/candidates/${alice.id}`;
    window.location.hash = candidateHash;
    render(<App />);
    await screen.findByRole("button", { name: "Edit profile" });
    window.location.hash = "#/outlook";
    const actions = await screen.findByRole("toolbar", { name: "Outlook actions" });
    fireEvent.click(within(actions).getByRole("button", { name: "Dock mail" }));
    const dock = await screen.findByRole("complementary", { name: "Mail dock" });
    await waitFor(() => { expect(window.location.hash, "back to the page before").toBe(candidateHash); });
    const full = within(dock).getByRole("link", { name: "Open full mail" });
    expect(full.getAttribute("href")).toBe("#/outlook");
    fireEvent.click(full);
    window.location.hash = "#/outlook"; // what the link does in a browser
    await screen.findByRole("toolbar", { name: "Outlook actions" });
    expect(screen.queryByRole("complementary", { name: "Mail dock" })).toBeNull();
    window.location.hash = candidateHash;
    await screen.findByRole("button", { name: "Edit profile" });
    expect(screen.queryByRole("complementary", { name: "Mail dock" }), "switched to the full page: not docked again").toBeNull();
  });

  it("switches the calendar between its full page and the dock, both ways", async () => {
    mailAndCalendar();
    window.location.hash = "#/candidates";
    render(<App />);
    window.location.hash = "#/calendar";
    const page = await screen.findByRole("heading", { name: "Calendar" });
    fireEvent.click(screen.getByRole("button", { name: "Dock calendar" }));
    const dock = await screen.findByRole("complementary", { name: "Calendar dock" });
    await waitFor(() => { expect(window.location.hash, "back to the page before").toBe("#/candidates"); });
    expect(page.isConnected).toBe(false);
    const full = within(dock).getByRole("link", { name: "Open full calendar" });
    expect(full.getAttribute("href")).toBe("#/calendar");
    fireEvent.click(full);
    window.location.hash = "#/calendar";
    await screen.findByRole("heading", { name: "Calendar" });
    window.location.hash = "#/candidates";
    await waitFor(() => { expect(screen.queryByRole("heading", { name: "Calendar" })).toBeNull(); });
    expect(screen.queryByRole("complementary", { name: "Calendar dock" }), "switched to the full page: not docked again").toBeNull();
  });

  it("docks to the dashboard when the full page was the first one opened", async () => {
    mailAndCalendar();
    window.location.hash = "#/outlook";
    render(<App />);
    fireEvent.click(within(await screen.findByRole("toolbar", { name: "Outlook actions" })).getByRole("button", { name: "Dock mail" }));
    await screen.findByRole("complementary", { name: "Mail dock" });
    expect(window.location.hash).toBe("#/");
  });

  it("lights up the top bar's icon just clicked, for a few seconds", async () => {
    mailAndCalendar();
    render(<App />);
    const calendar = await screen.findByRole("link", { name: /^Calendar$/ });
    const dockMail = screen.getByRole("button", { name: "Dock mail" });
    expect(calendar.hasAttribute("data-glow")).toBe(false);
    fireEvent.click(calendar);
    expect(calendar.hasAttribute("data-glow")).toBe(true);
    fireEvent.click(dockMail);
    expect(dockMail.hasAttribute("data-glow")).toBe(true);
  });
});

/** Signed in with mail and the calendar; the pages' data answered. */
function mailAndCalendar() {
  const permissions = [...RECRUITER, "calendars:use", "emails:send"] as const;
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe([...permissions])));
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(alice));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/calendar/events") return Promise.resolve(ok({ items: [] }));
    if (path === "/v1/outlook/mail") {
      return Promise.resolve(ok({ connected: true, enabled: true, syncing: false, error: null, nextOffset: null,
        folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 0 }], items: [] }));
    }
    return Promise.resolve(ok({ items: [], total: 0 }));
  }) as never);
  setToken("test-token");
}

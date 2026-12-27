// Mail and the calendar switch between their full page and the dock, both
// ways, and the top bar's icon just clicked lights up.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { App } from "./App";
import { clearToken, setToken } from "./auth";
import { ok, RECRUITER, testCandidate, testFieldSettings, testMe, wideScreen } from "./test-utils";

beforeEach(wideScreen);
afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
    await screen.findByRole("button", { name: "Edit profile" }, { timeout: 5000 }); // the first page opened loads its code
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

  it("goes to the profile, not to an emptied call page, when the call written there is saved meanwhile", async () => {
    mailAndCalendar();
    let saved: (v: never) => void = () => undefined;
    vi.spyOn(api, "POST").mockImplementation((() => new Promise((resolve) => { saved = resolve; })) as never);
    const profile = `#/candidates/${alice.id}`, call = `${profile}/update-call`;
    window.location.hash = call;
    render(<App />);
    fireEvent.input(await screen.findByLabelText("Other notes", {}, { timeout: 5000 }), { target: { value: "Call back Monday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(api.POST).toHaveBeenCalledTimes(1); });
    window.location.hash = "#/outlook";
    const actions = await screen.findByRole("toolbar", { name: "Outlook actions" });
    await act(async () => { saved(ok({ id: "note_1" })); await Promise.resolve(); });
    fireEvent.click(within(actions).getByRole("button", { name: "Dock mail" }));
    await screen.findByRole("complementary", { name: "Mail dock" });
    await waitFor(() => { expect(window.location.hash).toBe(profile); });
    // Opened again for another call and left for the full page: docking goes back to that one.
    window.location.hash = call;
    fireEvent.input(await screen.findByLabelText("Other notes"), { target: { value: "A second call" } });
    window.location.hash = "#/outlook";
    fireEvent.click(await screen.findByRole("button", { name: "Dock mail" }));
    await waitFor(() => { expect(window.location.hash).toBe(call); });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Other notes").value).toBe("A second call");
  });

  it("docks to the dashboard when the full page was the first one opened", async () => {
    mailAndCalendar();
    window.location.hash = "#/outlook";
    render(<App />);
    fireEvent.click(within(await screen.findByRole("toolbar", { name: "Outlook actions" })).getByRole("button", { name: "Dock mail" }));
    await screen.findByRole("complementary", { name: "Mail dock" });
    expect(window.location.hash).toBe("#/");
  });

  it("offers to dock the mail or the calendar from a menu under its top-bar icon", async () => {
    mailAndCalendar();
    const candidateHash = `#/candidates/${alice.id}`;
    window.location.hash = candidateHash;
    render(<App />);
    await screen.findByRole("button", { name: "Edit profile" });
    const outlook = screen.getByRole("link", { name: "Outlook" });
    const options = (name: string) => screen.queryByRole("group", { name: `${name} options` });
    expect(options("Outlook"), "no menu until pointed at").toBeNull();
    fireEvent.mouseEnter(outlook);
    const menu = options("Outlook") as HTMLElement;
    expect(within(menu).getAllByRole("button").map((b) => b.textContent), "only Dock: a click on the icon opens the full mail").toEqual(["Dock"]);
    fireEvent.click(within(menu).getByRole("button", { name: "Dock" }));
    await screen.findByRole("complementary", { name: "Mail dock" });
    expect(window.location.hash, "beside the page shown").toBe(candidateHash);
    expect(options("Outlook"), "closed on choosing").toBeNull();
    fireEvent.mouseEnter(outlook);
    fireEvent.click(within(options("Outlook") as HTMLElement).getByRole("button", { name: "Close dock" }));
    expect(screen.queryByRole("complementary", { name: "Mail dock" })).toBeNull();
    // The keyboard: moving to the icon opens its menu, Escape closes it.
    const calendar = screen.getByRole("link", { name: /^Calendar$/ });
    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => { calendar.focus(); });
    expect(within(options("Calendar") as HTMLElement).getByRole("button", { name: "Dock" })).toBeTruthy();
    fireEvent.keyDown(calendar, { key: "Escape" });
    expect(options("Calendar")).toBeNull();
    // From the full calendar, docking it goes back to the page before, with the dock beside it.
    window.location.hash = "#/calendar";
    await screen.findByRole("heading", { name: "Calendar" });
    fireEvent.mouseEnter(calendar);
    fireEvent.click(within(options("Calendar") as HTMLElement).getByRole("button", { name: "Dock" }));
    await screen.findByRole("complementary", { name: "Calendar dock" });
    await waitFor(() => { expect(window.location.hash).toBe(candidateHash); });
  });

  it("lights up the top bar's icon just clicked, and Outlook's buttons, for a few seconds", async () => {
    mailAndCalendar();
    render(<App />);
    const calendar = await screen.findByRole("link", { name: /^Calendar$/ });
    const outlook = screen.getByRole("link", { name: "Outlook" });
    expect(calendar.hasAttribute("data-glow")).toBe(false);
    fireEvent.click(calendar);
    expect(calendar.hasAttribute("data-glow")).toBe(true);
    fireEvent.click(outlook);
    expect(outlook.hasAttribute("data-glow")).toBe(true);
    // Outlook's own buttons light up the same way when clicked.
    window.location.hash = "#/outlook";
    const scheduled = within(await screen.findByRole("toolbar", { name: "Outlook actions" })).getByRole("button", { name: "Scheduled" });
    expect(scheduled.hasAttribute("data-glow")).toBe(false);
    fireEvent.click(scheduled);
    expect(scheduled.hasAttribute("data-glow")).toBe(true);
  });
});

/** Signed in with mail and the calendar; the pages' data answered. */
function mailAndCalendar() {
  const permissions = [...RECRUITER, "calendars:use", "emails:send", "notes:create"] as const;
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

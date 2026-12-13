import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { ok, renderWithClient, sentBody } from "../../test-utils";
import type { WhatsNewEntry } from "./entries";
import { WhatsNewLink, WhatsNewPanel } from "./WhatsNew";
import { WHATS_NEW } from "./useWhatsNew";

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal !== "function") {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ENTRIES: WhatsNewEntry[] = [
  { version: "1.193.0", lines: ["Not out yet here."] },
  { version: "1.192.0", lines: ["Leads › Today lists the freshest leads.", "Check: mark one To contact."] },
  { version: "1.191.1", lines: ["The job board's buttons say what they do."] },
  { version: "1.191.0", lines: ["Reactions on emails."] },
  { version: "1.190.0", lines: ["Delete the job leads you saved."] },
  { version: "1.189.0", lines: ["Seen long ago."] },
];

/** The server keeps `seen` as the newest What's new this person saw (null: never); saving answers as it would. */
function server(seen: string | null) {
  let kept = seen;
  vi.spyOn(api, "GET").mockImplementation((() => Promise.resolve(ok(kept === null ? {} : { whatsNewSeen: kept }))) as never);
  return vi.spyOn(api, "PUT").mockImplementation(((_path: string, init: { body: { whatsNewSeen: string } }) => {
    kept = init.body.whatsNewSeen;
    return Promise.resolve(ok({ whatsNewSeen: kept }));
  }) as never);
}

const versionsIn = (node: HTMLElement) => Array.from(node.querySelectorAll(".whats-new-version")).map((v) => v.textContent);

describe("What's new", () => {
  it("after an update, lists only what is newer than the person last saw, up to the version running, each with its number", async () => {
    server("1.190.0");
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />);
    const panel = await screen.findByRole("region", { name: "What's new in HyPlug" });
    expect(versionsIn(panel)).toEqual(["1.192.0", "1.191.1", "1.191.0"]);
    within(panel).getByText("Leads › Today lists the freshest leads.");
    within(panel).getByText("Check: mark one To contact.");
    expect(within(panel).queryByText("Delete the job leads you saved."), "seen already").toBeNull();
    expect(within(panel).queryByText("Not out yet here."), "a newer version than this tab's").toBeNull();
    expect(within(panel).queryByText(/more update/), "all three fit").toBeNull();
  });

  it("Got it closes the panel and marks everything up to the version running seen", async () => {
    const put = server("1.190.0");
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />);
    fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
    await waitFor(() => { expect(screen.queryByRole("region", { name: "What's new in HyPlug" })).toBeNull(); });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]?.[0]).toBe("/v1/me/preferences");
    expect(sentBody(put)).toEqual({ whatsNewSeen: "1.192.0" });
    await waitFor(() => { expect(api.GET).toHaveBeenCalledTimes(2); }); // read again once saved
    cleanup();
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />); // the next visit, or another computer
    await waitFor(() => { expect(api.GET).toHaveBeenCalledTimes(3); });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "What's new in HyPlug" }), "seen: it stays closed").toBeNull();
  });

  it("shows nothing once seen, nor while it is not known what was seen", async () => {
    server("1.192.0");
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />);
    expect(screen.queryByRole("region"), "loading").toBeNull();
    await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("someone who never saw one gets this version's only, and many updates at once say how many more", async () => {
    server(null);
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />);
    expect(versionsIn(await screen.findByRole("region", { name: "What's new in HyPlug" }))).toEqual(["1.192.0"]);
    cleanup();
    server("1.189.0");
    renderWithClient(<WhatsNewPanel entries={ENTRIES} running="1.192.0" />);
    const panel = await screen.findByRole("region", { name: "What's new in HyPlug" });
    expect(versionsIn(panel)).toEqual(["1.192.0", "1.191.1", "1.191.0"]);
    within(panel).getByText("And 1 more update since you last looked, in See all.");
    fireEvent.click(within(panel).getByRole("button", { name: "See all" }));
    const list = screen.getByRole("dialog", { name: "What's new in HyPlug" });
    expect(versionsIn(list)).toEqual(ENTRIES.map((e) => e.version));
    expect(within(list).getAllByText("New to you")).toHaveLength(4); // 1.192.0 down to 1.190.0
  });

  it("the link beside the version opens the whole list, newest first, and counts it seen", async () => {
    const put = server("1.191.1");
    renderWithClient(<><WhatsNewLink entries={ENTRIES} running="1.192.0" /><WhatsNewPanel entries={ENTRIES} running="1.192.0" /></>);
    await screen.findByRole("region", { name: "What's new in HyPlug" });
    fireEvent.click(screen.getByRole("button", { name: "What's new" }));
    const list = screen.getByRole("dialog", { name: "What's new in HyPlug" });
    within(list).getByText("You are on version 1.192.0. The newest changes are at the top.");
    expect(versionsIn(list)).toEqual(["1.193.0", "1.192.0", "1.191.1", "1.191.0", "1.190.0", "1.189.0"]);
    const fresh = within(list).getAllByText("New to you");
    expect(fresh.map((f) => f.closest("li")?.querySelector(".whats-new-version")?.textContent)).toEqual(["1.192.0"]);
    await waitFor(() => { expect(screen.queryByRole("region", { name: "What's new in HyPlug" }), "the panel goes").toBeNull(); });
    expect(sentBody(put)).toEqual({ whatsNewSeen: "1.192.0" });
    fireEvent.click(within(list).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "What's new" })); // opens again any time, without saving again
    within(screen.getByRole("dialog", { name: "What's new in HyPlug" })).getByText("1.189.0");
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("closing the whole list opened from the panel goes back to What's new in the top bar, the panel being gone", async () => {
    server("1.190.0");
    renderWithClient(<><WhatsNewLink entries={ENTRIES} running="1.192.0" /><WhatsNewPanel entries={ENTRIES} running="1.192.0" /></>);
    const seeAll = within(await screen.findByRole("region", { name: "What's new in HyPlug" })).getByRole("button", { name: "See all" });
    seeAll.focus();
    fireEvent.click(seeAll);
    await waitFor(() => { expect(screen.queryByRole("region", { name: "What's new in HyPlug" })).toBeNull(); });
    fireEvent.click(within(screen.getByRole("dialog", { name: "What's new in HyPlug" })).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement, "not lost to the page's start").toBe(screen.getByRole("button", { name: "What's new" }));
  });

  it("never takes someone back: a tab on an older version than the one seen shows nothing and saves nothing", async () => {
    const put = server("1.193.0");
    renderWithClient(<><WhatsNewLink entries={ENTRIES} running="1.192.0" /><WhatsNewPanel entries={ENTRIES} running="1.192.0" /></>);
    await waitFor(() => { expect(api.GET).toHaveBeenCalled(); });
    fireEvent.click(screen.getByRole("button", { name: "What's new" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.getByRole("dialog").querySelector(".whats-new-fresh")).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it("is built from docs/whats-new.md, with this version at the top", () => {
    expect(WHATS_NEW[0]?.version).toBe(__APP_VERSION__);
    expect(WHATS_NEW.every((e) => e.lines.length >= 1 && e.lines.length <= 2)).toBe(true);
  });
});

// An email started in the docked mail opens there, beside the page one is on,
// not over it (1.302.0), and is kept when the dock goes.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { App } from "./App";
import { clearToken, setToken } from "./auth";
import { allowDialogs } from "./components/whatsAppTestApi";
import { ok, RECRUITER, testCandidate, testFieldSettings, testMe, wideScreen } from "./test-utils";

const dana = testCandidate({ id: "cand_aaaaaaaaaaaaaaaaaaaaaaaaaa", firstName: "Dana", fullName: "Dana Lim", email: "dana.lim@example.com" });
const message = { id: "omg_1", folderId: "in", conversation: "thread", subject: "Interview on Tuesday", sender: "mei.tan@northwind.test", receivedAt: "2026-11-18T01:00:00Z", isRead: true, isDraft: false };
const reply = {
  messageId: "omg_re", version: "v1", subject: "RE: Interview on Tuesday", body: "Tuesday?", bodyHtml: "<p>Tuesday?</p>", to: ["mei.tan@northwind.test"], cc: [], bcc: [],
  hasAttachments: false, bodyTruncated: false, schedule: null, scheduleNeedsReview: false, webUrl: null,
};
let made: unknown[], changed: unknown[], read: number;

beforeAll(() => { allowDialogs(); });
beforeEach(() => {
  wideScreen();
  localStorage.clear();
  [made, changed, read] = [[], [], 0];
  vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe([...RECRUITER, "calendars:use", "emails:send"])));
    if (path === "/v1/candidates/{candidateId}") return Promise.resolve(ok(dana));
    if (path === "/v1/settings/fields") return Promise.resolve(ok(testFieldSettings()));
    if (path === "/v1/outlook/drafts/{messageId}") { read++; return Promise.resolve(ok(reply)); }
    if (path === "/v1/mailbox") return Promise.resolve(ok({ connected: true, provider: "microsoft", address: "farah@example.test" }));
    if (path === "/v1/outlook/mail") {
      return Promise.resolve(ok({ connected: true, enabled: true, syncing: false, error: null, nextOffset: null, items: [message, { ...message, id: "omg_re", subject: reply.subject, isDraft: true }],
        folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 1 }, { id: "dr", name: "Drafts", kind: "drafts", parentId: null, unread: 0, total: 1 }] }));
    }
    return Promise.resolve(ok({ items: [], fields: [], total: 0, more: false }));
  }) as never);
  vi.spyOn(api, "POST").mockImplementation(((path: string, call: { body: unknown }) => {
    if (path === "/v1/outlook/drafts") { made.push(call.body); return Promise.resolve(ok({ ...reply, messageId: "omg_new" })); }
    if (path === "/v1/outlook/messages/{messageId}/reply-draft") return Promise.resolve(ok(reply));
    return Promise.resolve(ok({ subject: "", bodyHtml: "", missing: [], fieldValues: {}, items: [] }));
  }) as never);
  vi.spyOn(api, "PATCH").mockImplementation(((_: string, call: { body: unknown }) => { changed.push(call.body); return Promise.resolve(ok({ ...reply, version: "v2" })); }) as never);
  setToken("test-token");
});
afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.location.hash = ""; localStorage.clear(); });

const settled = () => new Promise((resolve) => { setTimeout(resolve, 50); });
const topBar = (name: string, option: string) => {
  fireEvent.mouseEnter(screen.getByRole("link", { name }));
  fireEvent.click(within(screen.getByRole("group", { name: `${name} options` })).getByRole("button", { name: option }));
};
/** A candidate's page with the mail docked beside it. */
async function mailDocked() {
  window.location.hash = `#/candidates/${dana.id}`;
  render(<App />);
  await screen.findByRole("button", { name: "Edit profile" }, { timeout: 5000 }); // the first page opened loads its code
  topBar("Outlook", "Dock");
  const dock = await screen.findByRole("complementary", { name: "Mail dock" });
  await within(dock).findByRole("button", { name: "New mail" }, { timeout: 5000 });
  return dock;
}

it("opens a new email, a reply, a draft and Write with HyPlug docked, the page beside it as it was", async () => {
  const over = vi.spyOn(HTMLDialogElement.prototype, "showModal");
  const dock = await mailDocked();
  const opens = async (name: string, press: () => void) => {
    press();
    const email = await within(dock).findByRole("dialog", { name });
    expect(email.className, name).toContain("docked");
    fireEvent.click(within(email).getByRole("button", { name: "Close" }));
    await waitFor(() => { expect(email.isConnected).toBe(false); });
  };
  await opens("New Outlook message", () => { fireEvent.click(within(dock).getByRole("button", { name: "New mail" })); });
  await opens("Write with HyPlug", () => { fireEvent.click(within(dock).getByRole("button", { name: "Write with HyPlug" })); });
  await opens("Outlook draft", () => { fireEvent.click(within(dock).getByRole("button", { name: /RE: Interview on Tuesday/ })); });
  fireEvent.click(within(dock).getByRole("button", { name: /^(?!.*RE:).*Interview on Tuesday/ }));
  const answer = await within(dock).findByRole("button", { name: "Reply" });
  await opens("Outlook draft", () => { fireEvent.click(answer); });
  expect(over, "never over the page").not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Edit profile" })).toBeTruthy();
});

it("keeps what was written in Drafts when the dock is closed, the calendar docked instead or the full mail opened", async () => {
  const ways: [string, () => void][] = [
    ["closed", () => { topBar("Outlook", "Close dock"); }],
    ["the calendar instead", () => { topBar("Calendar", "Dock"); }],
    ["the full mail", () => { fireEvent.click(screen.getByRole("link", { name: "Outlook" })); window.location.hash = "#/outlook"; }],
  ];
  for (const [how, leave] of ways) {
    made.length = 0;
    const dock = await mailDocked();
    fireEvent.click(within(dock).getByRole("button", { name: "New mail" }));
    fireEvent.change(await within(dock).findByLabelText("Subject"), { target: { value: `Two profiles, ${how}` } });
    leave();
    await waitFor(() => { expect(made, how).toMatchObject([{ subject: `Two profiles, ${how}` }]); });
    expect(dock.isConnected).toBe(false);
    await settled();
    expect(made, how).toHaveLength(1);
    cleanup();
  }
});

it("is not closed by Escape, nor its words replaced by a Refresh, while an email is written in it", async () => {
  const dock = await mailDocked();
  fireEvent.click(within(dock).getByRole("button", { name: /RE: Interview on Tuesday/ }));
  const subject = await within(dock).findByLabelText<HTMLInputElement>("Subject");
  fireEvent.change(subject, { target: { value: "RE: Interview on Wednesday" } });
  fireEvent.keyDown(dock, { key: "Escape" }); // after a click on an empty spot of the email, the dock has the focus
  fireEvent.click(within(dock).getByRole("button", { name: "Refresh mail" }));
  await waitFor(() => { expect(api.POST).toHaveBeenCalledWith("/v1/outlook/mail", expect.anything()); });
  await settled();
  expect([subject.isConnected, subject.value, read]).toEqual([true, "RE: Interview on Wednesday", 1]);
  expect(changed).toEqual([]);
  fireEvent.click(within(dock).getAllByRole("button", { name: "Close" })[0] as HTMLElement);
  await waitFor(() => { expect(changed).toHaveLength(1); });
  await waitFor(() => { expect(within(dock).queryByRole("dialog")).toBeNull(); });
  fireEvent.keyDown(dock, { key: "Escape" });
  expect(dock.isConnected, "with none open, as before").toBe(false);
});

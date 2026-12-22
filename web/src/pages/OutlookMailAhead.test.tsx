// Opening an email as fast as Outlook does: the message below the open one,
// and one the pointer rests on, load ahead of the click; one shown is kept.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { localMail } from "../components/outlook/localMail";
import { outlookBodyQuery } from "../components/outlook/OutlookReadingPane";
import { OutlookMail } from "./OutlookMail";

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ""; localStorage.clear(); });

it("loads a message ahead of the click, as Outlook does, and keeps one it showed", async () => {
  const mail = (id: string, subject: string) => ({ id, folderId: "omf_inbox", conversation: id, subject, sender: "nadia@example.test",
    receivedAt: "2026-11-18T01:00:00Z", isRead: true, isDraft: false, hasAttachments: false, participants: [], webUrl: null, senderName: "Nadia", flagged: false });
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string, init?: { params?: { path?: { messageId?: string } } }) => Promise.resolve(
    path === "/v1/outlook/mail" ? ok({ connected: true, enabled: true, folders: [{ id: "omf_inbox", name: "Inbox", kind: "inbox" }],
      items: [mail("omg_1", "First"), mail("omg_2", "Second"), mail("omg_3", "Third")] })
      : ok({ text: `Body of ${init?.params?.path?.messageId ?? ""}` }))) as never);
  const bodies = () => (get.mock.calls as unknown as [string, { params: { path: { messageId: string } } }][])
    .filter(([path]) => path === "/v1/outlook/messages/{messageId}").map(([, init]) => init.params.path.messageId);
  renderWithClient(<OutlookMail/>);

  fireEvent.click(await screen.findByRole("button", { name: /First/ }));
  expect(await screen.findByText("Body of omg_1")).toBeTruthy();
  await waitFor(() => { expect(bodies()).toContain("omg_2"); }); // the one below, loaded ahead
  fireEvent.click(screen.getByRole("button", { name: /Second/ }));
  expect(await screen.findByText("Body of omg_2")).toBeTruthy();
  expect(bodies().filter((id) => id === "omg_2")).toHaveLength(1); // shown from what was loaded ahead

  fireEvent.mouseEnter(screen.getByRole("button", { name: /Third/ }));
  await waitFor(() => { expect(bodies()).toContain("omg_3"); }); // the pointer rested on it
  fireEvent.click(screen.getByRole("button", { name: /First/ }));
  expect(await screen.findByText("Body of omg_1")).toBeTruthy();
  expect(bodies().filter((id) => id === "omg_1")).toHaveLength(1); // kept, not fetched again
});

it("never keeps in this browser an email Outlook gave without all its pictures", async () => {
  const kept = vi.spyOn(localMail, "keep").mockResolvedValue(undefined);
  vi.spyOn(localMail, "read").mockResolvedValue(null);
  const answer = { text: "", truncated: false, html: "<p>Hi</p>", blockedImages: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" };
  vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ ...answer, missingPictures: 1 })).mockResolvedValueOnce(ok({ ...answer, missingPictures: 0 }));
  await outlookBodyQuery("omg_1").queryFn();
  expect(kept).not.toHaveBeenCalled(); // read again next time
  await outlookBodyQuery("omg_2").queryFn();
  expect(kept).toHaveBeenCalledWith("body", "omg_2", expect.anything());
});

it("reads again once an email kept before its Message-ID was kept on the server, so its reactions open (1.182.2)", async () => {
  const answer = { text: "Hi", truncated: false, html: null, blockedImages: 0, missingPictures: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" as const, messageKey: "cab1@mail.test" };
  const kept = vi.spyOn(localMail, "keep").mockResolvedValue(undefined);
  vi.spyOn(localMail, "read").mockResolvedValueOnce({ body: answer }).mockResolvedValueOnce({ body: answer, keyKept: true, meetingRead: true, asWritten: true });
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok(answer));
  await outlookBodyQuery("omg_1").queryFn();
  expect(get).toHaveBeenCalledTimes(1); // kept by 1.182.0: read again
  expect(kept).toHaveBeenCalledWith("body", "omg_1", { body: answer, keyKept: true, meetingRead: true, asWritten: true });
  await outlookBodyQuery("omg_1").queryFn();
  expect(get).toHaveBeenCalledTimes(1); // kept since: from this browser
});

it("reads again once an email kept before invitations showed their meeting, and never keeps an invitation (1.247.0)", async () => {
  const answer = { text: "Hi", truncated: false, html: null, blockedImages: 0, missingPictures: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" as const, messageKey: "cab1@mail.test" };
  const meeting = { kind: "request" as const, title: "Quarterly review", start: "2026-12-22T02:30:00Z", end: "2026-12-22T03:30:00Z", allDay: false, timeZone: "UTC",
    location: "Level 3 Café", organizer: null, responseRequested: true, response: "none" as const, cancelled: false, inCalendar: true };
  const kept = vi.spyOn(localMail, "keep").mockResolvedValue(undefined);
  vi.spyOn(localMail, "read").mockResolvedValue({ body: answer, keyKept: true });
  const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ ...answer, meeting }));
  const body = await outlookBodyQuery("omg_1").queryFn();
  expect(get).toHaveBeenCalledTimes(1); // kept by 1.243.0: read again
  expect(body.meeting?.title).toBe("Quarterly review");
  expect(kept).not.toHaveBeenCalled(); // its answer changes: read each time
});

it("reads again once an email kept before it showed as it was written (1.253.13)", async () => {
  const answer = { text: "Hi", truncated: false, html: "<p>Hi</p>", blockedImages: 0, missingPictures: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" as const, messageKey: "cab1@mail.test" };
  const now = { ...answer, html: `<style>p.MsoNormal { margin: 0cm }</style><p class="MsoNormal">Hi</p>` };
  vi.spyOn(localMail, "keep").mockResolvedValue(undefined);
  vi.spyOn(localMail, "read").mockResolvedValue({ body: answer, keyKept: true, meetingRead: true });
  vi.spyOn(api, "GET").mockResolvedValue(ok(now));
  expect((await outlookBodyQuery("omg_1").queryFn()).html).toContain("margin: 0cm");
});

it("never keeps an invitation whose meeting Outlook did not give, so its card shows next time (1.247.0)", async () => {
  const answer = { text: "Hi", truncated: false, html: null, blockedImages: 0, missingPictures: 0, from: null, to: [], cc: [], sentAt: null, importance: "normal" as const,
    messageKey: "cab1@mail.test", meeting: null, meetingUnread: true };
  const kept = vi.spyOn(localMail, "keep").mockResolvedValue(undefined);
  vi.spyOn(localMail, "read").mockResolvedValue(null);
  vi.spyOn(api, "GET").mockResolvedValue(ok(answer));
  await outlookBodyQuery("omg_1").queryFn();
  expect(kept).not.toHaveBeenCalled();
});

it("forgets the emails kept in this browser when Outlook sync is turned off", async () => {
  const forget = vi.spyOn(localMail, "forget").mockResolvedValue(undefined);
  vi.spyOn(api, "GET").mockResolvedValue(ok({ connected: true, enabled: true, folders: [{ id: "omf_inbox", name: "Inbox", kind: "inbox" }], items: [] }));
  vi.spyOn(api, "DELETE").mockResolvedValue({ response: new Response(null, { status: 204 }) });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  renderWithClient(<OutlookMail/>);
  fireEvent.click(await screen.findByRole("button", { name: "Turn off sync" }));
  await waitFor(() => { expect(forget).toHaveBeenCalled(); });
});

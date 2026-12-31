import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient } from "../test-utils";
import { OutlookMail } from "./OutlookMail";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  localStorage.clear();
});

const inbox = { id: "omf_inbox", name: "Inbox", kind: "inbox", parentId: null, unread: 0 };
const sent = { id: "omf_sent", name: "Sent Items", kind: "sentitems", parentId: null, unread: 0 };
const offer = {
  id: "omg_offer", folderId: "omf_sent", conversation: "thread-offer", subject: "Offer letter", sender: "recruiter@example.com",
  senderName: "Siti Aminah", participants: ["recruiter@example.com", "daniel.tan@example.com"], receivedAt: "2026-05-02T03:00:00Z",
  isRead: true, isDraft: false, hasAttachments: false, webUrl: null, flagged: false,
};
const interview = { ...offer, id: "omg_interview", folderId: "omf_inbox", subject: "Interview on Tuesday", sender: "priya.nair@example.com", senderName: "Priya Nair" };

/** The list's queries asked, in order. */
function showMail(searchNote: string | null) {
  const asked: Record<string, unknown>[] = [];
  vi.spyOn(api, "GET").mockImplementation(((_path: string, init: { params: { query: { search?: string } } }) => {
    asked.push(init.params.query);
    const search = init.params.query.search;
    return Promise.resolve(ok({
      connected: true, enabled: true, syncing: false, error: null, lastSyncAt: null, refreshRequestedAt: null, nextOffset: null,
      folders: [inbox, sent], items: search ? [offer] : [interview], searchNote: search ? searchNote : null,
    }));
  }) as never);
  return asked;
}

it("searches the words typed, in every folder, and lists what Outlook found", async () => {
  const asked = showMail(null);
  renderWithClient(<OutlookMail/>);
  expect(await screen.findByRole("button", { name: /Interview on Tuesday/ })).toBeTruthy();
  const box = screen.getByRole("searchbox", { name: "Search Outlook mail" });
  expect(box.getAttribute("placeholder")).toBe("Search mail: words, names or addresses");
  fireEvent.change(box, { target: { value: "onboarding checklist" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(await screen.findByRole("button", { name: /Offer letter/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Interview on Tuesday/ })).toBeNull();
  const last = asked.at(-1);
  expect(last?.search).toBe("onboarding checklist");
  expect(last?.folder).toBeUndefined();
  expect(screen.queryByText(/Searched HyPlug's copy only/)).toBeNull();
});

it("says when only HyPlug's copy was searched, as Outlook did not answer", async () => {
  showMail("Searched HyPlug's copy only: Outlook did not answer.");
  window.location.hash = "#/outlook?search=daniel.tan%40exam";
  renderWithClient(<OutlookMail/>);
  expect(await screen.findByRole("button", { name: /Offer letter/ })).toBeTruthy();
  await waitFor(() => { expect(screen.getByText("Searched HyPlug's copy only: Outlook did not answer.")).toBeTruthy(); });
});

it("asks Outlook for a search on screen again only once a minute, even while new mail is checked", async () => {
  const asked: unknown[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { query: unknown } }) => {
    if (path === "/v1/outlook/mail") asked.push(init.params.query);
    // New mail asked for and not checked yet: the list would be asked every 2 seconds.
    return Promise.resolve(ok({
      connected: true, enabled: true, syncing: false, error: null, lastSyncAt: new Date(Date.now() - 60_000).toISOString(),
      refreshRequestedAt: new Date().toISOString(), nextOffset: null, folders: [inbox, sent], items: [offer], searchNote: null,
    }));
  }) as never);
  window.location.hash = "#/outlook?search=onboarding";
  renderWithClient(<OutlookMail/>);
  expect(await screen.findByRole("button", { name: /Offer letter/ })).toBeTruthy();
  await new Promise((done) => { window.setTimeout(done, 2600); });
  expect(asked).toEqual([{ search: "onboarding", offset: 0 }, { search: "onboarding", offset: 0, quick: true }]);
});

/** Outlook's own answer comes when it is told to; HyPlug's copy (quick) answers at once. */
function slowOutlook(copy: unknown[], whole: unknown[]) {
  const page = (items: unknown[]) => ok({
    connected: true, enabled: true, syncing: false, error: null, lastSyncAt: null, refreshRequestedAt: null, nextOffset: null,
    folders: [inbox, sent], items, searchNote: null,
  });
  let answer: (page: never) => void = () => { /* set once Outlook is asked */ };
  let asked = 0;
  const signals: AbortSignal[] = [];
  vi.spyOn(api, "GET").mockImplementation(((path: string, init: { params: { query: { search?: string; quick?: boolean } }; signal: AbortSignal }) => {
    if (path !== "/v1/outlook/mail") return Promise.resolve(ok({ text: "", html: "<p>Hello</p>", to: [], cc: [], from: null, items: [] }));
    const { search, quick } = init.params.query;
    if (!search) return Promise.resolve(page([interview]));
    if (quick) return Promise.resolve(page(copy));
    asked++;
    signals.push(init.signal);
    return new Promise((done) => { answer = done; });
  }) as never);
  return { answer: () => { answer(page(whole)); }, fail: () => { answer(failure("INTERNAL", "Something went wrong.", undefined, 500)); }, asked: () => asked, letGo: () => signals.map((s) => s.aborted) };
}

const cvs = { ...offer, id: "omg_cvs", subject: "RE: CVs Review - Head of Group Finance + AI (5+2)", senderName: "Head Office", match: "best" };
const says = { ...interview, id: "omg_says", subject: "Notes from Tuesday", match: "text" };
const apart = { ...interview, id: "omg_apart", subject: "Job Title: Director of Group IT Finance", match: "apart" };

function search(words: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search Outlook mail" }), { target: { value: words } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}
const headings = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const marked = () => [...document.querySelectorAll(".outlook-row mark")].map((m) => m.textContent);

it("shows what HyPlug's copy has at once, then Outlook's whole answer, the best first", async () => {
  const outlook = slowOutlook([cvs], [cvs, says, apart, { ...apart, id: "omg_apart_too", subject: "Weekly report" }]);
  renderWithClient(<OutlookMail/>);
  expect(await screen.findByRole("button", { name: /Interview on Tuesday/ })).toBeTruthy();
  search("head of group finance + ai");
  // The mailbox stays where it is while it is searched, without the emails of before.
  expect(screen.getByRole("navigation", { name: "Outlook folders" })).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: "Search Outlook mail" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Interview on Tuesday/ })).toBeNull();
  expect(screen.queryByText("No messages to display.")).toBeNull();
  expect(await screen.findByRole("button", { name: /CVs Review/ })).toBeTruthy();
  expect(screen.getByText("Searching Outlook…")).toBeTruthy();
  expect(headings()).toEqual(["Best matches"]);
  outlook.answer();
  expect(await screen.findByRole("button", { name: /Notes from Tuesday/ })).toBeTruthy();
  expect(screen.queryByText("Searching Outlook…")).toBeNull();
  expect(headings()).toEqual(["Best matches", "In the text", "Other mentions"]);
  // Why each is there: the words together, else each of them (not "of").
  expect(marked()).toEqual(["Head", "Head of Group Finance + AI", "Group", "Finance"]);
  // And where it is, unless in the Inbox.
  expect(screen.getByRole("button", { name: /CVs Review/ }).textContent).toContain("Sent Items");
  expect(screen.getByRole("button", { name: /Notes from Tuesday/ }).textContent).not.toContain("Inbox");
});

it("keeps the mailbox and what HyPlug's copy has when the search fails", async () => {
  const outlook = slowOutlook([cvs], []);
  renderWithClient(<OutlookMail/>);
  await screen.findByRole("button", { name: /Interview on Tuesday/ });
  search("group finance");
  expect(await screen.findByRole("button", { name: /CVs Review/ })).toBeTruthy();
  outlook.fail();
  expect(await screen.findByText("Something went wrong.")).toBeTruthy();
  expect(screen.getByRole("button", { name: /CVs Review/ })).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: "Search Outlook mail" })).toBeTruthy();
  expect(screen.queryByText("Searching Outlook…")).toBeNull();
});

it("keeps an email opened from the first answer open when Outlook's answer leaves it to a later page", async () => {
  const outlook = slowOutlook([cvs, apart], [cvs, says]);
  vi.spyOn(api, "PATCH").mockResolvedValue({ response: new Response(null, { status: 204 }) });
  renderWithClient(<OutlookMail/>);
  await screen.findByRole("button", { name: /Interview on Tuesday/ });
  search("group finance");
  fireEvent.click(await screen.findByRole("button", { name: /Director of Group IT/ }));
  expect(await screen.findByRole("heading", { name: /Director of Group IT/ })).toBeTruthy();
  outlook.answer();
  await screen.findByRole("button", { name: /Notes from Tuesday/ });
  expect(screen.queryByRole("button", { name: /Director of Group IT/ })).toBeNull();
  expect(screen.getByRole("heading", { name: /Director of Group IT/ })).toBeTruthy();
});

it("does not search Outlook again when a found email is opened, unless the change failed", async () => {
  const outlook = slowOutlook([], [{ ...cvs, isRead: false }]);
  const patch = vi.spyOn(api, "PATCH").mockResolvedValue({ response: new Response(null, { status: 204 }) });
  renderWithClient(<OutlookMail/>);
  await screen.findByRole("button", { name: /Interview on Tuesday/ });
  search("group finance");
  await waitFor(() => { expect(outlook.asked()).toBe(1); });
  outlook.answer();
  fireEvent.click(await screen.findByRole("button", { name: /CVs Review/ }));
  await waitFor(() => { expect(patch).toHaveBeenCalledTimes(1); });
  await new Promise((done) => { window.setTimeout(done, 100); });
  expect(outlook.asked()).toBe(1);
  patch.mockResolvedValue(failure("NOT_FOUND", "It was moved in Outlook.", undefined, 404));
  fireEvent.click(screen.getByRole("button", { name: "Flag message" }));
  await waitFor(() => { expect(outlook.asked()).toBe(2); });
});

it("lets go of a search when another is typed before Outlook has answered", async () => {
  const outlook = slowOutlook([cvs], [says]);
  renderWithClient(<OutlookMail/>);
  await screen.findByRole("button", { name: /Interview on Tuesday/ });
  search("group finance");
  await waitFor(() => { expect(outlook.letGo()).toEqual([false]); });
  search("finance manager");
  await waitFor(() => { expect(outlook.letGo()).toEqual([true, false]); });
  outlook.answer();
  expect(await screen.findByRole("button", { name: /Notes from Tuesday/ })).toBeTruthy();
  expect(screen.queryByText("Searching Outlook…")).toBeNull();
});

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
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
  expect(asked).toHaveLength(1);
});

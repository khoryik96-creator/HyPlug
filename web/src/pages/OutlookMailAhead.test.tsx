// Opening an email as fast as Outlook does: the message below the open one,
// and one the pointer rests on, load ahead of the click; one shown is kept.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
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

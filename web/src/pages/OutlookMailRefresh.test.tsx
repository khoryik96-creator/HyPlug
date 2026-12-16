import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient } from "../test-utils";
import { OutlookMail } from "./OutlookMail";

// Refresh asks Outlook for the folder on screen, and spins while that check
// is still to come: never a flicker that does nothing.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = "";
  localStorage.clear();
});

it("Refresh checks the folder on screen and spins until that check is done", async () => {
  let asked: string | null = null;
  let checked: string | null = "2026-12-16T09:00:00Z";
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(path === "/v1/outlook/mail"
    ? ok({
      connected: true, enabled: true, syncing: false, error: null, nextOffset: null, lastSyncAt: checked, refreshRequestedAt: asked,
      folders: [{ id: "omf_inbox", name: "Inbox", kind: "inbox", unread: 0 }, { id: "omf_junk", name: "Junk Email", kind: "junkemail", unread: 0 }], items: [],
    })
    : ok({ items: [] }))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation((() => {
    asked = "2026-12-16T09:00:03Z"; // a check moments after the last one: still to come
    return Promise.resolve({ response: new Response(null, { status: 204 }) });
  }) as never);
  renderWithClient(<OutlookMail />);
  const junk = () => within(screen.getByRole("navigation", { name: "Outlook folders" })).getByRole("button", { name: /Junk Email/ });
  fireEvent.click(await waitFor(junk));
  await waitFor(() => { expect(junk().getAttribute("aria-current")).toBe("page"); });
  const refresh = await screen.findByRole("button", { name: "Refresh" });
  fireEvent.click(refresh);
  await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/outlook/mail", { params: { query: { folder: "omf_junk" } } }); });
  await waitFor(() => { expect(refresh.className).toContain("spinning"); }); // checking, not a flicker
  checked = "2026-12-16T09:00:08Z"; // the check lands
  await waitFor(() => { expect(refresh.className).not.toContain("spinning"); }, { timeout: 4000 });
});

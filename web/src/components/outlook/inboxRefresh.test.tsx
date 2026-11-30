// A click on the Outlook icon asks Outlook for new mail, every time: opening
// the mail, or already on it. (The mail page never turns sync on by it:
// pages/OutlookMail.test.tsx.)
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "../../api/client";
import { App } from "../../App";
import { clearToken, setToken } from "../../auth";
import { ok, RECRUITER, testMe } from "../../test-utils";

afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
  window.location.hash = "";
});

it("asks Outlook for new mail every time the Outlook icon is clicked", async () => {
  const permissions = [...RECRUITER, "emails:send"] as const;
  vi.spyOn(api, "GET").mockImplementation((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe([...permissions])));
    if (path === "/v1/outlook/mail") {
      return Promise.resolve(ok({
        connected: true, enabled: true, syncing: false, error: null, nextOffset: null,
        folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 0 }], items: [],
      }));
    }
    return Promise.resolve(ok({ items: [] }));
  });
  const post = vi.spyOn(api, "POST").mockResolvedValue({ response: new Response(null, { status: 204 }) });
  const refreshes = () => post.mock.calls.filter((c) => c[0] === "/v1/outlook/mail").length;
  setToken("test-token");
  window.location.hash = "#/candidates";
  render(<App />);
  fireEvent.click(await screen.findByRole("link", { name: "Outlook" })); // opens the mail: it refreshes
  await waitFor(() => { expect(refreshes()).toBe(1); });
  fireEvent.click(screen.getByRole("link", { name: "Outlook" })); // already there: again
  await waitFor(() => { expect(refreshes()).toBe(2); });
});

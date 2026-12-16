import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "./api/client";
import { MailDock } from "./App";
import { ok, RECRUITER, renderWithClient, testMe } from "./test-utils";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("has Refresh in the dock's own header, always in sight, asking Outlook for new mail", async () => {
  const permissions = [...RECRUITER, "emails:send"] as const;
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? testMe([...permissions]) : {
    connected: true, enabled: true, syncing: false, error: null, nextOffset: null,
    folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 3 }], items: [],
  }))) as never);
  const post = vi.spyOn(api, "POST").mockResolvedValue(ok(undefined));
  renderWithClient(<MailDock userId="usr_1" permissions={[...permissions]} modal={false} onClose={vi.fn()} />);
  const dock = screen.getByRole("complementary", { name: "Mail dock" });
  const folders = await within(dock).findByRole("navigation", { name: "Outlook folders" });
  expect(within(folders).queryByRole("button", { name: "Refresh" }), "not at the foot of the folder rail, below every folder").toBeNull();
  const header = within(dock).getByRole("toolbar", { name: "Mail dock" });
  fireEvent.click(within(header).getByRole("button", { name: "Refresh mail" }));
  await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/outlook/mail", { params: { query: { folder: undefined } } }); });
});

it("asks for new mail even while a folder still loads, spinning and saying so until the check is done", async () => {
  const permissions = [...RECRUITER, "emails:send"] as const;
  const page = { connected: true, enabled: true, error: null, nextOffset: null, folders: [{ id: "in", name: "Inbox", kind: "inbox", parentId: null, unread: 0, total: 3 }], items: [] };
  // A folder still loading; then the refresh asked, not yet checked; then checked.
  let state = { syncing: true, lastSyncAt: "2026-12-02T07:00:00Z", refreshRequestedAt: "2026-12-02T06:50:00Z" };
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me" ? testMe([...permissions]) : { ...page, ...state }))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation((() => {
    state = { syncing: false, lastSyncAt: "2026-12-02T07:00:00Z", refreshRequestedAt: "2026-12-02T07:00:30Z" };
    return Promise.resolve({ response: new Response(null, { status: 204 }) });
  }) as never);
  renderWithClient(<MailDock userId="usr_1" permissions={[...permissions]} modal={false} onClose={vi.fn()} />);
  const dock = screen.getByRole("complementary", { name: "Mail dock" });
  await within(dock).findByText("Syncing Outlook folders…");
  const refresh = within(within(dock).getByRole("toolbar", { name: "Mail dock" })).getByRole("button", { name: "Refresh mail" });
  fireEvent.click(refresh);
  await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/outlook/mail", { params: { query: { folder: undefined } } }); }); // not skipped while a folder loads
  expect(await within(dock).findByText("Checking Outlook for new mail…")).toBeTruthy();
  expect(refresh.className).toContain("spinning");
  expect(refresh.getAttribute("data-tip")).toBe("Checking for new mail…");
  state = { ...state, lastSyncAt: "2026-12-02T07:00:35Z" }; // checked since: the new mail is in the list
  await waitFor(() => { expect(within(dock).queryByText("Checking Outlook for new mail…")).toBeNull(); }, { timeout: 5000 });
  expect(refresh.className).not.toContain("spinning");
});

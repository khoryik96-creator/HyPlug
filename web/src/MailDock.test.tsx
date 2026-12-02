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
  await waitFor(() => { expect(post).toHaveBeenCalledWith("/v1/outlook/mail"); });
});

// Cancel in the file picker (Attach file, then nothing chosen) is not the email
// window's: only Escape in the window itself, or its Close, ends the email.
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { api, type Permission, type Schemas } from "../../api/client";
import { leaveFilePicker, ok, pressEscape, renderWithClient } from "../../test-utils";
import { allowDialogs } from "../whatsAppTestApi";
import { OutlookATSComposer } from "./OutlookATSComposer";
import { OutlookDraftEditor } from "./OutlookDraftEditor";

beforeAll(() => { allowDialogs(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const draft: Schemas["OutlookDraft"] = {
  messageId: "omg_re", version: "v1", subject: "Re: Interview", body: "Tuesday?", bodyHtml: "<p>Tuesday?</p>", to: ["mei.tan@northwind.test"], cc: [], bcc: [],
  hasAttachments: false, bodyTruncated: false, schedule: null, scheduleNeedsReview: false, webUrl: null,
};
const SEND: Permission[] = ["emails:send"];

it.each([
  ["a reply", (onClose: () => void) => <OutlookDraftEditor id="omg_re" onClose={onClose} />],
  ["a new message", (onClose: () => void) => <OutlookDraftEditor id={null} onClose={onClose} />],
  ["a new message, docked", (onClose: () => void) => <OutlookDraftEditor inDock id={null} onClose={onClose} />],
  ["Write with HyPlug", (onClose: () => void) => <OutlookATSComposer permissions={SEND} profile={{ contactId: "cont_1" }} onClose={onClose} />],
])("%s stays open when the file picker is left, and closes on Escape", async (_, window) => {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/outlook/drafts/{messageId}" ? draft
    : path === "/v1/mailbox" ? { connected: true, provider: "microsoft", address: "farah@example.test" } : { items: [], fields: [], more: false }))) as never);
  const made = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...draft, missing: [], fieldValues: {} }));
  const changed = vi.spyOn(api, "PATCH").mockResolvedValue(ok({ ...draft, version: "v2" }));
  const onClose = vi.fn();
  renderWithClient(window(onClose));
  fireEvent.change(await screen.findByLabelText("Subject"), { target: { value: "Two profiles" } });
  const kept = () => changed.mock.calls.length + (made.mock.calls as unknown[][]).filter((c) => c[0] === "/v1/outlook/drafts").length;
  leaveFilePicker(screen.getByRole("dialog"));
  await new Promise((resolve) => { setTimeout(resolve, 30); }); // long enough for it to have been kept and closed
  expect([onClose.mock.calls.length, kept()]).toEqual([0, 0]);
  expect(screen.getByLabelText<HTMLInputElement>("Subject").value).toBe("Two profiles");
  pressEscape(screen.getByRole("dialog"));
  await waitFor(() => { expect(onClose).toHaveBeenCalledOnce(); });
  expect(kept(), "what was written is in Drafts").toBe(1);
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { setTitleCounts } from "../../pageTitle";
import { FRAME_MS, importingIcon } from "../../tabIcon";
import { testMe } from "../../test-utils";
import { NotificationBell } from "../Notifications";
import { resetCvImports } from "./outlookCvImports";

const KEY = "hiringplug.outlook.cvImports";
const me = testMe(["intake:create"]);

afterEach(() => {
  cleanup();
  setTitleCounts({ importing: 0, done: 0, failed: 0 });
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetCvImports();
  window.localStorage.removeItem(KEY);
});

const entry = (attachmentId: string, status: string) => ({
  userId: me.user.id, messageId: "omg_test", attachmentId, fileName: `${attachmentId}.pdf`, status, at: new Date().toISOString(), seen: false,
});

it("keeps the tab's ring turning from where it was when one of the CVs importing finishes, never showing HyPlug's own icon between", () => {
  document.head.innerHTML = '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />';
  const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) throw new Error("no icon link");
  const set = vi.spyOn(link, "setAttribute");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  resetCvImports(); // nothing kept in memory: the bell reads what is stored
  window.localStorage.setItem(KEY, JSON.stringify([entry("a", "uploading"), entry("b", "uploading")]));
  render(<QueryClientProvider client={new QueryClient()}><NotificationBell notifications={false} cvImportsFor={me.user.id} /></QueryClientProvider>);
  expect(document.title).toBe("(2) HyPlug");
  vi.advanceTimersByTime(FRAME_MS * 3);
  expect(link.getAttribute("href")).toBe(importingIcon(3));

  // One of them failed in another tab: still one importing.
  window.localStorage.setItem(KEY, JSON.stringify([entry("a", "error"), entry("b", "uploading")]));
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: KEY })); });
  expect(document.title).toBe("(2) HyPlug");
  vi.advanceTimersByTime(FRAME_MS);
  expect(link.getAttribute("href"), "the ring keeps counting, not restarted at frame 0").toBe(importingIcon(4));
  expect(set.mock.calls.some(([, href]) => href === "/favicon.svg"), "HyPlug's own icon never shown in between").toBe(false);
});

import { onlineManager, QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { pauseReads, resumeReads } from "./App";

afterEach(() => { resumeReads(); });

// Signing out (1.129.1): the page's reads stop before the session ends on the
// server, so none is refused (a 401) on its way out.
it("stops the reads going and holds back new ones while the session ends", async () => {
  const client = new QueryClient();
  const read = vi.fn(() => new Promise<string>(() => undefined)); // still going
  client.query({ queryKey: ["bell"], queryFn: read }).catch(() => undefined);
  await pauseReads(client);
  expect(onlineManager.isOnline()).toBe(false);
  expect(client.getQueryState(["bell"])?.fetchStatus).toBe("idle"); // cancelled
  const later = vi.fn(() => Promise.resolve("x"));
  client.query({ queryKey: ["tasks"], queryFn: later }).catch(() => undefined);
  await Promise.resolve();
  expect(later).not.toHaveBeenCalled(); // held back
  resumeReads();
  expect(onlineManager.isOnline()).toBe(true);
});

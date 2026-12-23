import { onlineManager, QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";

import { api } from "./api/client";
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

// One already sent went on to the server, which refused it when it came after
// the session's end (1.254.13): cancelling a query that takes no signal only
// forgets the answer.
it("aborts the reads on their way, and not what is sent later or changes something", async () => {
  const sent: Request[] = [];
  const to = { baseUrl: "http://localhost", fetch: (request: Request) => { sent.push(request); return new Promise<Response>(() => undefined); } };
  const client = new QueryClient();
  client.query({ queryKey: ["me"], queryFn: () => api.GET("/v1/me", to) }).catch(() => undefined);
  void api.POST("/v1/auth/renew", to);
  await vi.waitFor(() => { expect(sent).toHaveLength(2); });
  await pauseReads(client);
  void api.GET("/v1/me", to);
  await vi.waitFor(() => { expect(sent).toHaveLength(3); });
  expect(sent.map((r) => [r.method, r.signal.aborted])).toEqual([["GET", true], ["POST", false], ["GET", false]]);
});

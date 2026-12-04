import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";

import { keepSaved } from "./keepSaved";

it("keeps a record just saved when an older read of it, begun before, finishes afterwards", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const key = ["candidate", "cand_1"];
  let finish: ((v: { version: number }) => void) | undefined;
  client.setQueryData(key, { version: 3 });
  const reading = client.query({ queryKey: key, queryFn: () => new Promise<{ version: number }>((resolve) => { finish = resolve; }), staleTime: 0 })
    .catch(() => undefined); // stopped: the read's own caller hears it was cancelled
  await keepSaved(client, key, { version: 4 }); // the save's answer
  finish?.({ version: 3 }); // the older read comes back after it
  await reading;
  expect(client.getQueryData(key)).toEqual({ version: 4 });
});

it("leaves other records' reads alone", async () => {
  const client = new QueryClient();
  let other = 0;
  void client.query({ queryKey: ["candidate", "cand_2"], queryFn: () => { other += 1; return Promise.resolve({ version: 1 }); } });
  await keepSaved(client, ["candidate", "cand_1"], { version: 4 });
  await Promise.resolve();
  expect(client.getQueryData(["candidate", "cand_2"])).toEqual({ version: 1 });
  expect(other).toBe(1);
});

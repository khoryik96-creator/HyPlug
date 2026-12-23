import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { chatKey, inOrder, newestOf, placeNow } from "./bolaTimeline";

const answers = (...ids: string[]) => ids.map((id) => ({ id }));
const order = (rows: ReturnType<typeof inOrder<{ id: string }, { id: string; place: ReturnType<typeof placeNow> }>>) => rows.map(({ m, here }) => m?.id ?? here?.id);

describe("the chat's order", () => {
  it("keeps what is added here after the answers the chat had then, in the order added", () => {
    const client = new QueryClient(), add = (id: string) => ({ id, place: placeNow(client) });
    client.setQueryData(chatKey, answers("a2", "a1")); // newest first
    const card = add("card"), find = add("find");
    client.setQueryData(chatKey, answers("a3", "a2", "a1"));
    const last = add("last");
    expect(order(inOrder(answers("a1", "a2", "a3"), [last, find, card]))).toEqual(["a1", "a2", "card", "find", "a3", "last"]);
  });

  it("puts it first in an empty chat, after the history when the chat had not loaded, and before answers newer than any it knew", () => {
    const client = new QueryClient(), early = { id: "early", place: placeNow(client) };
    expect(order(inOrder(answers("a1", "a2", "a3"), [early], newestOf(answers("a2", "a1"))))).toEqual(["a1", "a2", "early", "a3"]);
    client.setQueryData(chatKey, []);
    const empty = { id: "empty", place: placeNow(client) };
    expect(order(inOrder(answers("a1"), [empty]))).toEqual(["empty", "a1"]);
    client.setQueryData(chatKey, answers("gone"));
    expect(order(inOrder(answers("a8", "a9"), [{ id: "old", place: placeNow(client) }]))).toEqual(["old", "a8", "a9"]);
  });
});

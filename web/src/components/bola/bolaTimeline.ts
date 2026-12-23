// The order of Bola's chat (1.256.0): its answers, kept by the server, and
// what is kept in this tab alone (a /find, benefits to read). The server's
// clock and this computer's may be minutes apart, so no times are compared:
// what is added here stands after the answers the chat had then.
import type { QueryClient } from "@tanstack/react-query";

import { assistantAnswersKey } from "../../api/keys";

export const chatKey = assistantAnswersKey("chat", "me");
/** Where something was added: after which answer (null: before any; undefined: the chat had not loaded), and its turn in this tab. */
export type Place = { after: string | null | undefined; turn: number };
/** The newest of the chat's answers, which come newest first. */
export const newestOf = (answers: { id: string }[] | undefined) => (answers ? answers[0]?.id ?? null : undefined);

let turns = 0;
/** The end of the chat as it stands. */
export function placeNow(client: QueryClient): Place {
  turns += 1;
  return { after: newestOf(client.getQueryData<{ id: string }[]>(chatKey)), turn: turns };
}

/** The chat in order: its answers, oldest first, and each thing of this tab after the one it followed. first: the newest answer when the chat loaded. */
export function inOrder<A extends { id: string }, T extends { place: Place }>(answers: A[], here: T[], first?: string | null): ({ m: A; here?: undefined } | { m?: undefined; here: T })[] {
  // An answer no longer among them is older than all of them.
  const placed = here.map((h) => ({ here: h, i: answers.findIndex((a) => a.id === (h.place.after === undefined ? first : h.place.after)) }))
    .sort((a, b) => a.i - b.i || a.here.place.turn - b.here.place.turn);
  const after = (i: number) => placed.filter((p) => p.i === i).map((p) => ({ here: p.here }));
  return [...after(-1), ...answers.flatMap((m, i) => [{ m }, ...after(i)])];
}

// Asking the server through a moment's trouble (HyPlug restarting in an
// update, the network away): a request sent again until it is answered
// (throughTrouble), and something being read, sorted or written there asked
// for until it is done (askUntil). Speech, call notes, spoken notes and
// spoken emails all ask this way, so none is lost to one failed question.
import { ApiError } from "../../api/client";

/** How long what starts a sort, a note or an email is sent again: an update's gap is 20 to 40 seconds. */
export const START_MS = 60_000;
/** Between two tries: 2 seconds for the first 30 (most updates are over by then), 15 after. */
const OFTEN_MS = 2000;
const OFTEN_FOR_MS = 30_000;
const SELDOM_MS = 15_000;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A moment's trouble, asked again rather than given up: the network, or the
 * server restarting or overloaded (not a recording it refused).
 */
export function passing(e: unknown): boolean {
  if (e instanceof ApiError) return e.code === "INTERNAL" || e.code === "SERVICE_UNAVAILABLE";
  return !(e instanceof Error && e.message.startsWith("The file is too large"));
}

/**
 * Not done for a passing reason (the server restarting or busy, the
 * network): it can be sent again. id: the server kept the piece's recording
 * and can read it again (retryPiece); null: send it afresh.
 */
export class NotReadYet extends Error {
  constructor(message: string, readonly id: string | null) {
    super(message);
    this.name = "NotReadYet";
  }
}

/**
 * Sends a request until it is answered, through a moment's trouble, for
 * passingMs at most (then NotReadYet, with id). cancelled: nobody waits for
 * it any more, so it is not sent again (the AI's work would be paid for
 * nothing).
 */
export async function throughTrouble<T>(ask: () => Promise<T>, cancelled: () => boolean, passingMs: number, id: string | null = null): Promise<T> {
  const began = Date.now();
  for (;;) {
    try {
      return await ask();
    } catch (e) {
      if (!passing(e) || cancelled()) throw e;
      const trying = Date.now() - began;
      if (trying >= passingMs) throw new NotReadYet(e instanceof Error ? e.message : "The server is not answering.", id);
      await wait(trying < OFTEN_FOR_MS ? OFTEN_MS : SELDOM_MS);
      if (cancelled()) throw e;
    }
  }
}

/**
 * Asks how something is going until read has its result: waits, asks, waits,
 * so never two questions at once, and never with setInterval (a hidden tab
 * would ask once a minute). ask is the request alone: in a moment's trouble
 * it is asked again; any other error of it is thrown. read says what an
 * answer comes to (undefined: it goes on), or throws why there will be none;
 * that is never asked again. every: the pause in ms, or what it is so many
 * ms after the first question. "gone": nobody waits any more; "late": no
 * result within giveUpMs.
 */
export async function askUntil<A, T>(ask: () => Promise<A>, read: (answer: A) => T | undefined, { every, giveUpMs, gone }: {
  every: number | ((asking: number) => number); giveUpMs: number; gone: () => boolean;
}): Promise<{ got: T } | "gone" | "late"> {
  const until = Date.now() + giveUpMs;
  let first: number | null = null; // when it was asked first
  while (Date.now() < until) {
    await wait(typeof every === "number" ? every : every(first === null ? 0 : Date.now() - first));
    if (gone()) return "gone";
    first ??= Date.now();
    let answer: A;
    try {
      answer = await ask();
    } catch (e) {
      if (passing(e)) continue; // asked again in a moment
      throw e;
    }
    if (gone()) return "gone";
    const got = read(answer);
    if (got !== undefined) return { got };
  }
  return "late";
}

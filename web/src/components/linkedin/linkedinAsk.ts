// LinkedIn asked for something a person is waiting for (a company's search, a
// page read into a form, a profile's PDF), with a wait people can bear: after
// ten seconds the page says it is slow, and at a limit HyPlug gives up, stops
// the companion's work and the by-hand message shows (LinkedinByHand.tsx).
import { useCallback, useEffect, useRef, useState } from "react";

import { companionCall, operationId } from "../../companion";

/** After this long the page says LinkedIn is slow, and that the form can be filled in meanwhile. */
export const SLOW_AFTER_MS = 10_000;

/**
 * How long HyPlug waits for each. The companion opens the page in a tab and
 * looks at it every half second: at most 40 looks once it has loaded (20
 * seconds; worker.js withTab), and it usually answers in 3 to 8 seconds. So
 * the limit is those looks and up to 15 seconds for the page to load. A
 * contact is two pages (their profile, then up to 13 looks at their
 * experience); a PDF is given 150 looks (75 seconds; profilepdf.js), as
 * LinkedIn takes its time to make a long one.
 */
export const GIVE_UP_MS = { search: 35_000, company: 35_000, contact: 45_000, pdf: 100_000 } as const;

/** What this page waits for the companion to read just now, by whichever of its boxes. */
const reading = new Set<string>();

/** The companion still has another read in hand: our own just stopped (it lets go within a second), or someone's. */
const BUSY = /busy with another/i;
const BUSY_AGAIN_MS = 1_200;
const BUSY_TRIES = 3;
const GAVE_UP = /did not answer/i;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pause = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Tells the companion to stop: it closes its tab and is free for the next one. */
function letGo(op: string) {
  void companionCall("cancel", { operation_id: op }, 5_000).catch(() => undefined);
}

async function read<T>(op: string, action: string, args: Record<string, unknown>, limitMs: number): Promise<T> {
  reading.add(op);
  try {
    return await companionCall<T>(action, { operation_id: op, ...args }, limitMs);
  } finally {
    reading.delete(op);
  }
}

/**
 * The companion's answer, asked again a moment later while it is still letting go of the read before. While it reads
 * for another box of this page (someone picked, whose profile is read as the next name is searched for), that one's
 * turn comes first: asked again until it is done, for no longer than the limit.
 */
async function answerOf<T>(op: string, action: string, args: Record<string, unknown>, limitMs: number, wanted: () => boolean): Promise<T> {
  const until = Date.now() + limitMs;
  for (let tries = 1; ; tries++) {
    try {
      return await read<T>(op, action, args, limitMs);
    } catch (e) {
      if (!BUSY.test(messageOf(e))) throw e;
      if (reading.size > 0 && Date.now() < until) tries = 0;
      else if (tries >= BUSY_TRIES) throw e;
      await pause(BUSY_AGAIN_MS);
      if (!wanted()) throw e; // stopped meanwhile: not asked again
    }
  }
}

/**
 * One thing asked of LinkedIn at a time. ask's promise gives the answer, null
 * when it was stopped (or another was asked, or the form went away): nothing
 * is filled in then, however late the companion answers. It rejects when
 * LinkedIn could not do it, or took longer than the limit.
 */
export function useLinkedinAsk(limitMs: number) {
  const running = useRef<{ op: string; leave: () => void } | null>(null);
  const gone = useRef(false);
  const [slow, setSlow] = useState(false);
  const [hand, setHand] = useState(false);
  const stop = useCallback(() => {
    const was = running.current;
    if (!was) return;
    running.current = null;
    was.leave();
    reading.delete(was.op);
    letGo(was.op);
  }, []);
  useEffect(() => {
    gone.current = false;
    return () => { gone.current = true; stop(); }; // the form closed: the companion is free again
  }, [stop]);
  const ask = useCallback(<T,>(action: string, args: Record<string, unknown>) => {
    if (gone.current) return Promise.resolve(null); // the form closed while HyPlug itself was asked something first
    stop();
    setHand(false);
    return new Promise<T | null>((resolve, reject) => {
      const op = operationId();
      const mine = () => running.current?.op === op;
      const timer = setTimeout(() => { setSlow(true); }, SLOW_AFTER_MS);
      const over = () => { clearTimeout(timer); setSlow(false); };
      running.current = { op, leave: () => { over(); resolve(null); } };
      answerOf<T>(op, action, args, limitMs, mine).then((answer) => {
        if (!mine()) return;
        running.current = null;
        over();
        resolve(answer);
      }, (e: unknown) => {
        if (!mine()) return;
        running.current = null;
        over();
        if (GAVE_UP.test(messageOf(e))) letGo(op); // it is still at it: stopped, not left busy
        reject(e instanceof Error ? e : new Error(messageOf(e)));
      });
    });
  }, [limitMs, stop]);
  /** They go on by hand: what is running stops, and nothing about LinkedIn is said until it is asked again. */
  const byHand = useCallback(() => { stop(); setHand(true); }, [stop]);
  return { ask, stop, slow, hand, byHand };
}

export type LinkedinAsk = ReturnType<typeof useLinkedinAsk>;

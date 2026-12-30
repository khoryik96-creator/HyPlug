import { useEffect, useLayoutEffect, useRef } from "react";

// What Bola's chat scrolls to. "Needs you now" stands last in it, after the
// conversation, so the end of the chat is not what was asked last: with a few
// rows due, that would be scrolled out of sight, a question of Bola's with it.

const GAP = 10; // px kept clear above and below what is brought into view
const START = 90; // px of a client's card that show it is there: its name and the first of what is saved
const NEAR = 20; // px off a place and still there

/** Where something in the chat starts and ends, from the top of all that is in it. */
function placeOf(chat: Element, el: Element) {
  const top = el.getBoundingClientRect().top - chat.getBoundingClientRect().top + chat.scrollTop;
  return { top, bottom: top + el.getBoundingClientRect().height };
}

/**
 * Brings the newest thing asked in this chat into view, all of it (its end,
 * when it is longer than the chat), with what needs the recruiter under it as
 * far as it fits. The end of the chat instead until something is asked
 * (`asked`): "Needs you now" is what it is opened for. An answer being
 * written is followed, but not for one who has scrolled elsewhere since.
 * A client's terms or benefits under it (1.299.0) are read from their start,
 * not their end; `read` counts those that came in, each at its full height.
 */
export function useNewestInView({ asked, count, newest, written, minimised, read = 0 }: { asked: boolean; count: number; newest: string | null; written: number; minimised: boolean; read?: number }) {
  const body = useRef<HTMLDivElement>(null);
  const put = useRef<{ top: number; what: string; seen: Map<Element, number> } | null>(null); // where the chat was last put, for what, and where each turn was seen then
  useEffect(() => {
    const chat = body.current;
    if (!chat || minimised) { put.current = null; return; }
    const what = `${String(asked)} ${String(count)}`; // the same: only its answer has grown or come in
    const most = chat.scrollHeight - chat.clientHeight;
    const turns = [...chat.querySelectorAll(".bola-turn")];
    const seen = () => new Map(turns.map((t) => [t, t.getBoundingClientRect().top]));
    if (put.current?.what === what && Math.abs(chat.scrollTop - Math.min(put.current.top, most)) > NEAR && !anySame(put.current.seen, seen())) return;
    const turn = asked ? turns.at(-1) : undefined;
    const at = turn && placeOf(chat, turn), card = turn?.querySelector(".bola-client");
    if (at && card) at.bottom = Math.min(at.bottom, placeOf(chat, card).top + START);
    chat.scrollTop = at ? Math.max(at.top - GAP, at.bottom + GAP - chat.clientHeight) : chat.scrollHeight;
    put.current = { top: chat.scrollTop, what, seen: seen() };
  }, [asked, count, newest, written, minimised, read]);
  return body;
}

/**
 * Whether a turn is still seen where it was: then nobody has scrolled. The
 * browser itself moves the chat along as something above what is seen grows
 * (a client's card that comes in), so that what is read stays where it is.
 */
function anySame(was: Map<Element, number>, now: Map<Element, number>): boolean {
  return [...was].some(([turn, top]) => Math.abs((now.get(turn) ?? Infinity) - top) < 1);
}

/**
 * Keeps the end of one of Bola's messages in view as it grows (a client's
 * benefits: the card as its companies are found, then what was read), so its
 * button is never left below the chat's edge; but never the box being typed
 * in (the card's company search) above it. One who has scrolled up to read
 * something else is left there.
 */
export function useKeptInView(keep: boolean) {
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = message.current, chat = el?.closest(".bola-chat-body");
    if (!keep || !el || !chat || typeof ResizeObserver === "undefined") return; // no ResizeObserver in jsdom
    let height = el.offsetHeight;
    const seen = new ResizeObserver(() => {
      const grown = el.offsetHeight - height;
      height = el.offsetHeight;
      const end = placeOf(chat, el).bottom + GAP - chat.clientHeight; // scrolled to here, its end is in view
      if (grown <= 0 || end - grown > chat.scrollTop + NEAR) return;
      const typing = document.activeElement;
      const to = typing instanceof HTMLInputElement && el.contains(typing) ? Math.min(end, placeOf(chat, typing.labels?.[0] ?? typing).top - GAP) : end;
      if (to > chat.scrollTop) chat.scrollTop = to;
    });
    seen.observe(el);
    return () => { seen.disconnect(); };
  }, [keep]);
  return message;
}

/**
 * What a press opens or folds in a card (all of a client's benefits, 1.300.0)
 * is read from its start: that stays where it is seen, or comes to the top of
 * the chat when it was above it. Left alone, Chrome keeps the button where it
 * was pressed, and it is the end of a long list that is seen. `start` finds
 * where it starts; what comes back is called before the change.
 */
export function useReadFromStart(start: () => Element | null | undefined) {
  const was = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (was.current === null) return;
    const el = start(), chat = el?.closest(".bola-chat-body");
    if (el && chat) {
      const off = el.getBoundingClientRect().top - Math.max(was.current, chat.getBoundingClientRect().top + GAP);
      chat.scrollTop += off;
    }
    was.current = null;
  });
  return () => { was.current = start()?.getBoundingClientRect().top ?? null; };
}

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { pressOnce, useNextDone } from "../today/nextDone";
import { TodayLast } from "../today/TodayLast";
import { leadsOwn, plainTitle, type TodayItem } from "../today/todayModel";
import { type Choice, useTodayChoices } from "../today/useToday";
import { BolaOrb } from "./BolaBall";
import type { Vec } from "./bolaThrow";
import { type BubbleAt, bubbleAt, type Nudges, nudgeLine } from "./nudgeRows";

const SHOWN = 5;
const BUBBLE_MS = 15_000;

/**
 * What needs the recruiter now (1.233.0), at the end of Bola's chat: their
 * follow-ups due, the jobs with possible candidates nobody has looked at and
 * those with people worth a call again, and who to pitch to a company that is
 * hiring, each opening where it is done, with Done on every one (first, on a line of
 * its own) and Later as on the dashboard's Today list (the same marks), and
 * Undo. The rest stay on Today.
 */
export function BolaNudges({ nudges, zone }: { nudges: Nudges; zone?: string }) {
  const { choose, undo, busy } = useTodayChoices(zone);
  const [last, setLast] = useState<Choice | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const goOnFrom = useNextDone(list, !busy, nudges);
  const rows = [...nudges.follow, ...nudges.matches, ...nudges.again, ...nudges.pitch];
  if (rows.length === 0 && !last) return null;
  const pick = (it: TodayItem, gone: "done" | "later") => {
    const c: Choice = { it, gone, ...(gone === "later" ? { later: "tomorrow" as const } : {}) };
    setLast(c);
    choose.mutate(c, { onError: () => { setLast(null); } });
  };
  return (
    <div className="bola-says bola-nudges" role="region" aria-label="Needs you now">
      <BolaOrb size="s" />
      <div className="bola-msg bola">
        <p><strong>Needs you now:</strong> {rows.length > 0 ? nudgeLine(nudges) : "nothing else"}.</p>
        {last && <TodayLast last={last} className="small bola-nudge-last" busy={busy} onUndo={() => { undo.mutate(last.it); setLast(null); }} />}
        <ul className="bola-nudge-list" ref={list}>
          {rows.slice(0, SHOWN).map((it, at) => {
            const named = plainTitle(it);
            const lead = leadsOwn(it);
            return (
              <li key={it.key}>
                <a href={it.action.href}>{it.title.map((t, i) => (t.strong ? <b key={i}>{t.text}</b> : <span key={i}>{t.text}</span>))}</a>
                <span className="muted small"> · {it.why}</span>
                <span className="bola-nudge-act">
                  <button type="button" className="link small td-finish" disabled={busy} aria-label={`Done: ${named}`}
                    title={lead ? "Done: the follow-up counts as sent" : "Done: off your list, into the Archive"} onKeyDown={pressOnce}
                    onClick={(e) => { if (e.detail === 0) goOnFrom(at); pick(it, "done"); }}>Done</button>
                  {it.choices.includes("later") && <button type="button" className="link small" disabled={busy} aria-label={`${lead ? "In 2 days" : "Tomorrow"}: ${named}`}
                    onClick={() => { pick(it, "later"); }}>{lead ? "In 2 days" : "Tomorrow"}</button>}
                </span>
              </li>
            );
          })}
        </ul>
        {rows.length > SHOWN && <p className="small"><a href="#/">{rows.length - SHOWN} more on your Today list</a></p>}
        <ErrorMessage error={choose.error ?? undo.error} />
      </div>
    </div>
  );
}

/**
 * A small bubble under the ball when something new needs the recruiter
 * (1.233.0): what, and Show to open the chat at it. It goes by itself after
 * 15 seconds (onGone; the ball keeps its dot until the chat is opened) or
 * with ✕, which counts them as seen. Above the ball when it was thrown low.
 */
export function BolaNudgeBubble({ nudges, ballRef, ballAt = null, onShow, onDismiss, onGone }: {
  nudges: Nudges; ballRef: RefObject<HTMLButtonElement | null>; ballAt?: Vec | null; onShow: () => void; onDismiss: () => void; onGone: () => void;
}) {
  const [at, setAt] = useState<BubbleAt | null>(null);
  const gone = useRef(onGone);
  useEffect(() => { gone.current = onGone; }, [onGone]);
  useLayoutEffect(() => {
    const place = () => {
      const r = ballRef.current?.getBoundingClientRect();
      const bar = document.querySelector(".topbar")?.getBoundingClientRect().bottom ?? 0;
      setAt(r ? bubbleAt(r, { w: window.innerWidth, h: window.innerHeight }, bar) : null);
    };
    place();
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("resize", place); };
  }, [ballRef, ballAt?.x, ballAt?.y]); // placed again where the ball is shown now: it steps aside from the page (1.240.0)
  useEffect(() => {
    const t = setTimeout(() => { gone.current(); }, BUBBLE_MS);
    return () => { clearTimeout(t); };
  }, []);
  if (!at) return null;
  return createPortal(
    <div className="bola-bubble" role="status" style={{ top: at.top, bottom: at.bottom, left: at.left }}>
      <span><strong>Bola:</strong> {nudgeLine(nudges)}</span>
      <button type="button" className="link" onClick={onShow}>Show</button>
      <button type="button" className="icon-action" aria-label="Dismiss" onClick={onDismiss}><CloseIcon /></button>
    </div>,
    document.body,
  );
}

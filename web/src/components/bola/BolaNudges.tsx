import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import type { TodayItem } from "../today/todayModel";
import { plainTitle } from "../today/TodayRow";
import { useTodayChoices } from "../today/useToday";
import { BolaOrb } from "./BolaBall";
import type { Vec } from "./bolaThrow";
import { type BubbleAt, bubbleAt, type Nudges, nudgeLine } from "./nudgeRows";

const SHOWN = 5;
const BUBBLE_MS = 15_000;

/**
 * What needs the recruiter now (1.233.0), at the end of Bola's chat: their
 * follow-ups due and the jobs with possible candidates nobody has looked at,
 * each opening where it is done, with Done and Later as on the dashboard's
 * Today list (the same marks). The rest stay on Today.
 */
export function BolaNudges({ nudges, zone }: { nudges: Nudges; zone?: string }) {
  const { choose } = useTodayChoices(zone);
  const rows = [...nudges.follow, ...nudges.matches];
  if (rows.length === 0) return null;
  const pick = (it: TodayItem, gone: "done" | "later") => { choose.mutate({ it, gone, ...(gone === "later" ? { later: "tomorrow" as const } : {}) }); };
  return (
    <div className="bola-says bola-nudges" role="region" aria-label="Needs you now">
      <BolaOrb size="s" />
      <div className="bola-msg bola">
        <p><strong>Needs you now:</strong> {nudgeLine(nudges)}.</p>
        <ul className="bola-nudge-list">
          {rows.slice(0, SHOWN).map((it) => {
            const named = plainTitle(it);
            const lead = it.kind === "lead_follow_up";
            return (
              <li key={it.key}>
                <a href={it.action.href}>{it.title.map((t, i) => (t.strong ? <b key={i}>{t.text}</b> : <span key={i}>{t.text}</span>))}</a>
                <span className="muted small"> · {it.why}</span>
                <span className="bola-nudge-act">
                  {it.choices.includes("done") && <button type="button" className="link small" disabled={choose.isPending} aria-label={`${lead ? "Sent" : "Done"}: ${named}`}
                    onClick={() => { pick(it, "done"); }}>{lead ? "Sent" : "Done"}</button>}
                  {it.choices.includes("later") && <button type="button" className="link small" disabled={choose.isPending} aria-label={`${lead ? "In 2 days" : "Tomorrow"}: ${named}`}
                    onClick={() => { pick(it, "later"); }}>{lead ? "In 2 days" : "Tomorrow"}</button>}
                </span>
              </li>
            );
          })}
        </ul>
        {rows.length > SHOWN && <p className="small"><a href="#/">{rows.length - SHOWN} more on your Today list</a></p>}
        <ErrorMessage error={choose.error} />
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

// A done row, under "Done today" and in the Archive (1.259.0): its tag, what
// it was (a link to its record), when, and Put back where that brings it
// back to the list. Its words are made from the records as they are now.
import { UndoIcon } from "../ActionIcons";
import { clockAt, HOW, plainTitle, type TodayFinished, tone } from "./todayModel";
import { Words } from "./TodayRow";

export function FinishedRow({ it, zone, busy, onPutBack }: { it: TodayFinished; zone?: string; busy: boolean; onPutBack: (it: TodayFinished) => void }) {
  const how = HOW[it.how];
  return (
    <li className={it.gone ? "td-fin gone" : "td-fin"} aria-label={plainTitle(it)}>
      <span className={`td-kind k-${tone(it)}`}>{it.label}</span>
      <div className="td-fin-what">
        {it.href ? <a href={it.href}><Words title={it.title} /></a> : <Words title={it.title} />}
        <span className="muted small td-fin-when">{how && <b>{how} · </b>}<time dateTime={it.doneAt}>{clockAt(it.doneAt, zone)}</time></span>
      </div>
      {it.canPutBack && (
        <button type="button" className="td-sm td-back" disabled={busy} title="Put back on your Today list" aria-label={`Put back: ${plainTitle(it)}`}
          onClick={() => { onPutBack(it); }}><UndoIcon /><span>Put back</span></button>
      )}
    </li>
  );
}

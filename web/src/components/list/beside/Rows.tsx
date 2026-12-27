// The list beside what is open: each with its initials in its colour, its name,
// and what matters most of it at the right. The initials choose it (to email,
// for a folder or a job), its name opens it.
import type { ReactNode } from "react";

import { CheckIcon } from "../../ActionIcons";

export interface Row {
  id: string;
  name: string;
  /** Its initials, in the colour of what `is` says (its status, role or category). */
  disc: { letters: string; fill: string; edge: string; is: string; square?: boolean };
  /** Beside its name, at the right. */
  top?: ReactNode;
  /** Under its name; and at the right of that. */
  under: string;
  end?: ReactNode;
  /** A third line. */
  more?: ReactNode;
}

/** A name in this list, to bring it into view: another page may be kept behind this one, with the same ones. */
export const nameIn = (list: HTMLElement | null, id: string) => list?.querySelector<HTMLElement>(`[data-row="${id}"]`);

export function Rows({ label, rows, openId, read, drafts, chosen, onChoose, onOpen, onArrow, busy }: {
  label: string;
  rows: readonly Row[];
  openId: string | undefined;
  /** Those read since the page opened, marked so: "CV read". */
  read?: { ids: ReadonlySet<string>; says: string };
  /** Those with a note typed and not saved yet. */
  drafts: { has: (id: string) => boolean };
  /** Those chosen; none can be without onChoose. */
  chosen: ReadonlySet<string>;
  onChoose?: (at: number, on: boolean) => void;
  onOpen: (at: number) => void;
  /** ↑ (-1) or ↓ (1) pressed in the list. */
  onArrow: (step: 1 | -1) => void;
  /** Another search is under way: these are the ones found before it. */
  busy: boolean;
}) {
  return (
    <ul className="cvs-people" aria-label={label} aria-busy={busy || undefined} onKeyDown={(e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      e.preventDefault();
      onArrow(e.key === "ArrowDown" ? 1 : -1);
    }}>
      {rows.map(({ id, name, disc, top, under, end, more }, i) => {
        const on = chosen.has(id), open = id === openId, wasRead = read !== undefined && read.ids.has(id) && !open;
        const face = <span className={`cvs-face${disc.square ? " square" : ""}${on ? " on" : ""}`} style={on ? undefined : { background: disc.fill, boxShadow: `inset 0 0 0 2px ${disc.edge}` }} aria-hidden="true">{on ? <CheckIcon /> : disc.letters}</span>;
        return (
          <li key={id} className={`${open ? "open" : ""}${on ? " chosen" : ""}`}>
            {onChoose
              ? <button type="button" className="cvs-pick" aria-pressed={on} title={`${disc.is}. Press to choose`} onClick={() => { onChoose(i, !on); }}><span className="visually-hidden">Choose {name}</span>{face}</button>
              : <span className="cvs-pick" title={disc.is}>{face}</span>}
            <button type="button" data-row={id} className="cvs-who" aria-current={open ? "true" : undefined} onClick={() => { onOpen(i); }}>
              <span className="cvs-top">
                <span className={`cvs-name${wasRead ? " read" : ""}`}>{name}</span>
                {wasRead && <span className="cvs-read-mark" title={read.says}><CheckIcon /><span className="visually-hidden">{read.says}</span></span>}
                {drafts.has(id) && <span className="cvs-draft">note not saved</span>}
                <span className="cvs-when">{top}</span>
              </span>
              <span className="cvs-under">
                <span className="cvs-job">{under}</span>
                <span className="cvs-pay">{end}</span>
              </span>
              {more}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

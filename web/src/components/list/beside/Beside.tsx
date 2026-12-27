// A list with what is open beside it: those found on the left, on the right
// the one open (a candidate's CV, a contact, a company), with what is known of
// it at its side. A name opens it; Previous and Next, or the arrow keys, go
// through them, and at the list's end Next goes on into the next page of
// results; with something typed there and not saved, it is asked first. On a
// phone the list and what is open take turns.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { Permission, Schemas } from "../../../api/client";
import { usePageHidden } from "../../keptPages";
import { useUnsavedInside } from "../../unsavedInside";
import { useUnderBars } from "../../useUnderBars";
import { Chevron } from "./Chevron";
import type { Kept } from "./kept";
import { NoteBoxes } from "./NoteBoxes";
import { nameIn } from "./Rows";
import { useBesideKeys } from "./useBesideKeys";
import { useLayout } from "./useLayout";
import { useOpenOne } from "./useOpenOne";
import "./beside-list.css";

/** What the list found, a page at a time. */
export interface Found<T> {
  /** What was looked for: another search starts at its first again. */
  key: string;
  items: T[];
  /** Another search is under way: these are not its results yet. */
  waiting: boolean;
  /** They could not be read (the page says why): that there are none is not said. */
  failed: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  nextOf: () => void;
}

interface RowsOf<T> { items: T[]; openId: string | undefined; onOpen: (at: number) => void; onArrow: (step: 1 | -1) => void; busy: boolean }
const Drawn = <T,>({ draw, ...p }: RowsOf<T> & { draw: (p: RowsOf<T>) => ReactNode }) => draw(p);

export interface Words {
  /** Going through them: "Go through the CVs". */
  go: string;
  /** What is open, by its name: "Resume of Dana Lim"; and while nothing is. */
  open: (name: string) => string;
  nothingOpen: string;
  nobody: string;
  looking: string;
  /** In its place when the list is empty. */
  none: string;
}

export function Beside<T>({ kind, found, of, kept, words, permissions, head, chosenBar, after, shown, list, card, side, sideShown = true, className = "" }: {
  kind: Schemas["NoteSubjectType"];
  found: Found<T>;
  of: (item: T) => { id: string; name: string };
  kept: Kept<T>;
  words: Words;
  permissions: readonly Permission[];
  /** Over the list: the search and its filters. */
  head: ReactNode;
  /** What can be done with those chosen: in the place of Previous and Next. */
  chosenBar: ReactNode;
  /** Under the list. */
  after?: ReactNode;
  /** This look is the one chosen; else this is only kept for what is typed and not saved. */
  shown: boolean;
  /** The rows: which is open, opening one, ↑ and ↓ in the list. */
  list: (p: RowsOf<T>) => ReactNode;
  /** What is shown of the one open. */
  card: (item: T, p: { following: T | undefined; /** Those listed, for what is asked of all of them at once; it alone when the list no longer has it. */ among: T[]; mayClose: (part: Element | null) => boolean }) => ReactNode;
  /** At its side: over the box to write a note. */
  side: (item: T, p: { among: T[]; mayClose: (part: Element | null) => boolean }) => ReactNode;
  sideShown?: boolean;
  className?: string;
}) {
  const area = useRef<HTMLDivElement>(null), rows = useRef<HTMLDivElement>(null), paper = useRef<HTMLElement>(null);
  const layout = useLayout(area);
  const bars = useUnderBars();
  const pageHidden = usePageHidden();
  const { first, held, drafts, markSeen, setHeld } = kept;
  const [reading, setReading] = useState(false); // on a phone: what is open, in the list's place
  const [opened, setOpened] = useState(false);
  // Those found before stay while another search is under way.
  const [before, setBefore] = useState({ key: found.key, items: found.items });
  if (!found.waiting && (before.key !== found.key || before.items !== found.items)) setBefore({ key: found.key, items: found.items });
  const { key, items } = found.waiting ? before : found;
  const one = useOpenOne({ items, idOf: (x) => of(x).id, searchKey: key, held, loadingMore: found.loadingMore, onMore: found.hasMore && !found.waiting ? found.nextOf : undefined });
  const [asked, setAsked] = useState<T | null>(null);
  if (first !== asked) {
    setAsked(first);
    if (first && !held) { one.keep(first); setReading(true); }
  }
  const item = shown || held ? one.current : undefined;
  const mayClose = useUnsavedInside(paper, ".note-line", (typed) => {
    if (!typed && held) one.keep(held);
    setHeld(typed ? item ?? null : null);
  });
  const it = item && of(item), among = !item || items.some((x) => of(x).id === it?.id) ? items : [item];
  const cardShown = shown && layout !== null && (layout !== "turns" || reading);
  if (cardShown && !opened) setOpened(true); // once open, it stays as it was read when the list has its turn

  const id = it?.id, read = cardShown && !pageHidden;
  useEffect(() => { if (id && read) markSeen(id); }, [id, read, markSeen]);
  useEffect(() => { if (id) follow(rows.current, id); }, [id]);
  const step = (by: 1 | -1) => {
    if ((by === 1 ? one.ends : one.at <= 0) || !mayClose(paper.current)) return; // nowhere to go: nothing to ask
    if (by === 1) one.next(); else one.previous();
  };
  useBesideKeys(shown && !pageHidden, step);

  const turns = layout === "turns";
  const open = (at: number) => {
    const next = items[at];
    if ((next && of(next).id) !== id && !mayClose(paper.current)) return;
    flushSync(() => { one.open(at); setReading(true); });
    if (turns) toTop(area.current, bars ?? 0);
  };
  const back = () => {
    flushSync(() => { setReading(false); });
    if (id) nameIn(rows.current, id)?.focus(); // brings it into view
  };
  const all = `${String(items.length)}${found.hasMore ? "+" : ""}`;
  const place = items.length === 0 ? (found.failed ? "" : words.nobody) : one.at < 0 ? `${all} found` : `${String(one.at + 1)} of ${all}`;
  const go = (
    <>
      <button type="button" className="cvs-go" disabled={one.at <= 0} onClick={() => { step(-1); }}><Chevron back /><span>Previous</span></button>
      <span className="cvs-place" role="status">{place}</span>
      <button type="button" className="cvs-go" disabled={one.ends || one.loading} onClick={() => { step(1); }}>
        <span>{one.loading ? "Loading…" : one.loads ? "Load more" : "Next"}</span><Chevron />
      </button>
    </>
  );
  return (
    <div ref={area} hidden={!shown} className={`cvs ${layout ?? "side"}${turns && reading ? " reading" : ""}`} style={bars === null ? undefined : { "--under-bars": `${String(bars)}px` } as CSSProperties}>
      <div className="cvs-list">
        {head}
        <div className={`cvs-people-card${found.waiting ? " waiting" : ""}`} ref={rows}>
          {shown && items.length > 0 && <Drawn draw={list} items={items} openId={id} onOpen={open} onArrow={step} busy={found.waiting} />}
          {items.length === 0 && found.waiting && <p className="cvs-nobody" role="status">{words.looking}</p>}
          {found.hasMore && !found.waiting && <button type="button" className="cvs-show-more" disabled={found.loadingMore} onClick={found.nextOf}>{found.loadingMore ? "Loading…" : "Show more"}</button>}
          {after}
        </div>
        {chosenBar ?? <nav className="cvs-foot" aria-label={words.go}>{go}</nav>}
      </div>
      {(opened || drafts.size > 0) && (
        <section ref={paper} className={`cvs-card${sideShown ? " with-side" : ""}${className && ` ${className}`}`} hidden={!cardShown} aria-label={it ? words.open(it.name) : words.nothingOpen}>
          {turns && <nav className="cvs-back" aria-label={words.go}><button type="button" className="link" onClick={back}><Chevron back />Back to results</button><span>{go}</span></nav>}
          {item && card(item, { following: one.following, among, mayClose })}
          {!item && <p className="cvs-none">{found.waiting || found.failed ? "" : words.none}</p>}
          {/* Always here while the card is: a note typed is never lost with the one it is for. */}
          <aside className="cvs-side" hidden={!sideShown && it !== undefined} aria-label={it ? `About ${it.name}` : "Notes not saved yet"}>
            {item && (sideShown || held) && side(item, { among, mayClose })}
            <NoteBoxes kind={kind} open={it} drafts={drafts} listed={(who) => items.some((x) => of(x).id === who)} onDraft={kept.markDraft} permissions={permissions} />
          </aside>
        </section>
      )}
    </div>
  );
}

/** The open one's row brought into view in the list, never moving the page; the focus goes with it when it was on a name there. */
function follow(list: HTMLElement | null, id: string) {
  const name = nameIn(list, id);
  if (!list || !name) return;
  const room = list.getBoundingClientRect(), row = name.getBoundingClientRect();
  if (row.top < room.top) list.scrollTo({ top: list.scrollTop - (room.top - row.top) - 6 });
  else if (row.bottom > room.bottom) list.scrollTo({ top: list.scrollTop + (row.bottom - room.bottom) + 6 });
  const at = document.activeElement;
  if (at !== name && at?.classList.contains("cvs-who") && list.contains(at)) name.focus({ preventScroll: true });
}

/** The page moved so that this is at the top of the window (under the bars: its scroll-margin). */
function toTop(el: HTMLElement | null, bars: number) {
  if (el && el.getBoundingClientRect().top < bars) el.scrollIntoView();
}

// The Candidates page as CVs: the people found on the left, on the right the
// CV of the one open, with what is known of them beside it. A name opens
// theirs; Previous and Next, or the arrow keys, go through them, and at the
// list's end Next goes on into the next page of results; with something typed
// there and not saved, it is asked first. On a phone the list and the CV take
// turns.
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { Permission } from "../../api/client";
import { usePageHidden } from "../../components/keptPages";
import { useUnsavedInside } from "../../components/unsavedInside";
import { useUnderBars } from "../../components/useUnderBars";
import { Chevron } from "./Chevron";
import { CvDesk } from "./CvDesk";
import { type Drafts, NoteBoxes } from "./NoteBoxes";
import { PeopleList, personIn } from "./PeopleList";
import { PersonBand } from "./PersonBand";
import { SidePanel, type SideTab } from "./SidePanel";
import type { CandidateSearch, Hit } from "./useCandidateSearch";
import { useCvKeys } from "./useCvKeys";
import { useDetails } from "./useDetails";
import { useLayout } from "./useLayout";
import { useOpenPerson } from "./useOpenPerson";
import "./cv-browser.css";

export function CvBrowser({ search, permissions, canAddToJob, head, chosenBar, after, chosen, onChoose, seen, onSeen, drafts, onDraft, held, onHeld, shown, first }: {
  search: CandidateSearch;
  permissions: Permission[];
  canAddToJob: boolean;
  /** Over the list: the search and its filters. */
  head: ReactNode;
  /** What can be done with those chosen: in the place of Previous and Next. */
  chosenBar: ReactNode;
  /** Under the list. */
  after: ReactNode;
  chosen: ReadonlySet<string>;
  /** Choosing someone; left out for who may do nothing with those chosen. */
  onChoose?: (hit: Hit, on: boolean) => void;
  /** Those whose CV was read since the page opened. */
  seen: ReadonlySet<string>;
  onSeen: (id: string) => void;
  drafts: Drafts;
  onDraft: (id: string, name: string, typed: boolean) => void;
  /** Whoever has something else typed beside or in place of their CV and not saved (a note being changed): they stay open. */
  held: Hit | null;
  onHeld: (hit: Hit | null) => void;
  /** The CVs are the look chosen; else this is only kept for what is typed and not saved. */
  shown: boolean;
  /** Whose CV was asked for in the table: they are open first. */
  first: Hit | null;
}) {
  const area = useRef<HTMLDivElement>(null), people = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null);
  const layout = useLayout(area);
  const bars = useUnderBars();
  const pageHidden = usePageHidden();
  const [tab, setTab] = useState<SideTab>("details");
  const [details, flipDetails] = useDetails();
  const [reading, setReading] = useState(false); // on a phone: the CV, in the list's place
  const [opened, setOpened] = useState(false);
  // Those found before stay while another search is under way.
  const [kept, setKept] = useState({ key: search.key, hits: search.hits });
  if (!search.waiting && (kept.key !== search.key || kept.hits !== search.hits)) setKept({ key: search.key, hits: search.hits });
  const { key, hits } = search.waiting ? kept : search;
  const person = useOpenPerson({ hits, searchKey: key, held, loadingMore: search.loadingMore, onMore: search.hasMore && !search.waiting ? search.nextOf : undefined });
  const [asked, setAsked] = useState<Hit | null>(null);
  if (first !== asked) {
    setAsked(first);
    if (first && !held) { person.keep(first); setReading(true); }
  }
  const hit = shown || held ? person.current : undefined;
  const mayClose = useUnsavedInside(card, ".note-line", (typed) => {
    if (!typed && held) person.keep(held);
    onHeld(typed ? hit ?? null : null);
  });
  const c = hit?.candidate;
  const cvShown = shown && layout !== null && (layout !== "turns" || reading);
  if (cvShown && !opened) setOpened(true); // once open, a CV stays as it was read when the list has its turn

  const id = c?.id, read = cvShown && !pageHidden;
  useEffect(() => { if (id && read) onSeen(id); }, [id, read, onSeen]);
  useEffect(() => { if (id) follow(people.current, id); }, [id]);
  const step = (by: 1 | -1) => {
    if ((by === 1 ? person.ends : person.at <= 0) || !mayClose(card.current)) return; // nowhere to go: nothing to ask
    if (by === 1) person.next(); else person.previous();
  };
  useCvKeys(shown && !pageHidden, step);

  const turns = layout === "turns";
  const open = (at: number) => {
    if (hits[at]?.candidate.id !== id && !mayClose(card.current)) return;
    flushSync(() => { person.open(at); setReading(true); });
    if (turns) toTop(area.current, bars ?? 0);
  };
  const back = () => {
    flushSync(() => { setReading(false); });
    if (id) personIn(people.current, id)?.focus(); // brings it into view
  };
  const all = `${String(hits.length)}${search.hasMore ? "+" : ""}`;
  const place = hits.length === 0 ? "Nobody" : person.at < 0 ? `${all} found` : `${String(person.at + 1)} of ${all}`;
  const go = (
    <>
      <button type="button" className="cvs-go" disabled={person.at <= 0} onClick={() => { step(-1); }}><Chevron back /><span>Previous</span></button>
      <span className="cvs-place" role="status">{place}</span>
      <button type="button" className="cvs-go" disabled={person.ends || person.loading} onClick={() => { step(1); }}>
        <span>{person.loading ? "Loading…" : person.loads ? "Load more" : "Next"}</span><Chevron />
      </button>
    </>
  );
  return (
    <div ref={area} hidden={!shown} className={`cvs ${layout ?? "side"}${turns && reading ? " reading" : ""}`} style={bars === null ? undefined : { "--under-bars": `${String(bars)}px` } as CSSProperties}>
      <div className="cvs-list">
        {head}
        <div className={`cvs-people-card${search.waiting ? " waiting" : ""}`} ref={people}>
          {shown && hits.length > 0 && <PeopleList hits={hits} openId={id} seen={seen} drafts={drafts} chosen={chosen} onChoose={onChoose} onOpen={open} onArrow={step} busy={search.waiting} />}
          {hits.length === 0 && search.waiting && <p className="cvs-nobody" role="status">Looking for them…</p>}
          {search.hasMore && !search.waiting && <button type="button" className="cvs-show-more" disabled={search.loadingMore} onClick={search.nextOf}>{search.loadingMore ? "Loading…" : "Show more"}</button>}
          {after}
        </div>
        {chosenBar ?? <nav className="cvs-foot" aria-label="Go through the CVs">{go}</nav>}
      </div>
      {(opened || drafts.size > 0) && (
        <section ref={card} className={`cvs-card${details ? " with-side" : ""}`} hidden={!cvShown} aria-label={c ? `Resume of ${c.fullName}` : "Resume"}>
          {turns && <nav className="cvs-back" aria-label="Go through the CVs"><button type="button" className="link" onClick={back}><Chevron back />Back to results</button><span>{go}</span></nav>}
          {hit && c && <PersonBand key={c.id} hit={hit} permissions={permissions} canAddToJob={canAddToJob} marks={search.marks} showLevel={search.showLevel} />}
          {c && <CvDesk candidate={c} marks={search.marks} permissions={permissions} following={person.following?.id} details={details} onDetails={flipDetails} mayClose={mayClose} />}
          {!c && <p className="cvs-none">{search.waiting ? "" : "No CV to show: nobody is in the list."}</p>}
          {/* Always here while the card is: a note typed is never lost with the person it is for. */}
          <aside className="cvs-side" hidden={!details && c !== undefined} aria-label={c ? `About ${c.fullName}` : "Notes not saved yet"}>
            {c && (details || held) && <SidePanel candidate={c} permissions={permissions} tab={tab} onTab={setTab} mayClose={mayClose} />}
            <NoteBoxes open={c && { id: c.id, name: c.fullName }} drafts={drafts} listed={(who) => hits.some((h) => h.candidate.id === who)} onDraft={onDraft} permissions={permissions} />
          </aside>
        </section>
      )}
    </div>
  );
}

/** The open person's row brought into view in the list, never moving the page; the focus goes with it when it was on a name there. */
function follow(list: HTMLElement | null, id: string) {
  const name = personIn(list, id);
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

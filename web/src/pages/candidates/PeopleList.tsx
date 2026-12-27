// The people found, beside the CV of the one open: each with their status in
// colour, their job, when they can start and what they want. Their circle
// chooses them (to email, for a folder or a job), their name opens their CV.
import { initials } from "../../components/candidateColumns";
import { shortRange, statusLook } from "../../components/candidateLook";
import { snippetParts } from "../../components/search/candidateSearch";
import { MatchMark } from "../../components/search/MatchLine";
import { formatNotice } from "../../labels";
import type { Hit } from "./useCandidateSearch";

/** A person's name in this list, to bring it into view: another Candidates page may be kept behind this one, with the same people. */
export const personIn = (list: HTMLElement | null, id: string) => list?.querySelector<HTMLElement>(`[data-person="${id}"]`);

export function PeopleList({ hits, openId, seen, drafts, chosen, onChoose, onOpen, onArrow, busy }: {
  hits: readonly Hit[];
  openId: string | undefined;
  /** Those whose CV was read since the page opened. */
  seen: ReadonlySet<string>;
  /** Those with a note typed and not saved yet. */
  drafts: { has: (id: string) => boolean };
  /** Those chosen; none can be without onChoose. */
  chosen: ReadonlySet<string>;
  onChoose?: (hit: Hit, on: boolean) => void;
  onOpen: (at: number) => void;
  /** ↑ (-1) or ↓ (1) pressed in the list. */
  onArrow: (step: 1 | -1) => void;
  /** Another search is under way: these are the ones found before it. */
  busy: boolean;
}) {
  return (
    <ul className="cvs-people" aria-label="Candidates" aria-busy={busy || undefined} onKeyDown={(e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== "ArrowDown" && e.key !== "ArrowUp")) return;
      e.preventDefault();
      onArrow(e.key === "ArrowDown" ? 1 : -1);
    }}>
      {hits.map((hit, i) => {
        const c = hit.candidate;
        const look = statusLook(c.availability);
        const on = chosen.has(c.id), open = c.id === openId, read = seen.has(c.id) && !open;
        const face = <span className={`cvs-face${on ? " on" : ""}`} style={on ? undefined : { background: look.bg, boxShadow: `inset 0 0 0 2px ${look.edge}` }} aria-hidden="true">{on ? <Tick /> : initials(c.fullName)}</span>;
        return (
          <li key={c.id} className={`${open ? "open" : ""}${on ? " chosen" : ""}`}>
            {onChoose
              ? <button type="button" className="cvs-pick" aria-pressed={on} aria-label={`Choose ${c.fullName}`} title={`${look.label}. Press to choose`} onClick={() => { onChoose(hit, !on); }}>{face}</button>
              : <span className="cvs-pick" title={look.label}>{face}</span>}
            <button type="button" data-person={c.id} className="cvs-who" aria-current={open ? "true" : undefined} onClick={() => { onOpen(i); }}>
              <span className="cvs-top">
                <span className={`cvs-name${read ? " read" : ""}`}>{c.fullName}</span>
                {read && <span className="cvs-read-mark" title="CV read"><Tick /><span className="visually-hidden">CV read</span></span>}
                {drafts.has(c.id) && <span className="cvs-draft">note not saved</span>}
                <span className="cvs-when">{c.noticePeriod ? (c.noticePeriod.value === 0 ? "Now" : formatNotice(c.noticePeriod)) : ""}</span>
              </span>
              <span className="cvs-under">
                <span className="cvs-job">{[c.currentTitle, c.currentCompany].filter(Boolean).join(", ") || "No job on their profile"}</span>
                <span className="cvs-pay" title={c.expectedSalary ? "What they want" : undefined}>{c.expectedSalary ? shortRange(c.expectedSalary) : ""}</span>
              </span>
              <Found hit={hit} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Why a search found them: how well they match, or the words around what was looked for in their CV. */
function Found({ hit }: { hit: Hit }) {
  if (hit.why ?? hit.fit) return <span className="cvs-found"><MatchMark hit={hit} /></span>;
  if (hit.cvSnippet) {
    return (
      <span className="cvs-found cvs-snippet"><span className="visually-hidden">In their CV: </span>…{snippetParts(hit.cvSnippet).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}</span>
    );
  }
  return hit.matchedIn.length > 0 ? <span className="cvs-found">{hit.matchedIn.includes("cv") ? "in their CV" : "in their profile"}</span> : null;
}

const Tick = () => <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3.5 8.5 3 3 6-7" /></svg>;

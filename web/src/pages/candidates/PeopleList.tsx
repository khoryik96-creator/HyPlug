// The people found, beside the CV of the one open: each with their status in
// colour, their job, when they can start and what they want.
import { initials } from "../../components/candidateColumns";
import { shortRange, statusLook } from "../../components/candidateLook";
import { type Row, Rows } from "../../components/list/beside/Rows";
import { snippetParts } from "../../components/search/candidateSearch";
import { MatchMark } from "../../components/search/MatchLine";
import { formatNotice } from "../../labels";
import type { Hit } from "./useCandidateSearch";

export function PeopleList({ hits, seen, onChoose, ...rest }: {
  hits: readonly Hit[];
  /** Those whose CV was read since the page opened. */
  seen: ReadonlySet<string>;
  /** Choosing someone; left out for who may do nothing with those chosen. */
  onChoose?: (hit: Hit, on: boolean) => void;
} & Pick<Parameters<typeof Rows>[0], "openId" | "drafts" | "chosen" | "onOpen" | "onArrow" | "busy">) {
  return (
    <Rows {...rest} label="Candidates" rows={hits.map(rowOf)} read={{ ids: seen, says: "CV read" }}
      onChoose={onChoose && ((at, on) => { const hit = hits[at]; if (hit) onChoose(hit, on); })} />
  );
}

function rowOf(hit: Hit): Row {
  const c = hit.candidate, look = statusLook(c.availability);
  return {
    id: c.id, name: c.fullName,
    disc: { letters: initials(c.fullName), fill: look.bg, edge: look.edge, is: look.label },
    top: c.noticePeriod ? (c.noticePeriod.value === 0 ? "Now" : formatNotice(c.noticePeriod)) : "",
    under: [c.currentTitle, c.currentCompany].filter(Boolean).join(", ") || "No job on their profile",
    end: c.expectedSalary && <span title="What they want">{shortRange(c.expectedSalary)}</span>,
    more: <Found hit={hit} />,
  };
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

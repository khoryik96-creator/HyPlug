// Why a candidate is where they are in a search's list: how well they match by
// meaning, or how they stand to the role the search is for (1.254.3), and why
// they are lower. In the Candidates page's Match column and the resume reader.
import type { Schemas } from "../../api/client";
import { WhyLine, WhyStrength } from "./MeaningSearch";
import { capital, heldLine } from "./roleFit";

type Hit = Schemas["CandidateSearchHit"];
type Fit = Schemas["CandidateRoleFit"];

const HELD = { now: "Role now", similar: "Similar role now", past: "Past role", mentioned: "Words only" } as const;

/** Why they are here, in a line: by meaning, or for the role; nothing when the search is for neither. */
export function MatchLine({ hit, showLevel, inCell = false }: { hit: Hit; showLevel: boolean; inCell?: boolean }) {
  if (hit.why) return <><WhyLine why={hit.why} showLevel={showLevel} inCell={inCell} /><Lower fit={hit.fit} /></>;
  if (!hit.fit) return null;
  const { fit } = hit;
  const mentioned = fit.held === "mentioned";
  const said = mentioned ? wordsIn(hit.matchedIn) : capital(heldLine(fit));
  return (
    <span className={`why-line${inCell ? " in-cell" : ""}`}>
      {said && <Held fit={fit} />}
      {said && <span className={mentioned ? "muted" : "why-title"}>{said}</span>}
      <Lower fit={fit} />
    </span>
  );
}

/** The same as one word or two, where there is little room: "Strong match", "Role now", "Far more senior". */
export function MatchMark({ hit: { why, fit } }: { hit: Hit }) {
  if (why) return <WhyStrength why={why} />;
  return fit?.apart ? <span className="why-lower">{fit.mismatch}</span> : fit ? <Held fit={fit} /> : null;
}

function Held({ fit }: { fit: Fit }) {
  if (!fit.held) return null;
  return <span className={`why-strength ${fit.held === "now" ? "strong" : fit.held === "mentioned" ? "possible" : "good"}`}>{HELD[fit.held]}</span>;
}

/** Where the search's words are, for someone no title of whose is the role; "" when the search had no words. */
function wordsIn(where: Hit["matchedIn"]): string {
  if (where.length === 0) return "";
  return `In their ${where.map((w) => (w === "cv" ? "CV" : "profile")).join(" and ")}, not as a title of theirs`;
}

/** Why they are lower in the list than their match alone would put them. */
function Lower({ fit }: { fit?: Fit | null }) {
  return fit?.mismatch ? <span className="why-lower">{fit.mismatch}{fit.apart ? ": listed last" : ": listed lower"}</span> : null;
}

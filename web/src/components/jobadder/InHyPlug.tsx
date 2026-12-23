// Whether someone kept in the JobAdder archive is in HyPlug already
// (1.205.0), by the one duplicate check: the same email, LinkedIn profile or
// phone and a name that agrees (with another name: a possible match), with a
// link to that candidate. And how many more times JobAdder kept them.
import type { Schemas } from "../../api/client";
import { matchText } from "./jobadder";

export function InHyPlugBadge({ match }: { match: Schemas["JobadderMatch"] | null }) {
  if (!match) return null;
  return (
    <span className={`badge ${match.possible ? "archive-possible" : "archive-here"}`}>
      {matchText(match)}: <a href={`#/candidates/${match.candidateId}`}>{match.candidateName}</a>
    </span>
  );
}

export function AlsoBadge({ n }: { n: number }) {
  if (n === 0) return null;
  return <span className="badge archive-also" title="JobAdder kept the same person more than once">Also in JobAdder ×{n}</span>;
}

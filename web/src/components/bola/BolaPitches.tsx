// Whom a candidate can be pitched to (1.283.0): the companies HyPlug found
// hiring someone like them, under Bola's answer. Each opens its lead with the
// email already drafted; the recruiter reads, changes and sends it there.
import type { Permission, Schemas } from "../../api/client";
import { giveAgain } from "./bolaFound";
import "./bola-pitches.css";

type Action = Schemas["AssistantAction"];

/** The lead of a company, with the email pitching the candidate open. */
export const pitchHref = (a: Action) => `#/leads?lead=${encodeURIComponent(a.leadId ?? "")}&pitch=${encodeURIComponent(a.candidateId)}`;

export function BolaPitches({ pitches, name, permissions }: { pitches: Action[]; name: string; permissions: Permission[] }) {
  const first = pitches[0];
  if (!first) return null;
  const mayWrite = permissions.includes("leads:manage");
  return (
    <li className="bola-action bola-pitches">
      <p className="bola-action-what">Pitch <a href={`#/candidates/${first.candidateId}`}>{name}</a> to</p>
      <ul>
        {pitches.map((a) => (
          <li key={a.leadId}>
            <span className="bola-pitch-who"><strong>{a.company}</strong><span className="muted">{[a.job, a.text].filter(Boolean).join(" · ")}</span></span>
            {mayWrite && <a className="doc-btn" href={pitchHref(a)} onClick={() => { giveAgain(pitchHref(a)); }} aria-label={`Write to ${a.company ?? "them"} about ${name}`}
              title="Opens an email already written: read it, change it, send it yourself">Write email</a>}
          </li>
        ))}
      </ul>
      {!mayWrite && <p className="muted small">Your role cannot write to companies from Leads.</p>}
    </li>
  );
}

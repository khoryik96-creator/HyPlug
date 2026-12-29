// The small parts of Bola's chat: its answers' frame, what "open …" did, the
// speaker icon.
import type { ReactNode } from "react";

import type { OwlFound } from "../owl/owlAsks";
import { BolaOrb } from "./BolaBall";
import type { BolaSearchSpec } from "./bolaFound";
import type { OpenHit } from "./bolaOpen";
import type { RecordOpen } from "./BolaQuick";
import type { Place } from "./bolaTimeline";
import type { Tour } from "./guide/guideTypes";
import { useKeptInView } from "./keptInView";

/** A /find, or "open …" (said: the words; went: the record opened; choices: several to pick from). */
export type Found = { id: string; place: Place; q: string; groups: OwlFound[]; searched: string[]; error?: string; said?: string; went?: OpenHit; stayed?: boolean; choices?: OpenHit[];
  /** 1.250.0: without the AI, "search data engineer snowflake" as a plain search of those words. */
  search?: BolaSearchSpec;
  /** 1.266.0: what Bola showed (a tutorial, or the way to a page), in words. */
  shown?: Tour;
  /** 1.268.0: asked to dance; asked to be caught up on a record, with no AI. */
  danced?: true; caughtUp?: RecordOpen;
  /** 1.299.0: why the question (said) could not be asked (the month's allowance used up, no connection), said where it was typed; with caughtUp, answered from the record all the same. */
  notAsked?: unknown };

/** A speaker, with sound waves when answers are read aloud, crossed out when not. */
export function speaker(on: boolean) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
      {on ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="m22 9-6 6M16 9l6 6" />}
    </svg>
  );
}

const KIND_NAME: Record<string, string> = { Candidates: "Candidate", "From JobAdder": "JobAdder", Jobs: "Job", Companies: "Company", Contacts: "Contact" };

/** What "open …" did: the record opened, several to choose from, or nothing found. */
export function Opened({ f }: { f: Found }) {
  const where = (h: OpenHit) => <><a href={h.url}>{h.name}</a><span className="muted"> · {KIND_NAME[h.label] ?? h.label}{h.detail && ` · ${h.detail}`}</span></>;
  if (f.error) return <p className="warning">{f.error}</p>;
  if (f.went) return f.stayed ? <p>Stayed on this page: {where(f.went)}</p> : <p>Opened {where(f.went)}</p>;
  if (!f.choices?.length) return <p>Nothing found for “{f.q}” in {f.searched.join(", ") || "HyPlug"}.</p>;
  return (
    <div className="bola-found"><strong>{f.choices.every((h) => h.alike) ? `Nothing named “${f.q}”. Did you mean:` : f.choices.length === 1 ? "Did you mean:" : "Which one?"}</strong>
      <ul>{f.choices.map((h) => <li key={h.url}>{where(h)}</li>)}</ul>
    </div>
  );
}

/** Said once Bola has danced. */
export function Danced({ onAgain }: { onAgain: () => void }) {
  return <p className="row">Ta-da! That is my disco ball. <button type="button" className="small-button" onClick={onAgain}>Dance again</button></p>;
}

/** One of Bola's answers, with its little orb beside it; keep: its end stays in view as it grows. */
export function BolaSays({ children, keep = false }: { children: ReactNode; keep?: boolean }) {
  const message = useKeptInView(keep);
  return <div className="bola-says"><BolaOrb size="s" /><div ref={message} className="bola-msg bola">{children}</div></div>;
}

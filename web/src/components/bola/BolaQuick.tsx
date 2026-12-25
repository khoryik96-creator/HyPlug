// What the AI assistant tab did (1.268.0: gone, Bola does it): with a
// candidate or a job open, "Catch me up" and the gaps in one press, above
// Bola's box. With the AI off, or this month's allowance used, Catch me up is
// filled from the record itself (CatchUp.tsx).
import { useSyncExternalStore } from "react";

import { ApiError, type Permission } from "../../api/client";
import { PlainCatchUp } from "../CatchUp";
import { onCandidatePage, onScreenPage } from "./bolaScreen";

export interface RecordOpen { type: "candidate" | "job"; id: string }

/** The candidate or job whose page is open, if any. */
export function recordOpen(): RecordOpen | null {
  const candidate = onCandidatePage(), screen = onScreenPage();
  if (candidate) return { type: "candidate", id: candidate };
  return screen?.type === "job" ? { type: "job", id: screen.id } : null;
}

const CATCH_UP = /\bcatch(?:ing)?[\s-]+(?:(?:me|us)\s+)?up\b|\bup to speed\b|\bwhere (?:do|does) (?:things|we|he|she|they|it) stand\b|\bwhat'?s the latest\b/i;
/** With no AI to ask: the record open, when the words ask to be caught up on it. */
export const catchUpHere = (words: string): RecordOpen | null => (CATCH_UP.test(words) ? recordOpen() : null);

/** Whether the AI could not take it: switched off, or this month's allowance used. */
export const noAI = (e: unknown) => e instanceof ApiError && (e.code === "ASSISTANT_LIMIT_REACHED" || e.code === "ASSISTANT_OFF");

const ASKS: Record<RecordOpen["type"], { catchUp: string; gaps: { label: string; ask: string } }> = {
  candidate: { catchUp: "Catch me up on this candidate", gaps: { label: "Gaps and red flags", ask: "What are the gaps and red flags in this candidate's CV, and what should I ask them?" } },
  job: { catchUp: "Catch me up on this job", gaps: { label: "Gaps to ask the client", ask: "What is missing or unclear in this job, and what should I ask the client?" } },
};

const listen = (l: () => void) => { window.addEventListener("hashchange", l); return () => { window.removeEventListener("hashchange", l); }; };

/** The buttons above Bola's box, while a candidate's or a job's page is open. */
export function BolaQuick({ enabled, busy, onAsk }: { enabled: boolean; busy: boolean; onAsk: (question: string) => void }) {
  const type = useSyncExternalStore(listen, () => recordOpen()?.type);
  if (!type) return null;
  const { catchUp, gaps } = ASKS[type];
  return (
    <p className="bola-quick" role="group" aria-label={`About this ${type}`}>
      <button type="button" disabled={busy} onClick={() => { onAsk(catchUp); }}>Catch me up</button>
      {enabled && <button type="button" disabled={busy} onClick={() => { onAsk(gaps.ask); }}>{gaps.label}</button>}
    </p>
  );
}

/** Caught up without the AI, in the chat. */
export function CaughtUp({ about, permissions }: { about: RecordOpen; permissions: Permission[] }) {
  return <PlainCatchUp subjectType={about.type} subjectId={about.id} sees={{ notes: permissions.includes("notes:read"), pipeline: permissions.includes("pipeline:read") }} />;
}

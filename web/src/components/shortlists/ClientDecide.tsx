// On the client's shortlist page: their answer about one candidate (approve,
// reject, or a question first) and, for 30 minutes after it, "Change my
// answer" (1.184.0). After a question they can still approve or reject.
import { useEffect, useRef, useState } from "react";

import { type Schemas } from "../../api/client";

type Item = Schemas["PublicShortlistCandidate"];
export type Decision = Schemas["ClientShortlistDecision"];

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const SAID: Record<Decision, string> = { approved: "✓ Approved", rejected: "✕ Rejected", question: "? Question sent" };

/** Whether an answer can still be changed (until is in the future); shown again when the time is up. */
export function useStillChangeable(until: string | null): boolean {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const left = new Date(until).getTime() - Date.now();
    const timer = setTimeout(() => { setNow(Date.now()); }, Math.max(0, left + 250));
    return () => { clearTimeout(timer); };
  }, [until]);
  return !!until && new Date(until).getTime() > now;
}

export function ClientDecide({ c, who, busy, onAnswer, onTakeBack }: {
  c: Item; who: string; busy: boolean;
  onAnswer: (id: string, decision: Decision, comment: string) => void;
  onTakeBack: (id: string) => void;
}) {
  const changeable = useStillChangeable(c.changeableUntil);
  const decided = c.decision === "approved" || c.decision === "rejected";
  return (
    <>
      {c.decision && (
        <div className={`shortlist-answer ${c.decision}`} role="status">
          <strong>{SAID[c.decision]}</strong>
          {c.answeredAt && <span className="muted small"> · {day(c.answeredAt)}</span>}
          {c.comment && <span className="shortlist-comment">“{c.comment}”</span>}
          {c.decision === "question" && <span className="shortlist-asked small">{who} will get back to you. Then approve or reject below.</span>}
          {changeable && c.changeableUntil && (
            <span className="shortlist-change">
              <button type="button" className="link" disabled={busy} onClick={() => { onTakeBack(c.id); }}>Change my answer</button>
              <span className="muted small">until {clock(c.changeableUntil)}</span>
            </span>
          )}
        </div>
      )}
      {/* A new answer starts with an empty box. */}
      {!decided && <DecideForm key={c.answeredAt ?? "new"} id={c.id} asked={c.decision === "question"} busy={busy} onAnswer={onAnswer} />}
    </>
  );
}

function DecideForm({ id, asked, busy, onAnswer }: {
  id: string; asked: boolean; busy: boolean; onAnswer: (id: string, decision: Decision, comment: string) => void;
}) {
  const [comment, setComment] = useState("");
  const [needsWords, setNeedsWords] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const ask = () => {
    if (!comment.trim()) { setNeedsWords(true); box.current?.focus(); return; }
    onAnswer(id, "question", comment);
  };
  return (
    <div className="shortlist-decide">
      <label className="field">Comment (optional), or your question
        <textarea ref={box} rows={2} maxLength={2000} value={comment} aria-invalid={needsWords || undefined}
          placeholder="e.g. Strong on reporting; can they start in March?"
          onChange={(e) => { setComment(e.target.value); setNeedsWords(false); }} />
      </label>
      {needsWords && <p className="warning small" role="alert">Type your question in the box first.</p>}
      <div className="row">
        <button type="button" className="primary approve" disabled={busy} onClick={() => { onAnswer(id, "approved", comment); }}>Approve for interview</button>
        <button type="button" className="reject" disabled={busy} onClick={() => { onAnswer(id, "rejected", comment); }}>Reject</button>
        <button type="button" className="question" disabled={busy} title="Not sure yet? Ask the recruiter about this candidate first"
          onClick={ask}>{asked ? "Ask another question" : "Ask a question first"}</button>
      </div>
    </div>
  );
}

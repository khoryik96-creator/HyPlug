import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { assistantAnswersKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import "./bolaThumbs.css";

type Answer = Schemas["AssistantAnswer"];
type Rating = Schemas["AssistantRating"];
type Feedback = Schemas["AssistantFeedback"];

const chatKey = assistantAnswersKey("chat", "me");
export const MAX_CORRECTION = 300;

/** Where a correction goes, said where it is typed. */
export const LEARN_NOTE = "Bola uses this for your own questions at once, and for everyone at your agency (never another) once your agency owner approves it in Settings › Bola. Names, contact details and numbers are taken out first; the answer itself is not kept.";

/**
 * Bola learns (1.244.0): a thumbs up or down under each of Bola's answers,
 * and after a thumbs down a short correction ("No, the notice period is in
 * the CV", "Say it shorter"). Pressing the thumb pressed takes it back. Kept
 * cleaned by HyPlug, which shows what it kept: used for the giver's own
 * questions at once, for colleagues' once the agency owner approves it.
 * Not under what HyPlug answered itself (a client's terms, 1.299.0): the AI
 * has nothing to learn from that.
 */
export function BolaFeedback({ answer }: { answer: Answer }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const fb = answer.feedback;
  const keep = (feedback: Feedback | undefined) => {
    client.setQueryData<Answer[]>(chatKey, (old) => old?.map((x) => {
      if (x.id !== answer.id) return x;
      const rest = { ...x };
      delete rest.feedback;
      return feedback ? { ...rest, feedback } : rest;
    }));
  };
  const rate = useMutation({
    mutationFn: async ({ rating, correction }: { rating: Rating; correction?: string }) => unwrap(await api.PUT("/v1/assistant/answers/{answerId}/feedback", {
      params: { path: { answerId: answer.id } }, body: { rating, ...(correction ? { correction } : {}) },
    })),
    onSuccess: (saved, { correction }) => { keep(saved); if (correction !== undefined) setOpen(false); },
  });
  const unrate = useMutation({
    mutationFn: async () => { unwrap(await api.DELETE("/v1/assistant/answers/{answerId}/feedback", { params: { path: { answerId: answer.id } } })); },
    onSuccess: () => { keep(undefined); setOpen(false); setText(""); },
  });
  const busy = rate.isPending || unrate.isPending;
  const press = (rating: Rating) => {
    if (fb?.rating === rating) { unrate.mutate(); return; }
    rate.mutate({ rating, ...(fb?.correction ? { correction: fb.correction } : {}) });
    if (rating === "down" && !fb?.correction) setOpen(true);
  };
  const save = () => { rate.mutate({ rating: fb?.rating ?? "down", correction: text.trim() }); };
  return (
    <div className="bola-feedback">
      <div className="bola-feedback-row">
        <button type="button" className="bola-thumb" aria-pressed={fb?.rating === "up"} aria-label="Good answer" data-tip={fb?.rating === "up" ? "Marked good (click to take back)" : "Good answer"}
          disabled={busy} onClick={() => { press("up"); }}>{thumb(false)}</button>
        <button type="button" className="bola-thumb" aria-pressed={fb?.rating === "down"} aria-label="Not helpful" data-tip={fb?.rating === "down" ? "Marked not helpful (click to take back)" : "Not helpful"}
          disabled={busy} onClick={() => { press("down"); }}>{thumb(true)}</button>
        {fb && !open && (
          <button type="button" className="link bola-feedback-fix" onClick={() => { setText(fb.correction ?? ""); setOpen(true); }}>
            {fb.correction ? "Edit correction" : "Correct Bola"}
          </button>
        )}
        {fb && !open && <span className="bola-feedback-said" role="status">{fb.rating === "up" ? "Thanks: Bola keeps answers like this." : "Thanks: Bola will do better."}</span>}
      </div>
      {fb?.correction && !open && <p className="bola-feedback-kept">Bola will remember: “{fb.correction}”</p>}
      {open && (
        <form className="bola-feedback-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label htmlFor={`fix-${answer.id}`}>What should Bola have said? <span className="muted">(optional)</span></label>
          <textarea id={`fix-${answer.id}`} rows={2} maxLength={MAX_CORRECTION} value={text} placeholder="No, the notice period is in the CV, under Availability. Or: say it shorter."
            onChange={(e) => { setText(e.target.value); }} />
          <p className="bola-feedback-note">{LEARN_NOTE}</p>
          <div className="bola-feedback-acts">
            <button type="submit" className="secondary small" disabled={busy || !text.trim()}>{rate.isPending ? "Saving…" : "Save correction"}</button>
            <button type="button" className="link small" onClick={() => { setOpen(false); }}>Not now</button>
            <span className="muted small">{text.length}/{MAX_CORRECTION}</span>
          </div>
        </form>
      )}
      <ErrorMessage error={rate.error ?? unrate.error} fields />
    </div>
  );
}

/** A thumb, up or (turned over) down. */
function thumb(down: boolean) {
  return (
    <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={down ? { transform: "scale(1, -1)" } : undefined}>
      <path d="M7 10v11M15 5.9 14 10h5.8a2 2 0 0 1 2 2.3l-1.4 7A2 2 0 0 1 18.4 21H7V10l4-8a3 3 0 0 1 4 3.9z" />
    </svg>
  );
}

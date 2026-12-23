// Add company: its LinkedIn page read by the LinkedIn companion (CompanyForm)
// by itself as soon as the page is in the form (1.212.1: no Fill in from
// LinkedIn button), with what it filled in, or the way on by hand.
import type { CompanionState } from "../companion";
import type { LinkedinAsk } from "./linkedin/linkedinAsk";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { companionCan } from "./linkedinCompany";

export function CompanyLinkedinFill({ companion, asked, busy, error, filled, industryChosen, update = false, onRead }: {
  companion: CompanionState;
  /** The read running (Stop, slow, gone on by hand). */
  asked: LinkedinAsk;
  busy: boolean;
  error: Error | null;
  /** What the last read filled in, LinkedIn's industry, and whether something typed while it was read was left as typed. */
  filled: { filled: string[]; industry: string; kept?: boolean } | null;
  industryChosen: boolean;
  /** A company in HyPlug: Update from LinkedIn, on a click (a new one is read by itself). */
  update?: boolean;
  /** Try again, after a read that failed. */
  onRead: () => void;
}) {
  const able = companion.ready === true && companionCan(companion.version);
  const why = asked.hand ? null : asked.slow ? "slow" : error ? "failed" : null;
  return (
    <div className="full row company-linkedin-fill">
      {able && update && <button type="button" className="pill-btn" disabled={busy} onClick={onRead}>{busy ? "Reading LinkedIn…" : "Update from LinkedIn"}</button>}
      {able && busy && !why && (
        <>
          {!update && <span className="muted small" aria-live="polite">Reading LinkedIn…</span>}
          <button type="button" className="link small" onClick={asked.stop}>Stop</button>
        </>
      )}
      {/* What a new company lacks the companion for is said once, above (CompanyLinkedinFind). */}
      {update && companion.ready === true && !able && (
        <span className="muted small">Update the HyPlug LinkedIn companion (version 1.1 or later) to fill this in from LinkedIn: <a href="#/companion">download it again</a>.</span>
      )}
      {update && companion.ready === false && (
        <span className="muted small">With the HyPlug LinkedIn companion in this browser, the size, website and about update from LinkedIn. <a href="#/companion">Set it up</a></span>
      )}
      <LinkedinByHand what="company" why={why} error={error} onHand={asked.byHand} onStop={asked.stop} onRetry={onRead} />
      {able && !busy && asked.hand && !update && <button type="button" className="link small" onClick={onRead}>Fill it in from LinkedIn after all</button>}
      {filled && (
        <span className="muted small" role="status">
          {filled.filled.length ? `${update ? "Updated from LinkedIn" : "From LinkedIn"}: ${filled.filled.join(", ")}.${update ? " Save to keep it." : ""}`
            : filled.kept ? "Nothing is replaced." : update ? "Already as LinkedIn has it." : "LinkedIn had nothing to add."}
          {filled.kept && " What you typed meanwhile stays."}
          {filled.industry && !industryChosen && ` LinkedIn says “${filled.industry}”: once saved, the AI picks the closest of your industries (change it if it is wrong).`}
        </span>
      )}
    </div>
  );
}

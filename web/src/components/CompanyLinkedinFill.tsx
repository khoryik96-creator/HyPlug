// Add company: its LinkedIn page read by the LinkedIn companion (CompanyForm)
// by itself as soon as the page is in the form (1.212.1: no Fill in from
// LinkedIn button), with what it filled in, or what the companion needs first.
import type { CompanionState } from "../companion";
import { companionCan } from "./linkedinCompany";

export function CompanyLinkedinFill({ companion, reading, busy, error, filled, industryChosen, update = false, onRead, onStop }: {
  companion: CompanionState;
  /** The read running, which Stop cancels. */
  reading: string | null;
  busy: boolean;
  error: Error | null;
  /** What the last read filled in, and LinkedIn's industry. */
  filled: { filled: string[]; industry: string } | null;
  industryChosen: boolean;
  /** A company in HyPlug: Update from LinkedIn, on a click (a new one is read by itself). */
  update?: boolean;
  /** Try again, after a read that failed. */
  onRead: () => void;
  onStop: () => void;
}) {
  return (
    <div className="full row company-linkedin-fill">
      {companion.ready && !companionCan(companion.version) ? (
        <span className="muted small">Update the HyPlug LinkedIn companion (version 1.1 or later) to fill this in from LinkedIn: <a href="#/companion">download it again</a>.</span>
      ) : companion.ready ? (
        <>
          {update && <button type="button" className="pill-btn" disabled={busy} onClick={onRead}>{busy ? "Reading LinkedIn…" : "Update from LinkedIn"}</button>}
          {busy && !update && <span className="muted small" aria-live="polite">Reading LinkedIn…</span>}
          {reading && <button type="button" className="link small" onClick={onStop}>Stop</button>}
        </>
      ) : companion.ready === false && (
        <span className="muted small">With the HyPlug LinkedIn companion in this browser, the {update ? "size, website and about update" : "name, size and industry fill in"} from LinkedIn. <a href="#/companion">Set it up</a></span>
      )}
      {error && <span className="warning small" role="alert">{error.message} <button type="button" className="link small" disabled={busy} onClick={onRead}>Try again</button></span>}
      {filled && (
        <span className="muted small" role="status">
          {filled.filled.length ? `${update ? "Updated from LinkedIn" : "From LinkedIn"}: ${filled.filled.join(", ")}.${update ? " Save to keep it." : ""}`
            : update ? "Already as LinkedIn has it." : "LinkedIn had nothing to add."}
          {filled.industry && !industryChosen && ` LinkedIn says “${filled.industry}”: once saved, the AI picks the closest of your industries (change it if it is wrong).`}
        </span>
      )}
    </div>
  );
}

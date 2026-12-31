// One possible candidate for a job: the AI scope check's score and reasons
// when it has read them (else why they were found), the client's past
// rejection, and icons to mark them not for this job or add them to it.
import { useState } from "react";

import type { Schemas } from "../../api/client";
import { CheckIcon, CloseIcon, IconButton, NotForThisIcon, PlusIcon, UndoIcon } from "../ActionIcons";
import { WhyLine } from "../search/MeaningSearch";
import { callAgainWords } from "./callAgain";
import { Highlighted, matchedWords, tidySnippet } from "./snippets";

type Suggestion = Schemas["MatchSuggestion"];

const monthYear = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
const dayMonth = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

const VERDICT: Record<Schemas["TalentVerdict"], string> = { strong: "fits", possible: "partly fits", weak: "weak fit" };

/** The AI's score in a circle, coloured by its verdict; a dashed one when not read yet, with the score it would likely give. */
function Score({ scope, expected }: { scope?: Schemas["ScopeResult"] | null; expected?: number | null }) {
  if (!scope && expected == null) return <span className="pc-score pc-unchecked" role="img" aria-label="Not checked by the AI yet" />;
  if (!scope) {
    return (
      <span className="pc-score pc-unchecked pc-likely" role="img" title="Likely AI score, learned from its scores so far"
        aria-label={`Likely AI score about ${String(expected)}: not checked by the AI yet`}>
        ~{expected}
      </span>
    );
  }
  return (
    <span className={`pc-score pc-${scope.verdict}`} role="img" aria-label={`AI score ${String(scope.fit)}: ${VERDICT[scope.verdict]}`}>
      {scope.fit}
    </span>
  );
}

/** Why the AI would likely give that score: what speaks for them, and what against. */
function LikelyWhy({ s }: { s: Suggestion }) {
  const points = s.expectedReasons ?? [];
  const gaps = s.expectedGaps ?? [];
  if (s.expected == null || points.length + gaps.length === 0) return null;
  return (
    <ul className="pc-points pc-why-likely" aria-label={`Why about ${String(s.expected)}`}>
      {points.map((r) => <li key={r}>{r}</li>)}
      {gaps.map((g) => <li key={g} className="pc-gap"><span className="visually-hidden">Against: </span>{g}</li>)}
    </ul>
  );
}

/** Asks why (optional) before marking someone not for this job. */
function NotForThisForm({ name, busy, onSave, onCancel }: {
  name: string; busy: boolean; onSave: (reason: string) => void; onCancel: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <form className="pc-why" onSubmit={(e) => { e.preventDefault(); onSave(reason.trim()); }}>
      <input aria-label={`Why ${name} is not for this job (optional)`} placeholder="Why not? (optional)" maxLength={300}
        value={reason} autoFocus onChange={(e) => { setReason(e.target.value); }}
        onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }} />
      <button type="submit" className="icon-action icon-primary" aria-label={`Mark ${name} not for this job`} data-tip="Mark not for this job" disabled={busy}>
        <CheckIcon />
      </button>
      <IconButton label="Cancel" icon={<CloseIcon />} onClick={onCancel} />
    </form>
  );
}

export function PossibleRow({ s, showLevel, inAgain = false, canAdd, canMark, busy, onAdd, onNotForThis }: {
  s: Suggestion; showLevel: boolean; inAgain?: boolean; canAdd: boolean; canMark: boolean; busy: boolean;
  onAdd: () => void; onNotForThis: (reason: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const words = s.scope ? [] : matchedWords(s.snippet);
  const meta = [s.currentTitle, s.cvUpdatedAt && `Updated ${monthYear(s.cvUpdatedAt)}`].filter(Boolean).join(" · ");
  const t = s.turnedDown;
  return (
    <li className="pc-row">
      <Score scope={s.scope} expected={s.expected} />
      <div className="pc-body">
        <div className="pc-head">
          <a href={`#/candidates/${s.candidateId}`} className="pc-name">{s.candidateName}</a>
          {meta && <span className="pc-meta">{meta}</span>}
          {s.scope?.outdated && <span className="pc-old" title="The next AI check reads the fits again first, with the job brief as it is now">Read before the job brief changed</span>}
        </div>
        {s.again && <p className="pc-again">{!inAgain && <><span className="pc-again-tag why-strength strong">Worth a call again</span> </>}{callAgainWords(s.again)}</p>}
        {s.scope ? (
          <ul className="pc-points">
            {s.scope.line && <li className="pc-line">{s.scope.line}</li>}
            {s.scope.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}
            {s.scope.gaps.slice(0, 2).map((g) => <li key={g} className="pc-gap"><span className="visually-hidden">Missing: </span>{g}</li>)}
          </ul>
        ) : (
          <>
            <LikelyWhy s={s} />
            {s.mismatch && <p className="pc-mismatch">{s.mismatch}</p>}
            {s.why && <WhyLine why={s.why} showLevel={showLevel} showWords={false} />}
            {words.length > 0 && (
              <div className="suggestion-words" aria-label="Matched words">
                <span className="muted small">{words.length} matched:</span>
                {words.slice(0, 8).map((w) => <span key={w} className="word-chip">{w}</span>)}
                {words.length > 8 && <span className="muted small">+{words.length - 8} more</span>}
              </div>
            )}
            {s.snippet && !s.why?.passage && <p className="suggestion-snippet"><Highlighted text={tidySnippet(s.snippet)} /></p>}
          </>
        )}
        {t && (
          <span className="pc-turned-down">
            Rejected by this client for {t.jobTitle} · {monthYear(t.at)}{t.note && <> (“{t.note}”)</>}
          </span>
        )}
        {asking && <NotForThisForm name={s.candidateName} busy={busy} onCancel={() => { setAsking(false); }}
          onSave={(reason) => { onNotForThis(reason); }} />}
      </div>
      {!asking && (canMark || canAdd) && (
        <div className="pc-actions">
          {canMark && <IconButton label={`Not for this job: ${s.candidateName}`} tip="Not for this job" icon={<NotForThisIcon />}
            className="icon-outline" disabled={busy} onClick={() => { setAsking(true); }} />}
          {canAdd && <IconButton label={`Add ${s.candidateName} to the job`} tip="Add to job" icon={<PlusIcon />}
            className="icon-primary" disabled={busy} onClick={onAdd} />}
        </div>
      )}
    </li>
  );
}

/** Someone marked not for this job: who marked them, when and why, and undo. */
export function DismissedRow({ d, canUndo, busy, onUndo }: {
  d: Schemas["DismissedCandidate"]; canUndo: boolean; busy: boolean; onUndo: () => void;
}) {
  return (
    <li className="pc-row">
      <span className="pc-score pc-dismissed" aria-hidden="true"><NotForThisIcon /></span>
      <div className="pc-body">
        <div className="pc-head">
          <a href={`#/candidates/${d.candidateId}`} className="pc-name">{d.candidateName}</a>
          {d.currentTitle && <span className="pc-meta">{d.currentTitle}</span>}
        </div>
        <span className="pc-meta">
          Marked by {d.byName} · {dayMonth(d.at)}{d.reason && <> · “{d.reason}”</>}
        </span>
      </div>
      {canUndo && (
        <div className="pc-actions">
          <IconButton label={`Put ${d.candidateName} back`} tip="Put back" icon={<UndoIcon />} className="icon-outline" disabled={busy} onClick={onUndo} />
        </div>
      )}
    </li>
  );
}

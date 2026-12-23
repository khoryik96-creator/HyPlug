// On the Archive CV check page (1.254.15): the free rules read the archive's
// résumés, and an owner or admin may have the paid AI read some of them too.
// Off until ticked; the number offered never takes more than a quarter of
// what is left of the month's AI, and the server keeps the budget.
import { useId } from "react";

import { budgetText, chosenCvs, costText, type CvAi, measuredText } from "./cvAi";

/** What is chosen: null, the free rules alone; else the number typed (not checked yet). */
export type CvAiTyped = string | null;

export function CvAiChoice({ ai, typed, onType, disabled }: { ai: CvAi; typed: CvAiTyped; onType: (typed: CvAiTyped) => void; disabled: boolean }) {
  const hint = useId();
  const cvs = typed === null ? null : chosenCvs(typed, ai);
  const can = ai.on && ai.people > 0 && ai.maxCvs > 0;
  return (
    <div className="cv-ai">
      <p className="small">HyPlug&apos;s free rules read them: no paid AI is used{can ? " unless you choose it here" : ""}.</p>
      {can && (
        <label className="row small">
          <input type="checkbox" checked={typed !== null} disabled={disabled}
            onChange={(e) => { onType(e.target.checked ? String(Math.max(ai.offerCvs, 1)) : null); }} />
          Have the paid AI read some of them too
        </label>
      )}
      {ai.on && ai.people > 0 && ai.maxCvs === 0 && <p className="muted small">Too little of this month&apos;s AI is left for it to read any of them.</p>}
      {can && typed !== null && (
        <div className="cv-ai-budget">
          <label className="small">
            How many résumés{" "}
            <input type="number" min={1} max={ai.maxCvs} value={typed} disabled={disabled} aria-describedby={hint} aria-invalid={cvs === null}
              onChange={(e) => { onType(e.target.value); }} />
          </label>
          <p id={hint} className={cvs === null ? "error small" : "small"}>
            {cvs === null ? `Between 1 and ${ai.maxCvs.toLocaleString("en-GB")}: that is what is left of this month's AI.` : costText(cvs, ai)}
          </p>
          <p className="muted small">The people most recently active in JobAdder come first. {measuredText(ai)}</p>
        </div>
      )}
      {ai.budget && <p className="muted small">{budgetText(ai.budget)}</p>}
    </div>
  );
}

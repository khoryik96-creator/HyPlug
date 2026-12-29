// A client's benefits and what it checks before an offer, to read at a glance
// (1.297.0): a row for each benefit, its facts on lines of their own, and the
// checks side by side under them. Bola's answers show the ones asked about
// (1.299.0).
import { useState } from "react";

import { type Benefit, filled, type Row, type Step } from "./benefitRows";
import "./client-facts.css";
import { FactLines, Words } from "./FactLines";
import { GradeValues } from "./GradeValues";

/** Whether a client takes a step: a tick; what it does not ask for or is not known says so in words. */
const APPLIES = { yes: { mark: "✓", word: "Yes" }, no: { mark: "✕", word: "No" }, unknown: { mark: "?", word: "Not known" } } as const;

function PreOffer({ step }: { step: Step }) {
  const is = step.applies === true ? "yes" : step.applies === false ? "no" : "unknown";
  return (
    <li className={is}>
      <span className="applies" aria-hidden="true">{APPLIES[is].mark}</span>
      <span>
        <strong>{step.label}</strong><small className={is === "yes" ? "visually-hidden" : undefined}> {APPLIES[is].word}</small>
        {step.remarks && <span className="step-remarks pre"><Words text={step.remarks} /></span>}
      </span>
    </li>
  );
}

export function BenefitsView({ grades, benefits, steps, empty }: { grades: string[]; benefits: Row<Benefit>[]; steps: Row<Step>[]; empty: boolean }) {
  // A grade chosen at the top shows only its values.
  const [grade, setGrade] = useState<string | null>(null);
  if (empty) return <p className="muted">Record this client's leave, medical, bonuses and more, and what it checks before an offer.</p>;
  const recorded = benefits.filter((r) => filled(r.item));
  const missing = benefits.filter((r) => !filled(r.item));
  return (
    <div className="client-room">
      {grades.length > 0 && (
        <div className="grade-chips" role="group" aria-label="Grades">
          <button type="button" aria-pressed={grade === null} onClick={() => { setGrade(null); }}>All grades</button>
          {grades.map((g) => <button key={g} type="button" aria-pressed={grade === g} onClick={() => { setGrade(g); }}>{g}</button>)}
        </div>
      )}
      {recorded.length > 0 && <dl className="client-facts">
        {recorded.map(({ item, retired }) => {
          const differs = (item.byGrade ?? []).length > 0;
          return (
            <div key={item.key}>
              <dt>{item.label}{retired && <small> (not in the template)</small>}{grades.length > 0 && !differs && item.value && <small> All grades</small>}</dt>
              <dd>
                {differs && <GradeValues item={item} grade={grade} />}
                <FactLines value={differs ? null : item.value} remarks={item.remarks} about={item.label} />
              </dd>
            </div>
          );
        })}
      </dl>}
      {missing.length > 0 && <p className="muted small">Not recorded yet: {missing.map((r) => r.item.label).join(" · ")}</p>}
      {steps.length > 0 && <>
        <h4>Pre-offer process</h4>
        <ul className="pre-offer-list">
          {steps.map(({ item }) => <PreOffer key={item.key} step={item} />)}
        </ul>
      </>}
    </div>
  );
}

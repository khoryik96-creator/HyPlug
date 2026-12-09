// Salary and notice beside a formatted CV being edited (1.133.5): the
// candidate's notice period, current salary (its breakdown, written one way),
// expected salary and salary notes as they are now, at the top of the call
// notes; under each screening call, the salary given on it. Salary only for
// roles that see it (the server leaves it out for others).
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidateKey, screeningCallsKey } from "../../api/keys";
import { callsShowSalary, candidateShowsSalary } from "../../api/salaryShown";
import { formatNotice } from "../../labels";
import { rangeText, salaryText } from "../candidateLook";
import { InRinggit } from "../InRinggit";
import { useExchangeRates, wantsRates } from "../ringgit";

export function SalaryNow({ candidateId }: { candidateId: string }) {
  const candidate = useQuery({
    queryKey: candidateKey(candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId } } })),
    refetchOnWindowFocus: (q) => !candidateShowsSalary(q.state.data),
  });
  const c = candidate.data;
  const comp = c?.compensation;
  const cur = comp?.currentSalary;
  const exp = comp?.expectedSalary;
  const rates = useExchangeRates(wantsRates(cur?.currency, exp?.currency));
  if (!c) return null;
  const breakdown = cur?.breakdown ?? cur?.description;
  const restricted: unknown = c.restrictedFields; // read defensively: another answer's shape hides nothing it should show
  const mayNotSee = Array.isArray(restricted) && restricted.includes("compensation");
  return (
    <section className="cv-editor-call cv-editor-salary" aria-label="Salary and notice">
      <header><strong>Salary &amp; notice</strong><span className="muted small">now</span></header>
      <dl className="call-qa">
        <div><dt>Notice period</dt><dd>{formatNotice(c.noticePeriod)}</dd></div>
        {cur && <div><dt>Current salary</dt><dd>{salaryText(cur).join(" ")} <InRinggit className="muted small" min={cur.amount} currency={cur.currency} rates={rates} /></dd></div>}
        {breakdown && <div><dt>Salary breakdown</dt><dd className="pre">{breakdown}</dd></div>}
        {exp && <div><dt>Expected salary</dt><dd>{rangeText(exp).join(" ")} <InRinggit className="muted small" min={exp.min} max={exp.max} currency={exp.currency} rates={rates} /></dd></div>}
        {exp?.description && <div><dt>Expected salary notes</dt><dd className="pre">{exp.description}</dd></div>}
        {comp?.salaryNotes && <div><dt>Salary notes</dt><dd className="pre">{comp.salaryNotes}</dd></div>}
        {!comp && !mayNotSee && <div className="plain"><dd className="muted small">No salary recorded yet.</dd></div>}
      </dl>
    </section>
  );
}

/** Each screening call's salary, by its note (only those the role may see). */
export function useCallSalaries(candidateId: string, enabled = true): Map<string, Schemas["ScreeningSalarySnapshot"]> {
  const calls = useQuery({
    queryKey: screeningCallsKey(candidateId),
    // Asked for only when shown: the server counts each answer with a salary as a salary view.
    enabled,
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/screening-calls", { params: { path: { candidateId } } })).items,
    refetchOnWindowFocus: (q) => !callsShowSalary(q.state.data),
  });
  const out = new Map<string, Schemas["ScreeningSalarySnapshot"]>();
  for (const call of Array.isArray(calls.data) ? calls.data : []) if (call.noteId && call.salarySnapshot) out.set(call.noteId, call.salarySnapshot);
  return out;
}

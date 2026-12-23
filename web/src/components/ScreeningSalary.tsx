// The screening call's salary: the recruiter types the breakdown as said on
// the call, and beside it the server works out the figures with the company's
// saved rules as they type, and puts them in (1.144.0: no Calculate or Use
// button). Any figure, currency or period can then be changed on the receipt.
// An update call's (1.257.0) is the same part, each salary on its own (left):
// typing the expected salary puts nothing over the current one, and a line
// under one emptied says the profile keeps what it had.
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { SalaryReceipt } from "./SalaryReceipt";
import { describeCurrent, describeExpected, salaryProblems, type SalaryFormState } from "./salaryFormState";

type Ask = Schemas["SalaryCalculationInput"];
type Calculation = Schemas["SalaryCalculation"];

/** How long after the last key press the salary is worked out. */
export const AUTO_CALCULATE_MS = 600;

/** What is said under a part of the salary left empty. */
export interface SalaryLeft { current?: string; expected?: string; salaryNotes?: string }

export function ScreeningSalary({ form, patch, set, errors, left }: {
  form: SalaryFormState;
  patch: (value: Partial<SalaryFormState>) => void;
  set: <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => void;
  errors: Record<string, string>;
  /** An update call's: only the salary said on it is worked out. */
  left?: SalaryLeft;
}) {
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [unusedWording, setUnusedWording] = useState<string[]>([]);
  const [filled, setFilled] = useState(false);
  const own = left !== undefined;
  const current = form.currentDescription ?? describeCurrent(form);
  const expected = form.expectedDescription ?? describeExpected(form);
  const hint = form.currentCurrency.trim().toUpperCase();
  const expectedHint = form.expectedCurrency.trim().toUpperCase();

  const calculate = useMutation({
    mutationFn: async (body: Ask) => unwrap(await api.POST("/v1/salary-calculations", { body })),
  });
  const asked = calculate.variables;
  // A result (or a failure) counts only for the wording it was worked out from.
  const forNow = !!asked && asked.current === current && asked.expected === expected;
  const result = forNow ? calculate.data : undefined;
  const failed = forNow ? calculate.error : null;
  const fresh = !!result;
  const nothingToUse = fresh && !result.hasCurrent && !result.expectedMin;
  const needsReview = fresh && (result.reviewRequired || (!!current.trim() && !result.hasCurrent) || (!!expected.trim() && !result.expectedMin));
  // Wording changed since the figures were settled: the call opened with them
  // saved, or they were kept, so nothing is put over them until it changes.
  const pending = !!form.calculationPending;
  // Opened with figures still being checked (brought back after a reload): the first reading of
  // that same wording puts in only the figures still to check, never over one changed by hand.
  const resumed = useRef(pending);

  /** The worked-out figures into the form, as "Use these figures" did before 1.144.0, while the wording still reads so. */
  const fill = (r: Calculation, v: Ask) => {
    if (!pending || v.current !== current || v.expected !== expected) return;
    // On an update call always so; an expectation that goes by the current salary goes with a change of it.
    const keepCurrent = (own || resumed.current) && !form.currentNeedsReview;
    const keepExpected = (own ? !(form.currentNeedsReview && dependsOnCurrent(expected)) : resumed.current) && !form.expectedNeedsReview;
    resumed.current = false;
    const currentRead = r.hasCurrent && !keepCurrent;
    const expectedRead = !!r.expectedMin && !keepExpected;
    if (own ? !r.hasCurrent && !r.expectedMin : !currentRead && !expectedRead) return; // nothing read: the figures stay to be typed
    // Wording that could not be read stays as typed beside the figure it had,
    // to be checked; an emptied wording clears its salary.
    const unread = [!r.hasCurrent && current.trim() && !(own && keepCurrent) ? "current" : "",
      !r.expectedMin && expected.trim() && !(own && keepExpected) ? "expected" : ""].filter(Boolean);
    // Points to check: the figures go in, but are settled only when the recruiter keeps them, as before.
    const settled = !r.reviewRequired && !unread.length;
    patch({
      ...(currentRead
        // a daily or hourly rate stays one (1.129.0)
        ? { currentAmount: r.monthly, currentPeriod: r.currentPeriod, currentCurrency: r.currentCurrency ?? form.currentCurrency, currentDescription: current }
        : current.trim() || keepCurrent ? {} : { currentAmount: "", currentDescription: "" }),
      ...(expectedRead
        ? { expectedMin: r.expectedMin ?? "", expectedMax: r.expectedMax ?? "", expectedPeriod: r.expectedPeriod,
            expectedCurrency: r.expectedCurrency ?? form.expectedCurrency, expectedDescription: expected }
        : expected.trim() || keepExpected ? {} : { expectedMin: "", expectedMax: "", expectedDescription: "" }),
      ...(settled ? { calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false }
        : unread.length ? { currentNeedsReview: unread.includes("current"), expectedNeedsReview: unread.includes("expected") } : {}),
    });
    setFilled(!own || currentRead || expectedRead); // one emptied on an update call: nothing was put in
    setUnusedWording(unread);
  };
  // The answer arrives after later renders: it is put in by the newest fill, which knows the wording as it now reads.
  const latestFill = useRef(fill);
  useEffect(() => { latestFill.current = fill; });

  // Worked out a moment after typing stops (and once for wording already there).
  const { mutate, isPending } = calculate;
  useEffect(() => {
    if (!current.trim() && !expected.trim()) return;
    if (asked && asked.current === current && asked.expected === expected) return;
    const t = window.setTimeout(() => {
      mutate(ask(current, expected, hint, expectedHint), { onSuccess: (r, v) => { latestFill.current(r, v); } });
    }, AUTO_CALCULATE_MS);
    return () => { window.clearTimeout(t); };
  }, [current, expected, hint, expectedHint, asked, mutate]);

  const edit = (value: Partial<SalaryFormState>) => {
    resumed.current = false; // new wording: read afresh
    setFilled(false);
    setCheckErrors({});
    const next = { ...form, ...value };
    if (!(next.currentDescription ?? describeCurrent(next)).trim() && !(next.expectedDescription ?? describeExpected(next)).trim()) {
      // All the wording removed: no salary, as an emptied wording clears its own.
      patch({ ...value, currentAmount: "", expectedMin: "", expectedMax: "", calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false });
      return;
    }
    patch({
      ...value,
      ...(value.currentDescription !== undefined ? { currentNeedsReview: true } : {}),
      ...(value.expectedDescription !== undefined ? { expectedNeedsReview: true } : {}),
      calculationPending: true,
    });
  };

  // The figures as they stand, confirmed when the wording could not give them all.
  const keepFigures = () => {
    const problems = salaryProblems({ ...form, calculationPending: false });
    if (current.trim() && !form.currentAmount.trim()) {
      problems["currentSalary.amount"] = "Enter a reviewed current amount, or clear its description.";
    }
    if (expected.trim() && !form.expectedMin.trim()) {
      problems["expectedSalary.min"] = "Enter a reviewed expected amount, or clear its description.";
    }
    setCheckErrors(problems);
    if (Object.keys(problems).length) return;
    patch({ calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false });
  };

  // A currency chosen answers "which kroner?": the same wording is read again with it, and when nothing is
  // left to check the figures are settled. The figures stay as they are; the other salary takes the currency
  // too when its own word was the open one.
  const chooseCurrency = (key: "currentCurrency" | "expectedCurrency", code: string) => {
    if (!pending || !result?.reviewRequired || !CODE.test(code)) return;
    const open = key === "currentCurrency" && !result.expectedCurrency;
    mutate(ask(current, expected, key === "currentCurrency" ? code : hint, key === "expectedCurrency" ? code : expectedHint), {
      onSuccess: (r, v) => { latestAnswer.current(r, v, open); },
    });
  };
  const answer = (r: Calculation, v: Ask, open: boolean) => {
    if (!pending || v.current !== current || v.expected !== expected) return;
    const unread = (!!current.trim() && !r.hasCurrent) || (!!expected.trim() && !r.expectedMin);
    patch({
      ...(open && r.expectedCurrency ? { expectedCurrency: r.expectedCurrency } : {}),
      ...(r.reviewRequired || unread ? {} : { calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false }),
    });
  };
  const latestAnswer = useRef(answer);
  useEffect(() => { latestAnswer.current = answer; });

  // A figure changed by hand: an expectation that depends on the current salary
  // ("10% increment") has to be checked again.
  const manual = <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => {
    setCheckErrors({});
    set(key, value);
    const relative = dependsOnCurrent(expected);
    if (key === "currentAmount") {
      const recheck = !!form.expectedNeedsReview || relative;
      patch({ currentNeedsReview: false, expectedNeedsReview: recheck, calculationPending: recheck });
    }
    if ((key === "currentCurrency" || key === "currentPeriod") && relative) {
      patch({ expectedNeedsReview: true, calculationPending: true });
    } else if (key === "currentCurrency" || key === "expectedCurrency") {
      chooseCurrency(key, String(value).trim().toUpperCase());
    }
    if (key === "expectedMin" || key === "expectedMax") {
      patch({ expectedNeedsReview: false, calculationPending: !!form.currentNeedsReview });
    }
  };

  const waiting = isPending || (pending && !forNow && (!!current.trim() || !!expected.trim()));
  return (
    <section className="full screening-salary" aria-label="Salary calculation">
      <div className="row"><h3>Salary</h3></div>
      <div className="salary-split">
        <div className="salary-said">
          <Field label="Current salary breakdown" error={errors["currentSalary.description"]} hint={left?.current}>
            <KeepCaretTextarea rows={3} maxLength={2000} value={current} onValue={(v) => { edit({ currentDescription: v }); }} />
          </Field>
          <Field label="Expected salary" error={errors["expectedSalary.description"]} hint={left?.expected}>
            <input maxLength={2000} value={expected} onChange={(e) => { edit({ expectedDescription: e.target.value }); }} />
          </Field>
          <Field label="Salary notes" error={errors.salaryNotes} hint={left?.salaryNotes}>
            <textarea rows={notesRows(form.salaryNotes)} maxLength={10000} value={form.salaryNotes ?? ""} onChange={(e) => { set("salaryNotes", e.target.value); }} />
          </Field>
        </div>
        <aside className={waiting ? "salary-receipt working" : "salary-receipt"} aria-label="Salary figures" aria-busy={waiting}>
          <SalaryReceipt form={form} set={manual} parts={fresh ? result : undefined} errors={{ ...errors, ...checkErrors }}>
            {fresh && result.excluded.length > 0 && <p className="muted small">Excluded: {result.excluded.join(" · ")}</p>}
            {fresh && result.warnings.map((w) => <p className={needsReview ? "warning small" : "small"} key={w}>{w}</p>)}
            {pending && needsReview && !nothingToUse && <p className="warning small" role="alert">Check the points above, and change any figure that is wrong.</p>}
            {pending && nothingToUse && <p className="warning small" role="alert">No figure could be read from the wording: type the figures here.</p>}
            {filled && !needsReview && <p className="small muted" role="status">Filled in from the wording. Change any figure here.</p>}
            {filled && pending && unusedWording.length > 0 && (
              <p className="warning small">The {unusedWording.join(" and ")} salary could not be read, so its figure stays as it was.</p>
            )}
            <ErrorMessage error={failed} />
            {pending && !waiting && (
              <p className="small">
                Check the figures, then <button type="button" className="link" onClick={keepFigures}>keep these figures</button>.
              </p>
            )}
          </SalaryReceipt>
        </aside>
      </div>
    </section>
  );
}

const CODE = /^[A-Z]{3}$/;

/** What the server is asked: the wording, and the currencies chosen for it. */
function ask(current: string, expected: string, currentCurrency: string, expectedCurrency: string): Ask {
  return {
    current, expected,
    ...(CODE.test(currentCurrency) ? { currentCurrency } : {}),
    ...(CODE.test(expectedCurrency) ? { expectedCurrency } : {}),
  };
}

// Dependency validation only; all monetary calculations stay in Go.
function dependsOnCurrent(wording: string): boolean {
  const normalized = wording
    .replace(/(\d)\s*(?:pct|per\s+cent|percen|percentage|percent)\b/gi, "$1%")
    .replace(/—/g, "–")
    .replace(/\bplus\b/gi, "+");
  const primary = normalized.split(/[+;,]/).find((part) => part.trim() && !/bonus|commission|performance/i.test(part)) ?? "";
  const percentage = /[-+]?\d+(?:\.\d+)?\s*(?:%|percent)?\s*(?:-|–|~|to)\s*[-+]?\d+(?:\.\d+)?\s*(?:%|percent)|[-+]?\d+(?:\.\d+)?\s*(?:%|percent)/gi;
  const withoutPercent = primary.replace(percentage, "");
  const relative = /%|percent|\b(?:same|similar|lateral|horizontal|maintain|match|follow)\b|no\s+(?:increment|increase|change)|as\s+current|current\s+(?:salary|package)/i;
  return !/\d/.test(withoutPercent) && relative.test(primary);
}

/** Salary notes grow with their lines (the sorted call's salary talk lands
 * there, 1.212.2): two rows at least, eight at most, a long line as the rows it wraps to. */
function notesRows(notes: string | undefined): number {
  const lines = (notes ?? "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 45)), 0);
  return Math.min(8, Math.max(2, lines));
}

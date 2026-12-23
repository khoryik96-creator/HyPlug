// The screening call's salary: the recruiter types the breakdown as said on
// the call, and beside it the server works out the figures with the company's
// saved rules as they type, and puts them in (1.144.0: no Calculate or Use
// button). Any figure, currency or period can then be changed on the receipt.
// An update call's (1.257.0) is the same part, each salary on its own (was,
// salaryOnCall.ts): only what is typed on it is worked out, and a line under
// one emptied says the profile keeps what it had.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { SalaryReceipt } from "./SalaryReceipt";
import { salaryProblems, type SalaryFormState } from "./salaryFormState";
import { byHand, currentWords, dependsOnCurrent, expectedWords, toRead, wordingTyped } from "./salaryOnCall";

type Ask = Schemas["SalaryCalculationInput"];
type Calculation = Schemas["SalaryCalculation"];
/** What the server was asked, and the wording as it then stood on the form. */
interface Reading { body: Ask; current: string; expected: string }
const workOut = async (body: Ask) => unwrap(await api.POST("/v1/salary-calculations", { body }));

/** How long after the last key press the salary is worked out. */
export const AUTO_CALCULATE_MS = 600;

/** What is said under a part of the salary left empty. */
export interface SalaryLeft { current?: string; expected?: string; salaryNotes?: string }

export function ScreeningSalary({ form, patch, set, errors, was, left }: {
  form: SalaryFormState;
  patch: (value: Partial<SalaryFormState>) => void;
  set: <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => void;
  errors: Record<string, string>;
  /** An update call's: the salary the profile has, so that only what is typed on the call is worked out. */
  was?: SalaryFormState;
  left?: SalaryLeft;
}) {
  const [checkErrors, setCheckErrors] = useState<Record<string, string>>({});
  const [unusedWording, setUnusedWording] = useState<string[]>([]);
  const [filled, setFilled] = useState(false);
  const [ofCurrent, setOfCurrent] = useState<{ words: string; parts: Calculation } | null>(null); // the current salary read last
  const current = currentWords(form);
  const expected = expectedWords(form);
  const { current: readCurrent, expected: readExpected } = was ? toRead(form, was) : { current, expected }; // the wording to be read
  const hint = form.currentCurrency.trim().toUpperCase();
  const expectedHint = form.expectedCurrency.trim().toUpperCase();

  const calculate = useMutation({ mutationFn: ({ body }: Reading) => workOut(body) });
  const asked = calculate.variables;
  // A result (or a failure) counts only for the wording it was worked out from
  // (on an update call also once the figures are settled, and nothing is left to be read).
  const sameWords = (v: Reading) => v.current === current && v.expected === expected;
  const asRead = (v: Reading) => v.body.current === readCurrent && v.body.expected === readExpected;
  const toBeRead = !!readCurrent.trim() || !!readExpected.trim();
  const forNow = !!asked && sameWords(asked) && (asRead(asked) || (!!was && !toBeRead));
  const result = forNow ? calculate.data : undefined;
  const failed = forNow ? calculate.error : null;
  const fresh = !!result;
  const nothingToUse = fresh && !result.hasCurrent && !result.expectedMin;
  const unreadIn = (r: Calculation, { body }: Reading) => (!!body.current.trim() && !r.hasCurrent) || (!!body.expected.trim() && !r.expectedMin);
  const needsReview = !!result && !!asked && (result.reviewRequired || unreadIn(result, asked));
  // Wording changed since the figures were settled: the call opened with them
  // saved, or they were kept, so nothing is put over them until it changes.
  const pending = !!form.calculationPending;
  // Opened with figures still being checked (brought back after a reload): the first reading of
  // that same wording puts in only the figures still to check, never over one changed by hand.
  const resumed = useRef(pending);

  /** The worked-out figures into the form, as "Use these figures" did before 1.144.0, while the wording still reads so. */
  const fill = (r: Calculation, v: Reading) => {
    if (!pending || !sameWords(v) || !asRead(v)) return;
    // On an update call, never over one that was not to be read.
    const keepCurrent = (!!was || resumed.current) && !form.currentNeedsReview;
    const keepExpected = was ? !readExpected : resumed.current && !form.expectedNeedsReview;
    resumed.current = false;
    const currentRead = r.hasCurrent && !keepCurrent;
    const expectedRead = !!r.expectedMin && !keepExpected;
    if (!currentRead && !expectedRead) return; // nothing read: the figures stay to be typed
    // Wording that could not be read stays as typed beside the figure it had,
    // to be checked; an emptied wording clears its salary.
    const unread = [!r.hasCurrent && current.trim() && !(was && keepCurrent) ? "current" : "",
      !r.expectedMin && expected.trim() && !(was && keepExpected) ? "expected" : ""].filter(Boolean);
    // Points to check: the figures go in, but are settled only when the recruiter keeps them, as before.
    const settled = !r.reviewRequired && !unread.length;
    patch({
      ...(currentRead
        // a daily or hourly rate stays one (1.129.0)
        ? { currentAmount: r.monthly, currentPeriod: r.currentPeriod, currentCurrency: r.currentCurrency ?? form.currentCurrency, currentDescription: current }
        : current.trim() || keepCurrent ? {} : { currentAmount: "", currentDescription: "" }),
      ...(expectedRead
        ? { expectedMin: r.expectedMin ?? "", expectedMax: r.expectedMax ?? "", expectedPeriod: r.expectedPeriod,
            expectedCurrency: r.expectedCurrency ?? form.expectedCurrency, expectedDescription: expected, ...(was ? { expectedByHand: false } : {}) }
        : expected.trim() || keepExpected ? {} : { expectedMin: "", expectedMax: "", expectedDescription: "" }),
      ...(settled ? { calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false }
        : unread.length && !was ? { currentNeedsReview: unread.includes("current"), expectedNeedsReview: unread.includes("expected") } : {}),
    });
    setFilled(true);
    setUnusedWording(unread);
    if (currentRead) setOfCurrent({ words: current, parts: r });
  };
  // The answer arrives after later renders: it is put in by the newest fill, which knows the wording as it now reads.
  const latestFill = useRef(fill);
  useEffect(() => { latestFill.current = fill; });

  // Worked out a moment after typing stops (and once for wording already there).
  const { mutate, isPending } = calculate;
  useEffect(() => {
    if (!toBeRead || forNow) return;
    const t = window.setTimeout(() => {
      const body = ask(readCurrent, readExpected, hint, expectedHint);
      mutate({ body, current, expected }, { onSuccess: (r, v) => { latestFill.current(r, v); } });
    }, AUTO_CALCULATE_MS);
    return () => { window.clearTimeout(t); };
  }, [toBeRead, forNow, readCurrent, readExpected, current, expected, hint, expectedHint, mutate]);
  // An update call opens with the parts of the salary the profile has (basic, allowances): shown until another is
  // typed, with nothing of them asked to be checked.
  const had = was?.currentDescription ?? "";
  const profileParts = useQuery({ queryKey: ["salary parts", had, was?.currentCurrency], staleTime: Infinity, enabled: !!had.trim(),
    queryFn: () => workOut(ask(had, "", was?.currentCurrency ?? "", "")) });
  const ofProfile = was && current === had ? profileParts.data : undefined;
  const parts = !was ? result : ofCurrent?.words === current ? ofCurrent.parts : ofProfile;
  const said = result ?? ofProfile;
  /** An update call's: what it changes, anything to be read read afresh (also when typed back as it was read last). */
  const say = (value: Partial<SalaryFormState>) => {
    if (value.calculationPending) calculate.reset();
    patch(value);
  };

  const edit = (value: { currentDescription: string } | { expectedDescription: string }) => {
    resumed.current = false; // new wording: read afresh
    setFilled(false);
    setCheckErrors({});
    if (was) { say(wordingTyped(form, was, value)); return; }
    const next = { ...form, ...value };
    if (!currentWords(next).trim() && !expectedWords(next).trim()) {
      // All the wording removed: no salary, as an emptied wording clears its own.
      patch({ ...value, currentAmount: "", expectedMin: "", expectedMax: "", calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false });
      return;
    }
    patch({
      ...value,
      ...("currentDescription" in value ? { currentNeedsReview: true } : { expectedNeedsReview: true }),
      calculationPending: true,
    });
  };

  // The figures as they stand, confirmed when the wording could not give them all.
  const keepFigures = () => {
    const problems = salaryProblems({ ...form, calculationPending: false });
    if (current.trim() && !form.currentAmount.trim() && (!was || form.currentNeedsReview)) {
      problems["currentSalary.amount"] = "Enter a reviewed current amount, or clear its description.";
    }
    if (expected.trim() && !form.expectedMin.trim() && (!was || form.expectedNeedsReview)) {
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
    const open = key === "currentCurrency" && (!result.expectedCurrency || (!!was && dependsOnCurrent(expected)));
    const body = ask(readCurrent, readExpected, key === "currentCurrency" ? code : hint, key === "expectedCurrency" ? code : expectedHint);
    mutate({ body, current, expected }, { onSuccess: (r, v) => { latestAnswer.current(r, v, open); } });
  };
  const answer = (r: Calculation, v: Reading, open: boolean) => {
    if (!pending || !sameWords(v) || !asRead(v)) return;
    patch({
      ...(open && r.expectedCurrency ? { expectedCurrency: r.expectedCurrency } : {}),
      ...(r.reviewRequired || unreadIn(r, v) ? {} : { calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false }),
    });
  };
  const latestAnswer = useRef(answer);
  useEffect(() => { latestAnswer.current = answer; });

  // A figure changed by hand: an expectation that depends on the current salary
  // ("10% increment") has to be checked again.
  const manual = <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => {
    setCheckErrors({});
    if (was) {
      say(byHand(form, was, key, value));
      if (key === "currentCurrency" || key === "expectedCurrency") chooseCurrency(key, String(value).trim().toUpperCase());
      return;
    }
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

  const waiting = isPending || (pending && !forNow && toBeRead);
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
          <SalaryReceipt form={form} set={manual} parts={parts} errors={{ ...errors, ...checkErrors }}>
            {!!said?.excluded.length && <p className="muted small">Excluded: {said.excluded.join(" · ")}</p>}
            {said?.warnings.map((w) => <p className={needsReview ? "warning small" : "small"} key={w}>{w}</p>)}
            {pending && needsReview && !nothingToUse && <p className="warning small" role="alert">Check the points above, and change any figure that is wrong.</p>}
            {pending && nothingToUse && <p className="warning small" role="alert">No figure could be read from the wording: type the figures here.</p>}
            {filled && !needsReview && (!was || fresh) && <p className="small muted" role="status">Filled in from the wording. Change any figure here.</p>}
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

/** Salary notes grow with their lines (the sorted call's salary talk lands
 * there, 1.212.2): two rows at least, eight at most, a long line as the rows it wraps to. */
function notesRows(notes: string | undefined): number {
  const lines = (notes ?? "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 45)), 0);
  return Math.min(8, Math.max(2, lines));
}

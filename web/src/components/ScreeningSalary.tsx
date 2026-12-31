// The screening call's salary: the recruiter types the breakdown as said on
// the call, and beside it the server works out the figures with the company's
// saved rules as they type, and puts them in (1.144.0: no Calculate or Use
// button). They stand as read, points to check or not, and any figure,
// currency or period can be changed on the receipt: nothing here holds the
// call back (1.307.1, salaryKept.ts). An update call's (1.257.0) is the same
// part, each salary on its own (was, salaryOnCall.ts): only what is typed on
// it is worked out, and a line under one emptied says the profile keeps what
// it had.
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { Schemas } from "../api/client";
import { CallBox } from "./CallBox";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { SalaryReceipt } from "./SalaryReceipt";
import type { SalaryFormState } from "./salaryFormState";
import { byHand, currentWords, dependsOnCurrent, expectedWords, wordingTyped } from "./salaryOnCall";
import { pointsToCheck, salaryAsk, type SalaryRead, unreadLines, withReading, wordsToRead, workOut } from "./salaryReading";

/** What the server was asked, and the wording as it then stood on the form. */
interface Reading { body: Schemas["SalaryCalculationInput"]; current: string; expected: string }

/** How long after the last key press the salary is worked out. */
export const AUTO_CALCULATE_MS = 600;

/** What is said under a part of the salary left empty. */
export interface SalaryLeft { current?: string; expected?: string; salaryNotes?: string }

export function ScreeningSalary({ form, patch, set, errors, was, left, coming }: {
  form: SalaryFormState;
  patch: (value: Partial<SalaryFormState>) => void;
  set: <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => void;
  errors: Record<string, string>;
  /** An update call's: the salary the profile has, so that only what is typed on the call is worked out. */
  was?: SalaryFormState;
  left?: SalaryLeft;
  /** What the AI has written for Salary notes so far, while it sorts the call (the talk about pay lands there, 1.212.2). */
  coming?: string | undefined;
}) {
  const [filled, setFilled] = useState(false);
  const [ofCurrent, setOfCurrent] = useState<{ words: string; parts: SalaryRead } | null>(null); // the current salary read last
  const current = currentWords(form);
  const expected = expectedWords(form);
  const { current: readCurrent, expected: readExpected } = wordsToRead(form, was);
  const { currentCurrency, expectedCurrency } = form;

  const calculate = useMutation({ mutationFn: ({ body }: Reading) => workOut(body) });
  const asked = calculate.variables;
  // Wording typed (or a figure it goes by changed) and not read yet.
  const pending = !!form.calculationPending;
  // A result (or a failure) counts only for the wording it was worked out from.
  const sameWords = (v: Reading) => v.current === current && v.expected === expected;
  const asRead = (v: Reading) => v.body.current === readCurrent && v.body.expected === readExpected;
  const toBeRead = !!readCurrent.trim() || !!readExpected.trim();
  const forNow = !!asked && sameWords(asked) && (!pending || asRead(asked));
  const result = forNow ? calculate.data : undefined;
  const failed = forNow ? calculate.error : null;
  const unread = unreadLines(form);
  const toCheck = !!result?.reviewRequired || unread.length > 0;

  /** The worked-out figures into the form, while the wording still reads so. */
  const fill = (r: SalaryRead, v: Reading) => {
    if (!pending || !sameWords(v) || !asRead(v)) return;
    const { patch: figures, read } = withReading(form, r, was);
    patch(figures);
    setFilled(read.length > 0);
    if (read.includes("current")) setOfCurrent({ words: current, parts: r });
  };
  // The answer arrives after later renders: it is put in by the newest fill, which knows the wording as it now reads.
  const latestFill = useRef(fill);
  useEffect(() => { latestFill.current = fill; });

  // Worked out a moment after typing stops (and once for wording already there).
  const { mutate, isPending } = calculate;
  useEffect(() => {
    if (!toBeRead || forNow) return;
    const t = window.setTimeout(() => {
      const body = salaryAsk({ current: readCurrent, expected: readExpected }, { currentCurrency, expectedCurrency });
      mutate({ body, current, expected }, { onSuccess: (r, v) => { latestFill.current(r, v); } });
    }, AUTO_CALCULATE_MS);
    return () => { window.clearTimeout(t); };
  }, [toBeRead, forNow, readCurrent, readExpected, current, expected, currentCurrency, expectedCurrency, mutate]);
  // An update call opens with the parts of the salary the profile has (basic, allowances): shown until another is
  // typed, with nothing of them asked to be checked.
  const had = was?.currentDescription ?? "";
  const profileParts = useQuery({ queryKey: ["salary parts", had, was?.currentCurrency], staleTime: Infinity, enabled: !!was && !!had.trim(),
    queryFn: () => workOut(salaryAsk({ current: had, expected: "" }, { currentCurrency: was?.currentCurrency ?? "", expectedCurrency: "" })) });
  const ofProfile = was && current === had ? profileParts.data : undefined;
  const parts = !was ? result : ofCurrent?.words === current ? ofCurrent.parts : ofProfile;
  const said = result ?? ofProfile;
  /** What a change makes of the salary, anything to be read read afresh (also when typed back as it was read last). */
  const say = (value: Partial<SalaryFormState>) => {
    if (value.calculationPending) calculate.reset();
    patch(value);
  };

  const edit = (value: { currentDescription: string } | { expectedDescription: string }) => {
    setFilled(false);
    if (was) { say(wordingTyped(form, was, value)); return; }
    const next = { ...form, ...value };
    // All the wording removed: no salary, as an emptied wording clears its own.
    const none = !currentWords(next).trim() && !expectedWords(next).trim();
    say(none ? { ...value, currentAmount: "", expectedMin: "", expectedMax: "", calculationPending: false, currentNeedsReview: false, expectedNeedsReview: false }
      : { ...value, ...("currentDescription" in value ? { currentNeedsReview: true, currentByHand: false } : { expectedNeedsReview: true, expectedByHand: false }), calculationPending: true });
  };

  // A currency chosen answers "which kroner?": the same wording is read again with it. The figures stay as they are;
  // the other salary takes the currency too when its own word was the open one.
  const chooseCurrency = (key: "currentCurrency" | "expectedCurrency", code: string) => {
    if (!asked || !result?.reviewRequired || !/^[A-Z]{3}$/.test(code)) return;
    const open = key === "currentCurrency" && !result.expectedCurrency;
    const body = salaryAsk(asked.body, { currentCurrency, expectedCurrency, [key]: code });
    mutate({ body, current, expected }, { onSuccess: (r, v) => { latestAnswer.current(r, v, open); } });
  };
  const answer = (r: SalaryRead, v: Reading, open: boolean) => {
    if (open && r.expectedCurrency && sameWords(v)) patch({ expectedCurrency: r.expectedCurrency });
  };
  const latestAnswer = useRef(answer);
  useEffect(() => { latestAnswer.current = answer; });

  // A figure changed by hand: an expectation that depends on the current salary
  // ("10% increment") is worked out again from it.
  const manual = <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => {
    const next = was ? byHand(form, was, key, value) : byHandOnScreening(form, key, value);
    say(next);
    if (!next.calculationPending && (key === "currentCurrency" || key === "expectedCurrency")) chooseCurrency(key, String(value).trim().toUpperCase());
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
            <CallBox rows={2} maxLength={10000} value={form.salaryNotes ?? ""} coming={coming} onValue={(v) => { set("salaryNotes", v); }} />
          </Field>
        </div>
        <aside className={waiting ? "salary-receipt working" : "salary-receipt"} aria-label="Salary figures" aria-busy={waiting}>
          <SalaryReceipt form={form} set={manual} parts={parts} errors={errors}>
            {!!said?.excluded.length && <p className="muted small">Excluded: {said.excluded.join(" · ")}</p>}
            {said && pointsToCheck(form, said).map((w) => <p className={toCheck ? "warning small" : "small"} key={w}>{w}</p>)}
            {unread.map((line) => <p className="warning small" role="status" key={line}>{line}</p>)}
            {filled && <p className="small muted" role="status">{toCheck ? "These figures are kept: change any that is wrong." : "Filled in from the wording. Change any figure here."}</p>}
            <ErrorMessage error={failed} />
            {failed && <p className="small">You can still save the call: what you typed is kept.</p>}
          </SalaryReceipt>
        </aside>
      </div>
    </section>
  );
}

/** A figure, currency or period changed by hand on a screening call (an update call's: salaryOnCall.ts). */
function byHandOnScreening<K extends keyof SalaryFormState>(f: SalaryFormState, key: K, value: SalaryFormState[K]): Partial<SalaryFormState> {
  const part: Partial<SalaryFormState> = { [key]: value };
  if (key.startsWith("expected")) {
    part.expectedByHand = true;
    if (key === "expectedMin" || key === "expectedMax") part.expectedNeedsReview = false; // its wording is not read over it
  } else {
    part.currentByHand = true;
    if (key === "currentAmount") part.currentNeedsReview = false;
    if (dependsOnCurrent(expectedWords(f))) return { ...part, expectedNeedsReview: true, calculationPending: true };
  }
  const next = { ...f, ...part };
  return { ...part, calculationPending: !!f.calculationPending && (!!next.currentNeedsReview || !!next.expectedNeedsReview) };
}

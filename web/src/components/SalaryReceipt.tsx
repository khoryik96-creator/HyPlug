// The screening call's salary figures beside the wording typed on the call,
// like a receipt (1.144.0): the fixed monthly figure and its parts, then the
// expectation, in the same type. They are filled in from the wording as it is
// typed, currency and period included, and each can be changed here. A
// figure in another currency shows about how much it is in ringgit beside it.
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { Schemas } from "../api/client";
import { keysOf, PAY_PERIOD } from "../labels";
import { figure } from "./candidateLook";
import { CURRENCIES } from "./forms";
import { InRinggit } from "./InRinggit";
import { useExchangeRates, wantsRates } from "./ringgit";
import { SALARY_PATHS, type SalaryFormState } from "./salaryFormState";
import "./salary-receipt.css";

type Calculation = Schemas["SalaryCalculation"];
type Set = <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => void;

/** What a currency code is shown as: RM for ringgit, else the code. */
const currencyMark = (code: string) => (code.trim().toUpperCase() === "MYR" ? "RM" : code.trim().toUpperCase());

export function SalaryReceipt({ form, set, parts, errors, children }: {
  form: SalaryFormState;
  set: Set;
  /** The calculation for the wording as it now reads, for its parts (basic, allowances, bonus). */
  parts?: Calculation;
  errors: Record<string, string>;
  children?: ReactNode;
}) {
  const rates = useExchangeRates(wantsRates(form.currentCurrency, form.expectedCurrency));
  const problems = (...keys: (keyof SalaryFormState)[]) => [...new Set(keys.map((k) => errors[SALARY_PATHS[k]]).filter(Boolean))];
  return (
    <div className="salary-receipt-body">
      <section aria-label="Current salary figures">
        <div className="receipt-head">
          <span>{form.currentPeriod === "month" ? "Fixed monthly" : `Per ${PAY_PERIOD[form.currentPeriod]}`}</span>
          <Units label="Current salary" form={form} set={set} currency="currentCurrency" period="currentPeriod" />
        </div>
        <label className="receipt-figure">
          <span aria-hidden="true">{currencyMark(form.currentCurrency)}</span>
          <Amount label="Current salary amount" value={form.currentAmount} onValue={(v) => { set("currentAmount", v); }} />
          <InRinggit min={form.currentAmount} currency={form.currentCurrency} rates={rates} />
        </label>
        {parts?.hasCurrent && parts.currentPeriod === "month" && (Number(parts.allowances) > 0 || Number(parts.bonus) > 0) && (
          <dl className="receipt-parts">
            <dt>Basic salary</dt><dd>{figure(parts.base)}</dd>
            <dt>Fixed allowances</dt><dd>{figure(parts.allowances)}</dd>
            <dt>Guaranteed bonus / month <small>({parts.annualMonths} months total)</small></dt><dd>{figure(parts.bonus)}</dd>
          </dl>
        )}
        {problems("currentAmount", "currentCurrency", "currentPeriod").map((p) => <p key={p} className="error small">{p}</p>)}
      </section>
      <section aria-label="Expected salary figures">
        <div className="receipt-head">
          <span>Expected {form.expectedPeriod === "month" ? "monthly" : `per ${PAY_PERIOD[form.expectedPeriod]}`}</span>
          <Units label="Expected salary" form={form} set={set} currency="expectedCurrency" period="expectedPeriod" />
        </div>
        <div className="receipt-figure">
          <span aria-hidden="true">{currencyMark(form.expectedCurrency)}</span>
          <Amount label="Expected salary from" value={form.expectedMin} onValue={(v) => { set("expectedMin", v); }} />
          <span aria-hidden="true" className={form.expectedMax ? undefined : "muted-figure"}>–</span>
          <Amount label="Expected salary to" value={form.expectedMax} onValue={(v) => { set("expectedMax", v); }} placeholder="to" />
          <InRinggit min={form.expectedMin} max={form.expectedMax} currency={form.expectedCurrency} rates={rates} />
        </div>
        {problems("expectedMin", "expectedMax", "expectedCurrency", "expectedPeriod").map((p) => <p key={p} className="error small">{p}</p>)}
      </section>
      {children}
    </div>
  );
}

/** As wide as what it holds: every digit here is a little wider than the font's own 0 (1ch), a comma or a dot about half of one. */
const widthOf = (text: string) => {
  const signs = text.replace(/[^.,]/g, "").length;
  return `calc(${(Math.max(2, text.length - signs) * 1.12 + signs * 0.6).toFixed(2)}ch + 0.6rem)`;
};

/** A figure typed over in place, sized to what it holds: 9,667 to read, 9667.00 while typed in. */
function Amount({ label, value, onValue, placeholder = "—" }: { label: string; value: string; onValue: (v: string) => void; placeholder?: string }) {
  const [typing, setTyping] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const pressed = useRef(false); // reached with the mouse: the caret stays where it was put
  // Reached with Tab, the figure is typed over whole, though it is now shown another way (9,667 as 9667.00).
  useEffect(() => { if (typing && !pressed.current) box.current?.select(); }, [typing]);
  const shown = typing || !/^\d+(\.\d+)?$/.test(value) ? value : figure(value);
  return (
    <input ref={box} aria-label={label} inputMode="decimal" value={shown} placeholder={placeholder} size={1}
      style={{ width: widthOf(shown || placeholder) }}
      onPointerDown={() => { pressed.current = true; }} onFocus={() => { setTyping(true); }} onBlur={() => { pressed.current = false; setTyping(false); }} onChange={(e) => { onValue(e.target.value); }} />
  );
}

/** Chosen in the currency menu to type a code it does not list. */
const OTHER = "other";

/** The currency and period menus: set from the wording, changed here when it was read wrong. */
function Units({ label, form, set, currency, period }: {
  label: string; form: SalaryFormState; set: Set;
  currency: "currentCurrency" | "expectedCurrency"; period: "currentPeriod" | "expectedPeriod";
}) {
  const [typing, setTyping] = useState(false);
  const code = form[currency].trim().toUpperCase();
  const codes = !code || CURRENCIES.includes(code) ? CURRENCIES : [code, ...CURRENCIES];
  return (
    <span className="receipt-units">
      {typing ? (
        // Any currency can be typed, as on the salary form: JPY, AED...
        <input aria-label={`${label} currency`} className="code" size={3} maxLength={3} value={form[currency]}
          ref={(input) => { input?.focus(); }} onChange={(e) => { set(currency, e.target.value); }} onBlur={() => { setTyping(false); }} />
      ) : (
        <select aria-label={`${label} currency`} value={code} onChange={(e) => {
          if (e.target.value === OTHER) setTyping(true);
          else set(currency, e.target.value);
        }}>
          {!code && <option value="">—</option>}
          {codes.map((c) => <option key={c} value={c}>{c}</option>)}
          <option value={OTHER}>Other…</option>
        </select>
      )}
      <select aria-label={`${label} per`} value={form[period]} onChange={(e) => { set(period, e.target.value as SalaryFormState[typeof period]); }}>
        {keysOf(PAY_PERIOD).map((p) => <option key={p} value={p}>{PAY_PERIOD[p]}</option>)}
      </select>
    </span>
  );
}

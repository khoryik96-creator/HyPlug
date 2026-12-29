// The Terms of business form: a client's rates, a row each, the currency of
// their salary bands, when they were signed and any notes. What Bola read of
// the client's own terms (1.270.0) opens it filled in, each field it changed
// marked, for the recruiter to check and save.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { companyTermsKey } from "../api/keys";
import { BolaMarked } from "./BolaMarked";
import { Field } from "./Field";
import { CURRENCIES, fieldErrors } from "./forms";
import { SaveError } from "./SaveError";
import type { RowMarks, TermsFill } from "./termsFill";
import { emptyRow, rowFromTier, type TierRow, tierFromRow } from "./termsTiers";

/** A rate's fields, as its errors name them. */
const ROW_FIELDS = {
  salaryFrom: "salary from", salaryBelow: "below", feePercent: "fee", guaranteeDays: "guarantee (in days)",
  paymentTermsDays: "payment terms", remarks: "payment method / remarks",
};
const HINTS = { from: "any", below: "any" } as const;
const plural = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? "" : "s"}`;

export function CompanyTermsForm({ companyId, terms, fill: read, onTyped, onReload, onDone }: {
  companyId: string; terms: Schemas["CompanyTerms"]; fill?: TermsFill | null; onTyped: () => void;
  /** Opens the form again on what a colleague saved meanwhile. */
  onReload: () => void; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  // As the form opened: a colleague's save meanwhile is told on Save, never written over.
  const [{ fill, version }] = useState({ fill: read, version: terms.version });
  const [rows, setRows] = useState<{ r: TierRow; marks: RowMarks }[]>(() => {
    const start = fill ? fill.rows.map((r, i) => ({ r, marks: fill.marks[i] ?? {} })) : terms.tiers.map((t) => ({ r: rowFromTier(t), marks: {} }));
    return start.length > 0 ? start : [{ r: emptyRow(), marks: {} }];
  });
  const [f, setF] = useState(fill ? { currency: fill.currency, signedOn: fill.signedOn, notes: fill.notes }
    : { currency: terms.salaryCurrency, signedOn: terms.signedOn ?? "", notes: terms.notes ?? "" });
  // The notes that were there taken away, for those Bola read alone (a document read again, 1.298.0).
  const [onlyRead, setOnlyRead] = useState(false);
  const notesMark = fill?.changed.notes;
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/companies/{companyId}/terms", {
      params: { path: { companyId } },
      body: { version, tiers: rows.map((x) => tierFromRow(x.r)), salaryCurrency: f.currency, signedOn: f.signedOn || null, notes: f.notes.trim() || null },
    })),
    onSuccess: (saved) => { queryClient.setQueryData(companyTermsKey(companyId), saved); onDone(); },
  });
  const errors = fieldErrors(save.error);
  const setRow = (i: number, k: keyof TierRow) => (e: { target: { value: string } }) => {
    setRows(rows.map((x, j) => (j === i ? { ...x, r: { ...x.r, [k]: e.target.value } } : x)));
  };
  const rowErrors = (i: number) => Object.entries(ROW_FIELDS).flatMap(([k, label]) => {
    const e = errors[`tiers.${String(i)}.${k}`];
    return e ? [`${label}: ${e}`] : [];
  });
  return (
    <form className="terms-form" aria-label="Terms of business form" onChange={onTyped} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {fill && (
        <div className="bola-fill-note" role="status">
          {fill.count === 0 ? "Everything Bola read is in these terms already." : `Bola filled in ${plural(fill.count, "field")} from what you gave it, shaded below. Check them against the document, then Save terms.`}
          {fill.was.length > 0 && <div className="small muted">Before: {fill.was.join(" · ")}</div>}
        </div>
      )}
      <p className="muted small">
        One row for one rate whatever the salary; or a row per salary band (leave &quot;from&quot; empty for the lowest band and &quot;below&quot; empty for the highest).
      </p>
      <div className="table-scroll">
        <table className="terms-table editing">
          <thead>
            <tr>
              <th>Annual salary from</th><th>Below</th><th>Fee %</th><th>Guarantee</th><th>Payment terms (days)</th><th>Payment method / remarks</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ r, marks }, i) => {
              const n = String(i + 1);
              const salary = (k: "from" | "below", label: string) => (
                <Cell mark={marks[k]} label={`Rate ${n}: ${label}`}>
                  <input inputMode="decimal" aria-label={`Rate ${n}: ${label}`} placeholder={HINTS[k]} value={r[k]} onChange={setRow(i, k)} /></Cell>
              );
              return (
                <tr key={i}>
                  {salary("from", "annual salary from")}
                  {salary("below", "below")}
                  <Cell mark={marks.fee} label={`Rate ${n}: fee %`}>
                    <input inputMode="decimal" aria-label={`Rate ${n}: fee %`} placeholder="e.g. 18" value={r.fee} onChange={setRow(i, "fee")} /></Cell>
                  <Cell mark={marks.guarantee} label={`Rate ${n}: guarantee`}>
                    <div className="guarantee">
                      <input type="number" min={0} aria-label={`Rate ${n}: guarantee`} value={r.guarantee} onChange={setRow(i, "guarantee")} />
                      <select aria-label={`Rate ${n}: guarantee in`} value={r.unit} onChange={setRow(i, "unit")}>
                        <option value="months">months</option><option value="days">days</option>
                      </select>
                    </div>
                  </Cell>
                  <Cell mark={marks.payment} label={`Rate ${n}: payment terms (days)`}>
                    <input type="number" min={0} max={365} aria-label={`Rate ${n}: payment terms (days)`} value={r.payment} onChange={setRow(i, "payment")} /></Cell>
                  <Cell mark={marks.remarks} label={`Rate ${n}: payment method / remarks`}>
                    <textarea rows={2} maxLength={500} aria-label={`Rate ${n}: payment method / remarks`} placeholder="e.g. 50% on signing, 50% on start"
                      value={r.remarks} onChange={setRow(i, "remarks")} />
                  </Cell>
                  <td>
                    {rows.length > 1 && (
                      <button type="button" className="link danger" aria-label={`Remove rate ${n}`}
                        onClick={() => { onTyped(); setRows(rows.filter((_, j) => j !== i)); }}>Remove</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.map((_, i) => rowErrors(i).length > 0 && (
        <p key={i} className="error" role="alert">Rate {i + 1}: {rowErrors(i).join("; ")}</p>
      ))}
      {errors.tiers && <p className="error" role="alert">{errors.tiers}</p>}
      <div className="row">
        <button type="button" onClick={() => { onTyped(); setRows([...rows, { r: emptyRow(), marks: {} }]); }} disabled={rows.length >= 20}>+ Add a salary band</button>
      </div>
      <div className="form-grid">
        <BolaMarked mark={fill?.changed.currency} label="Salary bands in">
          <Field label="Salary bands in" error={errors.salaryCurrency}>
            <select value={f.currency} onChange={(e) => { setF({ ...f, currency: e.target.value }); }}>
              {[...new Set([...CURRENCIES, f.currency])].filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
        </BolaMarked>
        <BolaMarked mark={fill?.changed.signedOn} label="Signed on">
          <Field label="Signed on" error={errors.signedOn}>
            <input type="date" value={f.signedOn} onChange={(e) => { setF({ ...f, signedOn: e.target.value }); }} />
          </Field>
        </BolaMarked>
        <div className="full">
          <BolaMarked mark={notesMark && onlyRead ? { was: notesMark.was } : notesMark} label="Notes"
            onDrop={() => { onTyped(); setF({ ...f, notes: fill?.readNotes ?? "" }); setOnlyRead(true); }}>
            <Field label="Notes (replacement, exclusivity, anything else)" error={errors.notes}>
              <textarea rows={notesMark ? 6 : 2} maxLength={2000} value={f.notes} onChange={(e) => { setF({ ...f, notes: e.target.value }); }} />
            </Field>
          </BolaMarked>
        </div>
        <div className="row full">
          <button type="submit" disabled={save.isPending}>Save terms</button>
          <button type="button" className="link" onClick={onDone}>Cancel</button>
        </div>
      </div>
      <SaveError error={save.error} onReload={onReload}
        shown={["tiers", "salaryCurrency", "signedOn", "notes", ...rows.flatMap((_, i) => Object.keys(ROW_FIELDS).map((k) => `tiers.${String(i)}.${k}`))]} />
    </form>
  );
}

/** A rate's cell; one Bola filled in is shaded (a rate has many, so the note above names the shade once). */
function Cell({ mark, label, children }: { mark: true | undefined; label: string; children: ReactNode }) {
  return mark
    ? <td className="bola-cell" data-testid={`bola-filled ${label}`}>{children}<span className="visually-hidden">Filled in by Bola</span></td>
    : <td>{children}</td>;
}

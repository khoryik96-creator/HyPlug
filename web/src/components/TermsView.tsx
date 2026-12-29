// A client's terms, to read at a glance (1.297.0): one rate as its figures side
// by side, several as a table by salary, then the conditions kept with them, a
// line each, beside what they are about. On the client's page and in Bola's
// answers (1.299.0).
import type { Schemas } from "../api/client";
import "./client-facts.css";
import { FactLines, Lines } from "./FactLines";
import { factOf } from "./facts";
import { conditionsOf } from "./termsNotes";
import { guaranteeLabel, rangeLabel, type Tier } from "./termsTiers";

type Terms = Schemas["CompanyTerms"];

const fee = (r: Tier) => (r.feePercent ? `${r.feePercent}%` : "—");
const payment = (r: Tier) => (r.paymentTermsDays !== null ? `${String(r.paymentTermsDays)} days` : "—");

export function TermsView({ t }: { t: Terms }) {
  if (t.version === 0) return null; // no terms yet: the card shows only Add terms and the documents
  const one = t.tiers.length === 1 ? t.tiers[0] : undefined;
  const conditions = conditionsOf(t.notes);
  return (
    <div className="client-room">
      {one && (
        <dl className="term-figures">
          <div><dt>Fee</dt><dd>{fee(one)}</dd></div>
          <div><dt>Guarantee</dt><dd>{guaranteeLabel(one.guaranteeDays)}</dd></div>
          <div><dt>Payment terms</dt><dd>{payment(one)}</dd></div>
          {(one.salaryFrom ?? one.salaryBelow) && <div><dt>Annual salary</dt><dd>{rangeLabel(one, t.salaryCurrency)}</dd></div>}
        </dl>
      )}
      {t.tiers.length > 1 && (
        <div className="table-scroll">
          <table className="terms-table">
            <thead><tr><th>Annual salary</th><th>Fee</th><th>Guarantee</th><th>Payment terms</th><th>Payment method / remarks</th></tr></thead>
            <tbody>
              {t.tiers.map((r, i) => (
                <tr key={i}>
                  <td>{rangeLabel(r, t.salaryCurrency)}</td>
                  <td className="strong" data-label="Fee">{fee(r)}</td>
                  <td data-label="Guarantee">{guaranteeLabel(r.guaranteeDays)}</td>
                  <td data-label="Payment terms">{payment(r)}</td>
                  <td className="pre">{r.remarks ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(Boolean(one?.remarks) || conditions.length > 0) && (
        <dl className="client-facts">
          {one?.remarks && <div><dt>Remarks</dt><dd><FactLines value={one.remarks} about="Remarks" /></dd></div>}
          {conditions.map((c, i) => (
            <div key={i}><dt>{c.about}</dt><dd><Lines lines={c.lines.map(factOf)} about={c.about} /></dd></div>
          ))}
        </dl>
      )}
    </div>
  );
}

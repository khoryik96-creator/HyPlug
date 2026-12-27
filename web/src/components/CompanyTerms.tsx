// A client's terms of business: their rates (one for any salary, or tiers by
// annual salary), each with the fee, guarantee, payment terms and a remark
// for another payment method; these fill in each new placement for them (the
// rate for its salary), and can still be changed there. What Bola read of the
// signed terms (1.270.0: dropped on Documents here, or given to Bola) opens
// the form filled in, for the recruiter to check and save.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { companyTermsKey } from "../api/keys";
import { formatDay, formatWhen } from "../labels";
import { EditIcon, IconButton, PlusIcon } from "./ActionIcons";
import { clearTerms, termsOfferedAt, useTermsFill } from "./bola/bolaFill";
import { CompanyDocuments } from "./CompanyDocuments";
import { CompanyTermsForm } from "./CompanyTermsForm";
import { ErrorMessage } from "./ErrorMessage";
import { fillTerms } from "./termsFill";
import { guaranteeLabel, rangeLabel } from "./termsTiers";
import { useSavedSince } from "./useSavedSince";

type Terms = Schemas["CompanyTerms"];

export function CompanyTerms({ companyId, companyName, permissions }: { companyId: string; companyName: string; permissions: Permission[] }) {
  const [editing, setEditing] = useState(false);
  // Bola's reading: the form opens with it, once per reading.
  const offered = useTermsFill(companyId);
  const [taken, setTaken] = useState<Schemas["CompanyTermsReading"] | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panel.current;
    if (taken && el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [taken]);
  const terms = useQuery({
    queryKey: companyTermsKey(companyId),
    queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/terms", { params: { path: { companyId } } })),
  });
  const t = terms.data;
  const canEdit = permissions.includes("companies:update");
  // The form opens with the terms as saved since the reading was handed over, never an older copy (as Benefits does).
  const fresh = useSavedSince(offered ? termsOfferedAt(companyId) : 0, terms);
  const [typed, setTyped] = useState(false); // the open form has changes of the recruiter's own: never replaced unasked
  const ready = offered && offered !== taken && canEdit && fresh ? offered : undefined;
  const take = (r: Schemas["CompanyTermsReading"]) => { setTaken(r); setEditing(true); setTyped(false); };
  if (t && ready && !(editing && typed)) take(ready);
  // A colleague saved first: the form opens again on theirs, with what Bola read filled in anew.
  const [opened, setOpened] = useState(0);
  const reload = () => { void terms.refetch().then(({ isSuccess }) => { if (isSuccess) { setTyped(false); setOpened((n) => n + 1); } }); };
  // A reading that still waits behind the recruiter's own changes opens next.
  const done = () => { setEditing(false); setTaken(null); setTyped(false); if (offered === taken) clearTerms(companyId); };
  return (
    <section ref={panel} className="panel terms-panel" aria-label="Terms of business">
      <div className="row spread">
        <h3>Terms of business</h3>
        {canEdit && t && !editing && <IconButton label={t.version === 0 ? "Add terms" : "Edit"} tip={t.version === 0 ? "Add terms" : "Edit terms"}
          icon={t.version === 0 ? <PlusIcon /> : <EditIcon />} className="icon-outline" onClick={() => { setEditing(true); }} />}
      </div>
      <ErrorMessage error={terms.error} />
      {t && ready && editing && typed && (
        <p className="bola-fill-note" role="status">Bola has read the terms you gave it. You have changes in this form that are not saved.{" "}
          <button type="button" className="link" onClick={() => { take(ready); }}>Fill in what Bola read instead</button></p>
      )}
      {t && (editing ? <CompanyTermsForm key={`${taken?.id ?? "own"}-${String(opened)}`} companyId={companyId} terms={t} fill={taken && fillTerms(taken, t)} onTyped={() => { setTyped(true); }} onReload={reload} onDone={done} /> : <TermsView t={t} />)}
      <CompanyDocuments companyId={companyId} companyName={companyName} section="terms" permissions={permissions} />
    </section>
  );
}

function TermsView({ t }: { t: Terms }) {
  if (t.version === 0) return null; // no terms yet: the card shows only Add terms and the documents
  return (
    <>
      {t.tiers.length > 0 && (
        <div className="table-scroll">
          <table className="terms-table">
            <thead><tr><th>Annual salary</th><th>Fee</th><th>Guarantee</th><th>Payment terms</th><th>Payment method / remarks</th></tr></thead>
            <tbody>
              {t.tiers.map((r, i) => (
                <tr key={i}>
                  <td>{rangeLabel(r, t.salaryCurrency)}</td>
                  <td className="strong">{r.feePercent ? `${r.feePercent}%` : "—"}</td>
                  <td>{guaranteeLabel(r.guaranteeDays)}</td>
                  <td>{r.paymentTermsDays !== null ? `${String(r.paymentTermsDays)} days` : "—"}</td>
                  <td className="pre">{r.remarks ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        {[t.signedOn && `Signed ${formatDay(t.signedOn)}`, t.updatedAt && `saved ${formatWhen(t.updatedAt)}`].filter(Boolean).join(" · ")}
      </p>
      {t.notes && <p className="pre">{t.notes}</p>}
    </>
  );
}

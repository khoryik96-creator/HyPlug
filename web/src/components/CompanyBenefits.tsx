// A client's benefits and its steps before an offer, recorded from the
// agency's template (Hyppies' Benefits & Pre-Offer Process to start with,
// changed in Settings). Read at a glance (BenefitsView); filled in as one form,
// item by item, with what to write under each; downloaded as Word or PDF. What Bola
// read of the client's own benefits (1.249.0) opens the form filled in, each
// changed field marked, for the recruiter to check and save.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Permission, unwrap } from "../api/client";
import { downloadFrom } from "../api/files";
import { companyBenefitsKey } from "../api/keys";
import { formatWhen } from "../labels";
import { EditIcon, IconButton, PdfDownloadIcon, PlusIcon, WordDownloadIcon } from "./ActionIcons";
import { BolaMarked as Marked } from "./BolaMarked";
import { type Benefit, filled, type Row, type Step } from "./benefitRows";
import { fillFrom, markNow, type Marks } from "./benefitsFill";
import { BenefitsView } from "./BenefitsView";
import { clearFill, offeredAt, useBenefitsFill } from "./bola/bolaFill";
import type { Reading } from "./bola/benefitsIntent";
import { CompanyDocuments } from "./CompanyDocuments";
import { ErrorMessage } from "./ErrorMessage";
import { benefitsQuery } from "./ofCompany";
import { useBenefitRows } from "./useBenefitRows";
import { useSavedSince } from "./useSavedSince";

const TYPES = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pdf: "application/pdf" } as const;
const APPLIES: { value: boolean | null; label: string }[] = [{ value: true, label: "Yes" }, { value: false, label: "No" }, { value: null, label: "Not known" }];
const textOrNull = (s: string) => (s.trim() === "" ? null : s);
/** How long a benefit's value and its remarks may be (the contract's CompanyBenefit). */
const VALUE_MAX = 4000;
const REMARKS_MAX = 8000;

export function CompanyBenefits({ companyId, companyName, permissions }: { companyId: string; companyName: string; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [downloadError, setDownloadError] = useState<unknown>(null);
  // Bola's reading handed over by "Review and save": the form opens with it (once per reading).
  const fill = useBenefitsFill(companyId);
  const [taken, setTaken] = useState<Reading | null>(null);
  const [typed, setTyped] = useState(false); // the open form has changes of the recruiter's own: never replaced unasked (as Terms does)
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = panel.current;
    if (taken && el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [taken]);
  const saved = useQuery(benefitsQuery(companyId));
  // The form opens with the benefits as saved since Bola's reading was handed over, never an older copy:
  // a colleague's save meanwhile is what the form starts from (and its version what Save checks).
  const fresh = useSavedSince(fill ? offeredAt(companyId) : 0, saved);
  const data = saved.data, rows = useBenefitRows(data);
  if (!data || !rows) {
    return <section className="panel" aria-label="Benefits"><h3>Benefits &amp; pre-offer process</h3><ErrorMessage error={saved.error} /></section>;
  }
  const { benefits, steps } = rows;
  const canEdit = permissions.includes("companies:update");
  const ready = fill && fill !== taken && canEdit && fresh ? fill : undefined;
  const take = (r: Reading) => { setTaken(r); setEditing(true); setTyped(false); };
  if (ready && !(editing && typed)) take(ready);
  const bola = taken ? fillFrom(taken, data.grades, benefits, steps) : null;
  const done = benefits.filter((r) => filled(r.item)).length;
  const get = (format: keyof typeof TYPES) => {
    setDownloadError(null);
    downloadFrom(`/v1/companies/${companyId}/benefits/file?format=${format}`, `${companyName} - Benefits.${format}`, TYPES[format])
      .catch((e: unknown) => { setDownloadError(e); });
  };
  // A reading that still waits behind the recruiter's own changes opens next.
  const close = () => {
    setEditing(false); setTaken(null); setTyped(false);
    if (fill === taken) clearFill(companyId);
    void queryClient.invalidateQueries({ queryKey: companyBenefitsKey(companyId) });
  };

  return (
    <section ref={panel} className="panel benefits" aria-label="Benefits">
      <div className="row spread">
        <div>
          <h3>Benefits &amp; pre-offer process</h3>
          <p className="muted small">
            {data.version === 0 ? "Nothing recorded yet." : `${String(done)} of ${String(benefits.length)} benefits recorded · saved ${data.updatedAt ? formatWhen(data.updatedAt) : ""}`}
          </p>
        </div>
        {!editing && (
          <div className="row">
            {data.version > 0 && <>
              <IconButton label="Download as Word" icon={<WordDownloadIcon />} className="icon-outline" onClick={() => { get("docx"); }} />
              <IconButton label="Download as PDF" icon={<PdfDownloadIcon />} className="icon-outline" onClick={() => { get("pdf"); }} /></>}
            {permissions.includes("settings:manage") && <a className="doc-btn" href="#/settings/lists#benefits-template"><EditIcon /> Edit template</a>}
            {canEdit && <IconButton label={data.version === 0 ? "Fill in" : "Edit"} tip={data.version === 0 ? "Fill in benefits" : "Edit benefits"}
              icon={data.version === 0 ? <PlusIcon /> : <EditIcon />} className="icon-outline" onClick={() => { setEditing(true); }} />}
          </div>
        )}
      </div>
      <ErrorMessage error={downloadError} />
      {ready && editing && typed && (
        <p className="bola-fill-note waits" role="status">Bola has read the benefits you gave it. You have changes in this form that are not saved.{" "}
          <button type="button" className="link" onClick={() => { take(ready); }}>Fill in what Bola read instead</button></p>
      )}
      {editing ? (
        <BenefitsForm key={taken?.id ?? "own"} companyId={companyId} version={data.version} grades={bola?.grades ?? data.grades}
          benefits={bola?.benefits ?? benefits} steps={bola?.steps ?? steps} marks={bola?.marks}
          onTyped={() => { setTyped(true); }} onDone={close} />
      ) : (
        <BenefitsView grades={data.grades} benefits={benefits} steps={steps} empty={data.version === 0} />
      )}
      <CompanyDocuments companyId={companyId} companyName={companyName} section="benefits" permissions={permissions} />
    </section>
  );
}

function BenefitsForm({ companyId, version: savedVersion, grades: savedGrades, benefits, steps, marks, onTyped, onDone }: {
  companyId: string; version: number; grades: string[]; benefits: Row<Benefit>[]; steps: Row<Step>[]; marks?: Marks; onTyped: () => void; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [grades, setGrades] = useState(savedGrades);
  const [newGrade, setNewGrade] = useState("");
  const [version] = useState(savedVersion); // the version the rows below were filled from: what Save checks
  const [b, setB] = useState(benefits.map((r) => ({
    ...r.item, value: r.item.value ?? "", remarks: r.item.remarks ?? "",
    differs: (r.item.byGrade ?? []).length > 0,
    perGrade: Object.fromEntries((r.item.byGrade ?? []).map((x) => [x.grade, x.value])),
  })));
  // The grade typed (if any) joins the grades: on Enter, on leaving the box, or on Save.
  const withTyped = () => {
    const g = newGrade.trim().replace(/\s+/g, " ");
    return g && !grades.some((x) => x.toLowerCase() === g.toLowerCase()) && grades.length < 12 ? [...grades, g] : grades;
  };
  const addGrade = () => { setGrades(withTyped()); setNewGrade(""); };
  // The values being filled in: all grades', or one grade's own.
  const [forGrade, setForGrade] = useState<string | null>(null);
  const shownGrade = forGrade !== null && grades.includes(forGrade) ? forGrade : null;
  const [s, setS] = useState(steps.map((r) => ({ ...r.item, remarks: r.item.remarks ?? "" })));
  const save = useMutation({
    mutationFn: async (grades: string[]) => unwrap(await api.PUT("/v1/companies/{companyId}/benefits", {
      params: { path: { companyId } },
      body: {
        version,
        grades,
        benefits: b.map((x) => {
          const byGrade = x.differs && grades.length > 0
            ? grades.map((g) => ({ grade: g, value: (x.perGrade[g] ?? "").trim() })).filter((v) => v.value !== "") : [];
          return { key: x.key, label: x.label, value: byGrade.length > 0 ? null : textOrNull(x.value), remarks: textOrNull(x.remarks), byGrade };
        }),
        preOffer: s.map((x) => ({ key: x.key, label: x.label, applies: x.applies, remarks: textOrNull(x.remarks) })),
      },
    })),
    onSuccess: (now) => { queryClient.setQueryData(companyBenefitsKey(companyId), now); onDone(); }, // what opens next starts from it
  });
  const filledIn = Object.values(marks ?? {}).filter((m) => !m.kept).length;
  const setBenefit = (i: number, change: Partial<(typeof b)[number]>) => { onTyped(); setB(b.map((x, j) => (j === i ? { ...x, ...change } : x))); };
  const setStep = (i: number, change: Partial<(typeof s)[number]>) => { onTyped(); setS(s.map((x, j) => (j === i ? { ...x, ...change } : x))); };
  return (
    <form aria-label="Benefits form" onSubmit={(e) => { e.preventDefault(); const gs = withTyped(); setGrades(gs); setNewGrade(""); save.mutate(gs); }}>
      {marks && <p className="bola-fill-note" role="status">
        {filledIn === 0 ? "Bola found nothing new to fill in." : `Bola filled in ${filledIn === 1 ? "1 field" : `${String(filledIn)} fields`} from what you gave it, marked below. Check them, then Save.`}</p>}
      <div className="grade-editor" role="group" aria-label="The client's grades">
        <span className="muted small">Grades, if benefits differ by grade</span>
        {grades.map((g) => (
          <span key={g} className="grade-chip">{g}
            <button type="button" className="link" aria-label={`Remove ${g}`} onClick={() => { onTyped(); setGrades(grades.filter((x) => x !== g)); }}>×</button></span>
        ))}
        <input aria-label="New grade" placeholder="+ Grade" value={newGrade} maxLength={60} onChange={(e) => { onTyped(); setNewGrade(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addGrade(); } }} onBlur={addGrade} />
      </div>
      <div className="row spread">
        <h4>Benefits</h4>
        {grades.length > 0 && (
          <span className="row grade-for"><span className="muted small">Values for</span>
            <span className="segmented" role="radiogroup" aria-label="Values for">
              {[null, ...grades].map((g) => (
                <button key={g ?? ""} type="button" role="radio" aria-checked={shownGrade === g} className={shownGrade === g ? "on" : undefined}
                  onClick={() => { setForGrade(g); }}>{g ?? "All grades"}</button>
              ))}
            </span></span>
        )}
      </div>
      <div className="benefit-grid" role="group" aria-label="Benefits">
        <span className="benefit-head">Item</span><span className="benefit-head">Value</span><span className="benefit-head">Remarks or clauses</span>
        {b.map((x, i) => (
          <BenefitLine key={x.key} label={x.label} hint={benefits[i]?.hint ?? ""}>
            <Marked mark={marks?.[`b:${x.key}:value`]} label={`${x.label}: value`}><span className="benefit-value-edit">
              {shownGrade !== null ? <GradeValue grade={shownGrade} label={x.label} value={x.differs ? x.perGrade[shownGrade] ?? "" : x.value} differs={x.differs}
                onChange={(v) => {
                  // A grade's own value: the others keep what all grades had.
                  const perGrade = x.differs ? x.perGrade : Object.fromEntries(grades.map((g) => [g, x.value]));
                  setBenefit(i, { differs: true, perGrade: { ...perGrade, [shownGrade]: v } });
                }} /> : x.differs && grades.length > 0
                ? grades.map((g) => (
                  <label key={g} className="grade-input"><i>{g}</i>
                    <textarea aria-label={`${x.label}: ${g}`} rows={1} value={x.perGrade[g] ?? ""} maxLength={VALUE_MAX}
                      onChange={(e) => { setBenefit(i, { perGrade: { ...x.perGrade, [g]: e.target.value } }); }} /></label>
                ))
                : <textarea aria-label={`${x.label}: value`} rows={1} value={x.value} maxLength={VALUE_MAX} onChange={(e) => { setBenefit(i, { value: e.target.value }); }} />}
              {grades.length > 0 && shownGrade === null && <button type="button" className="link small" aria-pressed={x.differs} onClick={() => { setBenefit(i, { differs: !x.differs }); }}>
                {x.differs ? "Same for all grades" : "Differs by grade"}</button>}
            </span></Marked>
            <Marked mark={markNow(marks?.[`b:${x.key}:remarks`], x.remarks)} label={`${x.label}: remarks`} onDrop={() => { setBenefit(i, { remarks: "" }); }}>
              <textarea aria-label={`${x.label}: remarks`} rows={1} value={x.remarks} maxLength={REMARKS_MAX} onChange={(e) => { setBenefit(i, { remarks: e.target.value }); }} /></Marked>
          </BenefitLine>
        ))}
      </div>
      <h4>Pre-offer process</h4>
      <div className="benefit-grid steps" role="group" aria-label="Pre-offer process">
        <span className="benefit-head">Item</span><span className="benefit-head">Applies</span><span className="benefit-head">Remarks</span>
        {s.map((x, i) => (
          <BenefitLine key={x.key} label={x.label} hint={steps[i]?.hint ?? ""}>
            <Marked mark={marks?.[`p:${x.key}:applies`]} label={`${x.label}: applies`}><span className="segmented" role="radiogroup" aria-label={`${x.label}: applies`}>
              {APPLIES.map((o) => (
                <button key={o.label} type="button" role="radio" aria-checked={x.applies === o.value} className={x.applies === o.value ? "on" : undefined}
                  onClick={() => { setStep(i, { applies: o.value }); }}>{o.label}</button>
              ))}
            </span></Marked>
            <Marked mark={markNow(marks?.[`p:${x.key}:remarks`], x.remarks)} label={`${x.label}: remarks`} onDrop={() => { setStep(i, { remarks: "" }); }}>
              <textarea aria-label={`${x.label}: remarks`} rows={1} value={x.remarks} maxLength={2000} onChange={(e) => { setStep(i, { remarks: e.target.value }); }} /></Marked>
          </BenefitLine>
        ))}
      </div>
      <div className="row">
        <button type="submit" disabled={save.isPending}>Save</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <ErrorMessage error={save.error} />
    </form>
  );
}

/** One grade's value for a benefit (the value for all grades until changed). */
function GradeValue({ grade, label, value, differs, onChange }: {
  grade: string; label: string; value: string; differs: boolean; onChange: (value: string) => void;
}) {
  return (
    <>
      <label className="grade-input"><i>{grade}</i>
        <textarea aria-label={`${label}: ${grade}`} rows={1} value={value} maxLength={VALUE_MAX} placeholder={differs ? `Not for ${grade}` : undefined}
          onChange={(e) => { onChange(e.target.value); }} /></label>
      <small className="muted">{differs ? `${grade}'s own value` : "Same for all grades: type to give this grade its own"}</small>
    </>
  );
}

function BenefitLine({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <>
      <span className="benefit-item">{label}{hint && <small className="muted">{hint}</small>}</span>
      {children}
    </>
  );
}

// What Bola read of a client's benefits (1.249.0) or its terms of business
// (1.270.0), in the chat: what it found, what to check, and "Review and
// save", which opens the company's form filled in. Nothing is saved until the
// recruiter presses Save there.
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { keepCompanyDocument } from "../../api/files";
import { goTo } from "../../leaveGuard";
import { AiError } from "../AiError";
import { companyDocumentsKey } from "../CompanyDocuments";
import { anyTerms, foundTerms, readWords } from "../termsFill";
import { useFieldSettings } from "../useFieldSettings";
import { useReading } from "../useReading";
import type { Company } from "./benefitsCompany";
import { foundWords, type Kind, KIND_NAME } from "./benefitsIntent";
import { offerFill, offerTerms } from "./bolaFill";
import { ReadingLists } from "./ReadingLists";

export const readingKey = (companyId: string, kind: Kind, id: string) => ["company", companyId, `${kind}-reading`, id] as const;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** onReviewed: the company's form is opening behind the chat. */
type Props = { company: Company; readingId: string; file?: File; permissions: Permission[]; onReviewed: () => void };

export function BolaReadingAnswer({ kind, ...props }: Props & { kind: Kind }) {
  return kind === "terms" ? <TermsAnswer {...props} /> : <BenefitsAnswer {...props} />;
}

function BenefitsAnswer(props: Props) {
  const { company, readingId } = props;
  const fs = useFieldSettings();
  const read = useReading(readingKey(company.id, "benefits", readingId),
    async () => unwrap(await api.GET("/v1/companies/{companyId}/benefits/readings/{readingId}", { params: { path: { companyId: company.id, readingId } } })));
  const r = read.reading;
  if (r?.status !== "done") return <NotRead read={read} kind="benefits" />;
  const filled = [...r.benefits.map((b) => fs.label("company_benefits", b.key)), ...r.preOffer.map((s) => fs.label("pre_offer_process", s.key))];
  return (
    <Answer {...props} kind="benefits" found={foundWords(r, company.name)} onReview={r.found > 0 ? () => { offerFill(r); } : undefined}>
      {filled.length > 0 && <p className="small">{filled.join(" · ")}</p>}
      {r.grades.length > 0 && <p className="small muted">Grades: {r.grades.join(" · ")}</p>}
      <ReadingLists checkThese={r.checkThese} notPlaced={r.notPlaced} />
    </Answer>
  );
}

function TermsAnswer(props: Props) {
  const { company, readingId } = props;
  const read = useReading(readingKey(company.id, "terms", readingId),
    async () => unwrap(await api.GET("/v1/companies/{companyId}/terms/readings/{readingId}", { params: { path: { companyId: company.id, readingId } } })));
  const r = read.reading;
  if (r?.status !== "done") return <NotRead read={read} kind="terms" />;
  return (
    <Answer {...props} kind="terms" found={foundTerms(r, company.name)} onReview={anyTerms(r) ? () => { offerTerms(r); } : undefined}>
      {anyTerms(r) && <ul className="small bola-terms">{readWords(r).map((line, i) => <li key={i}>{line}</li>)}</ul>}
      <ReadingLists checkThese={r.checkThese} notPlaced={[]} />
    </Answer>
  );
}

function NotRead({ read, kind }: { read: { reading?: { error: string | null }; error: unknown; waiting: boolean; gaveUp: boolean }; kind: Kind }) {
  if (read.error) return <p className="warning">{messageOf(read.error)}</p>;
  if (read.gaveUp) return <p className="warning">Bola has been reading these {KIND_NAME[kind]} for fifteen minutes and has not finished, so it has stopped waiting. Paste or drop them again to try once more.</p>;
  if (read.waiting) return <p className="bola-typing" role="status"><span className="visually-hidden">Reading…</span><i /><i /><i /></p>;
  return <p className="warning">Bola could not read these {KIND_NAME[kind]}: <AiError text={read.reading?.error ?? null} /></p>;
}

/** onReview: hands what was read to the company's form; none when nothing was found. */
function Answer({ kind, company, file, permissions, onReviewed, found, onReview, children }: Props & { kind: Kind; found: string; onReview?: () => void; children: ReactNode }) {
  const client = useQueryClient();
  const [kept, setKept] = useState<string | null>(null); // "keeping", "kept" or why not
  const canSave = permissions.includes("companies:update");
  const keep = () => {
    if (!file) return;
    setKept("keeping");
    keepCompanyDocument(company.id, kind, file)
      .then(() => { setKept("kept"); void client.invalidateQueries({ queryKey: companyDocumentsKey(company.id) }); })
      .catch((e: unknown) => { setKept(messageOf(e)); });
  };
  return (
    <div className="bola-benefits">
      <p><strong>{found}</strong></p>
      {children}
      <div className="row">
        {canSave && onReview && <button type="button" onClick={() => { onReview(); if (goTo(`#/companies/${company.id}`)) onReviewed(); }}>Review and save</button>}
        {canSave && file && kept !== "kept" && (
          <button type="button" className="secondary" disabled={kept === "keeping"} onClick={keep}>{kept === "keeping" ? "Keeping…" : "Also keep the file"}</button>
        )}
      </div>
      {!canSave && <p className="small muted">You can see what Bola read, but saving a client&apos;s {KIND_NAME[kind]} needs permission to edit companies.</p>}
      {kept === "kept" && <p className="small" role="status">Kept with {company.name}&apos;s {kind} documents.</p>}
      {kept && kept !== "kept" && kept !== "keeping" && <p className="warning">{kept}</p>}
    </div>
  );
}

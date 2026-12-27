import { SimilarCompanies } from "../components/SimilarRecords";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { EditIcon, IconActions, IconButton, IconSeparator, TrashIcon } from "../components/ActionIcons";
import { DeleteRecord } from "../components/DeleteRecord";
import { FindHR } from "../components/FindHR";

import { api, type Permission, unwrap } from "../api/client";
import { IndustrySummary } from "../components/IndustryPicker";
import { companiesKey, companyKey } from "../api/keys";
import { keepSaved } from "../api/keepSaved";
import { Owner } from "../components/Owner";
import { CompanyAutofill } from "../components/CompanyAutofill";
import { CompanyBanner } from "../components/CompanyBanner";
import { CompanyDocuments } from "../components/CompanyDocuments";
import { CompanyBenefits } from "../components/CompanyBenefits";
import { CompanyTerms } from "../components/CompanyTerms";
import { CompanyContacts } from "../components/CompanyContacts";
import { CompanyForm } from "../components/CompanyForm";
import { CompanyJobs } from "../components/CompanyJobs";
import { ErrorMessage } from "../components/ErrorMessage";
import { useTabName } from "../components/openRecords";
import { AiFillingNote, useAiFilling } from "../components/AiFilling";
import { type Section, SectionTabs } from "../components/SectionTabs";
import { Timeline } from "../components/Timeline";
import { hashParam } from "../hashQuery";
import { useBenefitsFill, useTermsFill } from "../components/bola/bolaFill";
import { useRememberedSection } from "../components/rememberedSection";

type Tab = "details" | "terms" | "jobs" | "contacts" | "find-hr" | "activity";
/** Those an address opens (?tab=contacts). */
const FROM_ADDRESS: readonly Tab[] = ["jobs", "contacts", "activity"];

/**
 * One company, laid out like a candidate: its card (where it is based, size,
 * website, LinkedIn, fee, billing) and tabs for the rest, each fact shown once.
 * Render it with key={id} so edit state never carries over.
 */
export function CompanyDetail({ id, permissions }: { id: string; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  // The section the address names (the bell's "mentioned you", the list's row actions); else the one last open on it (1.204.0).
  const [active, setActive] = useRememberedSection<Tab>(`company:${id}`, FROM_ADDRESS.find((t) => t === hashParam("tab")) ?? null, "details");
  // Bola's "Review and save" (1.249.0): the benefits or terms it read open in the Terms & benefits section.
  const bolaFill = useBenefitsFill(id), termsFill = useTermsFill(id);
  useEffect(() => { if (bolaFill ?? termsFill) setActive("terms"); }, [bolaFill, termsFill, setActive]);
  const company = useQuery({
    queryKey: companyKey(id),
    queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } })),
    // While the AI picks a new company's industry, it is read again: the
    // industry shows, and an edit starts from the version with it.
    refetchInterval: (q) => (q.state.data?.industryPending ? 3000 : false),
  });
  useTabName(`#/companies/${id}`, company.data?.name); // its tab, by the company's name
  // The AI picking a new company's industry saves it: editing waits for it (1.176.1), or edits anyway (1.176.2).
  const filling = useAiFilling(company.data?.industryPending === true);
  const c = company.data;
  if (!c) return company.error ? <ErrorMessage error={company.error} /> : <p className="muted">Loading…</p>;
  const mayEdit = permissions.includes("companies:update");
  const canEdit = mayEdit && !filling.locked;

  const sections: Section<Tab>[] = [
    { id: "details", label: "Details", content: <>
      {editing ? (
        <CompanyForm company={c} onDone={() => { setEditing(false); }} />
      ) : (
        <section className="panel candidate-profile" aria-label="Company details">
          <dl>
            <dt>Industries</dt><dd>{c.industryPending && !c.industrySelections?.ids.length
              ? <span className="muted" role="status">The AI is picking the industry…</span>
              : <IndustrySummary value={c.industrySelections} legacy={c.industry} />}</dd>
            <dt>Phone</dt><dd>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : "—"}</dd>
            <dt>Address</dt><dd className="pre">{c.address ?? "—"}</dd>
            <dt>Registration no.</dt><dd>{c.registrationNumber ?? "—"}</dd>
            <dt>About</dt><dd className="pre">{c.about ?? "—"}</dd>
          </dl>
        </section>
      )}
      {canEdit && !editing && <CompanyAutofill companyId={c.id} website={c.website} />}
    </> },
    { id: "terms", label: "Terms & benefits", content: <>
      <CompanyTerms companyId={c.id} companyName={c.name} permissions={permissions} />
      <CompanyBenefits companyId={c.id} companyName={c.name} permissions={permissions} />
      <section className="panel" aria-label="Files of this company">
        <h3>Other files</h3>
        <p className="muted small">What is neither its terms nor its benefits: a company profile, a rate card, what came from JobAdder.</p>
        <CompanyDocuments companyId={c.id} section="other" permissions={permissions} />
      </section>
    </> },
    { id: "jobs", label: "Jobs", content: <CompanyJobs company={c} canCreate={permissions.includes("jobs:create")} /> },
    { id: "contacts", label: "Contacts", content:
      <CompanyContacts company={c} canCreate={permissions.includes("contacts:create")} canEmail={permissions.includes("emails:send")}
        canCheck={permissions.includes("contacts:update")} /> },
    { id: "find-hr", label: "Find HR", content: <FindHR company={c} canCreate={permissions.includes("contacts:create")} canUseApollo={permissions.includes("contacts.apollo:use")}
      canSavePage={canEdit && !editing} /> },
    { id: "activity", label: "Activity", content: <Timeline subjectType="company" subjectId={c.id} permissions={permissions} /> },
  ];

  return (
    <main className="roomy">
      <a href="#/companies">← Companies</a>
      {company.error && (
        <ErrorMessage error={company.error}>
          <p className="muted">Showing the version loaded earlier.</p>
        </ErrorMessage>
      )}
      <div className="row spread">
        {/* Not while the form is open: the change would make its save stale. */}
        <span className="row muted">{c.importedFrom && <span className="pill" title="Made by the JobAdder import">From JobAdder</span>}<Owner what="company" ownerId={c.ownerId} ownerName={c.ownerName} canChange={canEdit && !editing}
          save={async (ownerId) => {
            const saved = unwrap(await api.PUT("/v1/companies/{companyId}/owner", { params: { path: { companyId: c.id } }, body: { ownerId } }));
            await keepSaved(queryClient, companyKey(id), saved);
            await queryClient.invalidateQueries({ queryKey: companiesKey });
          }} /></span>
        {(mayEdit || permissions.includes("bin:manage")) && !editing && (
          <IconActions label="Company actions">
            {mayEdit && <IconButton label="Edit company" icon={<EditIcon />} disabled={filling.locked}
              tip={filling.locked ? "The AI is picking the industry: edit once it is done" : "Edit company"}
              onClick={() => { setEditing(true); setActive("details"); }} />}
            {permissions.includes("bin:manage") && <>{mayEdit && <IconSeparator />}<DeleteRecord kind="company" id={c.id} icon={<TrashIcon />} /></>}
          </IconActions>
        )}
      </div>
      {mayEdit && filling.locked && <AiFillingNote doing="The AI is picking this company's industry." onEditAnyway={filling.editAnyway} />}
      {/* While the edit form is open the card is read-only: a change there would make the form's save stale. */}
      <CompanyBanner company={c} canEdit={canEdit && !editing} permissions={permissions} />
      <SimilarCompanies company={c} canMerge={permissions.includes("companies:merge")} />
      <SectionTabs name="company" label="Company sections" sections={sections} active={active} onChange={setActive} />
    </main>
  );
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { fieldSettingsKey, policiesKey } from "../api/keys";
import { type Availability, WORK_STATUS_CHOICES } from "../components/candidateLook";
import { CareersAddress } from "../components/CareersAddress";
import { ChoiceButtons } from "../components/ChoiceButtons";
import { SalaryCalculationSettings } from "../components/SalaryCalculationSettings";
import { ErrorMessage } from "../components/ErrorMessage";
import { useSettingsAnchor } from "../components/useSettingsAnchor";
import { fieldErrors } from "../components/forms";
import { keysOf } from "../labels";
import { ListEditor } from "./ListEditor";

/** General settings: the agency's name and the mandatory fields. */
export function Settings() {
  const settings = useFieldSettingsQuery();
  return (
    <main>
      <h2>General</h2>
      <ErrorMessage error={settings.error} />
      <AgencyName />
      <CareersAddress />
      <NewCandidateStatus />
      {settings.data && <MandatoryFields fields={settings.data.mandatory} />}
    </main>
  );
}

/** Salary settings: who sees salary in emails, and how a package becomes the salary in emails. */
export function SalarySettings() {
  return (
    <main>
      <h2>Salary</h2>
      <Policies />
      <SalaryCalculationSettings />
    </main>
  );
}

/** The dropdowns' options, company categories, contact roles and the benefits template. */
export function ListSettings() {
  const settings = useFieldSettingsQuery();
  const lists = settings.data?.lists ?? [];
  return (
    <main>
      <h2>Dropdowns &amp; categories</h2>
      <ErrorMessage error={settings.error} />
      {settings.data && (
        <div className="panel settings-list-panel">
          <SettingsPart id="dropdowns" label="Dropdowns">
            {lists.filter((l) => !l.hints && !l.colors && l.name !== "industry" && !CLAIM_LISTS.includes(l.name)).map((l) => <ListEditor key={l.name} list={l} />)}
          </SettingsPart>
          <SettingsPart id="company-categories" label="Company categories">
            {lists.filter((l) => l.name === "company_category").map((l) => <ListEditor key={l.name} list={l} />)}
          </SettingsPart>
          <SettingsPart id="contact-roles" label="Contact roles">
            {lists.filter((l) => l.name === "contact_role").map((l) => <ListEditor key={l.name} list={l} />)}
          </SettingsPart>
          <SettingsPart id="benefits-template" label="Company benefits template">
            {lists.filter((l) => l.hints).map((l) => <ListEditor key={l.name} list={l} />)}
          </SettingsPart>
          <SettingsPart id="claims" label="Expense claims">
            {lists.filter((l) => CLAIM_LISTS.includes(l.name)).map((l) => <ListEditor key={l.name} list={l} />)}
          </SettingsPart>
        </div>
      )}
    </main>
  );
}

/** Keep editors mounted so folding a section preserves unsaved work. */
function SettingsPart({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const target = useSettingsAnchor(id);
  return (
    <details className="settings-part" id={id} ref={target} tabIndex={-1}>
      <summary>{label}</summary>
      {children}
    </details>
  );
}

/** The expense claims' dropdowns, in their own part of the page. */
const CLAIM_LISTS: Schemas["FieldListName"][] = ["claim_receipt_type", "claim_type"];

const useFieldSettingsQuery = () => useQuery({ queryKey: fieldSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/settings/fields")) });

const SALARY_CHOICES: Record<Schemas["EmailSalaryVisibility"], string> = {
  salary_roles: "Only roles that may see salaries (recommended)",
  everyone: "Everyone who may read emails",
};

/** The agency's name: on formatted CVs and their file names ("Hyppies CV - Siti Aisyah.docx"). */
function AgencyName() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const [name, setName] = useState<string | null>(null);
  const current = name ?? me.data?.tenant.name ?? "";
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/agency", { body: { name: current } })),
    onSuccess: async () => { setName(null); await queryClient.invalidateQueries({ queryKey: ["me"] }); },
  });
  const errors = fieldErrors(save.error);
  const example = current.trim() ? `${current.trim()} CV - Siti Aisyah.docx` : "CV - Siti Aisyah.docx";
  return (
    <section className="panel" aria-label="Agency">
      <h3>Agency</h3>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <label className="field">Agency name
          <input required value={current} maxLength={200} onChange={(e) => { setName(e.target.value); }} />
        </label>
        {errors.name && <small className="error">{errors.name}</small>}
        <p className="muted small">On formatted CVs and their file names, e.g. “{example}”, and on the careers page.</p>
        {/* Save under what it saves, as in every part of Settings. */}
        <div className="row">
          <button type="submit" disabled={save.isPending || name === null}>Save</button>
          {save.isSuccess && <span role="status" className="muted">Saved.</span>}
        </div>
      </form>
      <ErrorMessage error={me.error ?? (errors.name ? null : save.error)} />
    </section>
  );
}

/** Who sees a sent email that shows salary. */
function Policies() {
  const target = useSettingsAnchor("salary-in-emails");
  const queryClient = useQueryClient();
  const policies = useQuery({ queryKey: policiesKey, queryFn: async () => unwrap(await api.GET("/v1/settings/policies")) });
  const save = useMutation({
    mutationFn: async (v: Schemas["EmailSalaryVisibility"]) => unwrap(await api.PUT("/v1/settings/policies", { body: { emailSalaryVisibility: v } })),
    onSuccess: (p) => { queryClient.setQueryData(policiesKey, p); },
  });
  return (
    <section className="panel" aria-label="Salary in emails" id="salary-in-emails" ref={target} tabIndex={-1}>
      <h3>Salary in emails</h3>
      <p className="muted">Who sees sent emails that show salary?</p>
      <ErrorMessage error={policies.error ?? save.error} />
      {policies.data && (
        <select aria-label="Who sees emails that show salary" value={policies.data.emailSalaryVisibility} disabled={save.isPending}
          onChange={(e) => { save.mutate(e.target.value as Schemas["EmailSalaryVisibility"]); }}>
          {keysOf(SALARY_CHOICES).map((k) => <option key={k} value={k}>{SALARY_CHOICES[k]}</option>)}
        </select>
      )}
      {save.isSuccess && <span role="status" className="muted"> Saved: emails sent from now on follow it.</span>}
    </section>
  );
}

/** The work status every new candidate starts with when the upload, import or application gives none. */
function NewCandidateStatus() {
  const target = useSettingsAnchor("new-candidates");
  const queryClient = useQueryClient();
  const policies = useQuery({ queryKey: policiesKey, queryFn: async () => unwrap(await api.GET("/v1/settings/policies")) });
  const save = useMutation({
    mutationFn: async (status: Availability | null) => {
      // Who sees salary in emails goes along unchanged: as it is now, not as this page last saw it.
      const now = unwrap(await api.GET("/v1/settings/policies"));
      return unwrap(await api.PUT("/v1/settings/policies", { body: { emailSalaryVisibility: now.emailSalaryVisibility, newCandidateAvailability: status } }));
    },
    onSuccess: (p) => { queryClient.setQueryData(policiesKey, p); },
  });
  const current = policies.data?.newCandidateAvailability ?? null;
  return (
    <section className="panel" aria-label="New candidates" id="new-candidates" ref={target} tabIndex={-1}>
      <h3>New candidates</h3>
      <p className="muted">Work status for every candidate uploaded or imported from now on. Candidates already in HyPlug keep theirs.</p>
      <ErrorMessage error={policies.error ?? save.error} />
      {policies.data && (
        <ChoiceButtons label="Work status new candidates start with" hideLabel choices={WORK_STATUS_CHOICES} value={current ?? ""} disabled={save.isPending}
          onChange={(k) => { save.mutate((k || null) as Availability | null); }} />
      )}
      {save.isSuccess && <span role="status" className="muted">Saved: new candidates start as {WORK_STATUS_CHOICES.find((c) => c.key === (current ?? ""))?.label}.</span>}
    </section>
  );
}

function MandatoryFields({ fields }: { fields: Schemas["MandatoryField"][] }) {
  const target = useSettingsAnchor("mandatory-fields");
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState(() => Object.fromEntries(fields.map((f) => [`${f.form}/${f.field}`, f.mandatory])));
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PUT("/v1/settings/fields/mandatory", {
      body: { fields: fields.map((f) => ({ form: f.form, field: f.field, mandatory: chosen[`${f.form}/${f.field}`] ?? false })) },
    })),
    onSuccess: (data) => { queryClient.setQueryData(fieldSettingsKey, data); },
  });
  const group = (form: Schemas["FieldForm"], title: string) => (
    <fieldset>
      <legend>{title}</legend>
      {fields.filter((f) => f.form === form).map((f) => {
        const key = `${f.form}/${f.field}`;
        return (
          <label key={key} className="check">
            <input type="checkbox" checked={chosen[key] ?? false} disabled={f.alwaysRequired}
              onChange={(e) => { setChosen({ ...chosen, [key]: e.target.checked }); }} />
            {f.label}{f.alwaysRequired && <span className="muted"> (always)</span>}
          </label>
        );
      })}
    </fieldset>
  );
  return (
    <section className="panel" aria-label="Mandatory fields" id="mandatory-fields" ref={target} tabIndex={-1}>
      <h3>Mandatory fields</h3>
      <div className="mandatory-groups">{group("candidate", "Candidates")}{group("job", "Jobs")}{group("contact", "Contacts")}{group("company", "Companies")}</div>
      <div className="row">
        <button type="button" className="primary" disabled={save.isPending} onClick={() => { save.mutate(); }}>Save</button>
        {save.isSuccess && <span className="muted" role="status">Saved.</span>}
      </div>
      <ErrorMessage error={save.error} />
    </section>
  );
}

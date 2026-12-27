import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type InputHTMLAttributes, useEffect, useRef, useState } from "react";

import { api, type Contact, type JobOrder, unwrap } from "../api/client";
import { applicationsKey, contactsKey, jobKey, jobsKey } from "../api/keys";
import { JOB_STATUS, keysOf } from "../labels";
import { labelFor, useFieldSettings } from "./useFieldSettings";
import { CompanyPicker, type PickedCompany } from "./CompanyPicker";
import { withCountry } from "./CountryTag";
import { Field } from "./Field";
import { CountryOptions, useFavourites } from "./favourites";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { JdDrop } from "./JdDrop";
import { JobQuickAdd, type QuickAdd } from "./JobQuickAdd";
import { useCan } from "./useCan";
import { usePutOnJob } from "./usePutOnJob";
import { companyKey, fillFromJd, formFromJob, formFromLead, JOB_PATHS, type JdFilled, jobFields, type JobFormState, jobProblems, todayLocal } from "./jobFormState";
import type { LeadDraft } from "./jdHandover";
import { SaveError } from "./SaveError";
import { keepSaved } from "../api/keepSaved";

/**
 * Add a job (job = null, optionally at `company`) or edit one. Edits save
 * with the version they were opened with. The salary budget is separate.
 */
export function JobForm({ job, company = null, jdFile = null, lead = null, onDone, onSaved }: {
  job: JobOrder | null;
  company?: PickedCompany | null;
  /** A job description to read at once (from an email's attachment); another given later is read into the form as one dropped on it. */
  jdFile?: File | null;
  /** A job lead to make the job from (1.188.0): the form starts filled in from it, and the job added is linked to it. */
  lead?: LeadDraft | null;
  onDone: () => void;
  onSaved?: (job: JobOrder) => void;
}) {
  const queryClient = useQueryClient();
  const [opened] = useState(() => ({ id: job?.id, version: job?.version ?? 0, form: lead && !job ? formFromLead(lead) : formFromJob(job, company) }));
  const [form, setForm] = useState(opened.form);
  const [jdFileId, setJdFileId] = useState<string | null>(null); // the JD the form was filled in from: kept with the new job
  const [jdCompany, setJdCompany] = useState(""); // the company a JD names, when none on record matched it
  // What the last JD filled in, so another JD dropped replaces it (and not what was typed).
  const [jdFilled, setJdFilled] = useState<JdFilled>({});
  const [jdPickedCompany, setJdPickedCompany] = useState<string | null>(null); // the company id a JD chose
  /** The company a JD names, chosen when one on record has that name (Sdn Bhd and the like aside). */
  const jdReads = useRef(0); // which JD read is the latest: an earlier one's company lookup arriving late is ignored
  const pickJdCompany = async (name: string, read: number) => {
    const key = companyKey(name);
    if (!key) return;
    const found = unwrap(await api.GET("/v1/companies", { params: { query: { q: key, limit: 8 } } })).items;
    if (read !== jdReads.current) return;
    const match = found.find((c) => companyKey(c.name) === key);
    if (match) {
      setJdCompany("");
      setForm((f) => (f.company ? f : { ...f, company: { id: match.id, name: match.name }, contactId: "" }));
      setJdPickedCompany(match.id);
    } else setJdCompany(name);
  };
  // A lead naming a company not linked to it: the company on record with that name, when there is one.
  useEffect(() => {
    if (!lead || job || lead.companyId) return;
    const read = ++jdReads.current;
    void pickJdCompany(lead.companyName, read).catch(() => { if (read === jdReads.current) setJdCompany(lead.companyName); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as the form opens with the lead
  const companyId = form.company?.id;
  // A company or hiring contact not in HyPlug yet, added in a dialog above the form (1.201.0).
  const canAddCompany = useCan("companies:create");
  const canAddContact = useCan("contacts:create");
  const [adding, setAdding] = useState<QuickAdd | null>(null);
  const [added, setAdded] = useState<Contact | null>(null); // shown before the contacts list has it
  const pitched = usePutOnJob(opened.id ? undefined : lead?.people); // whom the lead's company was pitched
  const contacts = useQuery({
    queryKey: [...contactsKey, "company", companyId],
    queryFn: async () =>
      unwrap(await api.GET("/v1/contacts", { params: { query: { companyId: companyId ?? "", limit: 100 } } })).items,
    enabled: companyId !== undefined,
  });
  const save = useMutation({
    // What is saved is passed in at the click: the form as shown then, never an earlier render's.
    mutationFn: async ({ form, jdFileId }: { form: JobFormState; jdFileId: string | null }) => {
      const problems = jobProblems(form);
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      const fields = jobFields(form);
      if (!opened.id) {
        const made = unwrap(await api.POST("/v1/jobs", { body: { ...fields, ...(jdFileId ? { jdFileId } : {}), ...(lead ? { jobLeadId: lead.leadId } : {}) } }));
        await pitched.putOn(made.id);
        return made;
      }
      if (sameBody(fields, jobFields(opened.form))) return null; // nothing changed
      return unwrap(await api.PATCH("/v1/jobs/{jobId}", {
        params: { path: { jobId: opened.id } }, body: { ...fields, version: opened.version },
      }));
    },
    onSuccess: (saved) => {
      if (saved) {
        void keepSaved(queryClient, jobKey(saved.id), saved);
        void queryClient.invalidateQueries({ queryKey: jobsKey });
        if (opened.id) void queryClient.invalidateQueries({ queryKey: applicationsKey }); // they carry their job's status and title (the board)
        if (lead && !opened.id) void queryClient.invalidateQueries({ queryKey: ["job-leads"] }); // the lead shows its job, as a client
        onSaved?.(saved);
      }
      onDone();
    },
  });
  const errors = fieldErrors(save.error);
  const fs = useFieldSettings();
  const favs = useFavourites();
  const req = (label: string, field: string) => labelFor(label, fs.mandatory("job", field));
  const set = <K extends keyof JobFormState>(key: K, value: JobFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };
  const text = (key: "title" | "location" | "openings", label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} error={errors[JOB_PATHS[key]]}>
      <input value={form[key]} onChange={(e) => { set(key, e.target.value); }} {...extra} />
    </Field>
  );

  return (
    <form
      className="panel form-grid"
      aria-label={opened.id ? "Edit job" : "Add job"}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ form, jdFileId });
      }}
    >
      {lead && !opened.id && (
        <p className="full form-note" role="note">
          From the lead <strong>{lead.title}</strong> at {lead.companyName}: check what it filled in. Adding the job links it to the lead and marks the lead as became a client.
        </p>
      )}
      {pitched.field}
      {!opened.id && (
        <div className="full">
          <JdDrop start={jdFile} readText="Check it, then add the job: the file is kept with it." onRead={(d, _name, id) => {
            const read = ++jdReads.current;
            // A company the last JD chose gives way to this JD's (kept, with its contact, when it names the same one); one chosen by hand stays.
            const companyFromJd = form.company !== null && form.company.id === jdPickedCompany;
            const sameCompany = companyFromJd && !!d.companyName && companyKey(d.companyName) === companyKey(form.company?.name ?? "");
            const replaceCompany = companyFromJd && !sameCompany;
            const filled = fillFromJd(replaceCompany ? { ...form, company: null, contactId: "" } : form, d, jdFilled);
            setForm(filled.form);
            setJdFilled(filled.filled);
            setJdFileId(id);
            setJdCompany("");
            if (replaceCompany) setJdPickedCompany(null);
            if (d.companyName && (!form.company || replaceCompany)) {
              void pickJdCompany(d.companyName, read).catch(() => { if (read === jdReads.current) setJdCompany(d.companyName ?? ""); });
            }
          }} />
        </div>
      )}
      {text("title", req("Job title", "title"))}
      <div>
        <Field label={req("Company", "companyId")} error={errors[JOB_PATHS.company]}>
          <CompanyPicker value={form.company} onChange={(c) => { setForm((f) => ({ ...f, company: c, contactId: "" })); }}
            onAdd={canAddCompany ? (name) => { setAdding({ kind: "company", name }); } : undefined} />
        </Field>
        {jdCompany && !form.company && (
          <p className="small muted" role="status">
            The {lead && !jdFileId ? "lead" : "JD"} names “{jdCompany}”: choose it above, or {canAddCompany
              ? <button type="button" className="link" onClick={() => { setAdding({ kind: "company", name: jdCompany }); }}>add it as a company</button>
              : "add it as a company"}.
          </p>
        )}
      </div>
      <div>
        <Field label={req("Hiring contact", "contactId")} error={errors[JOB_PATHS.contactId]}>
          <select value={form.contactId} disabled={!companyId} onChange={(e) => { set("contactId", e.target.value); }}>
            <option value="">—</option>
            {contactOptions(contacts.data, added, companyId).map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.title ? `, ${c.title}` : ""}</option>)}
          </select>
        </Field>
        {/* A link, not a choice in the dropdown: arrowing through a closed dropdown would open it. */}
        {canAddContact && companyId && <button type="button" className="link picker-add small" onClick={() => { setAdding({ kind: "contact" }); }}>+ Add contact</button>}
      </div>
      <Field label="Status" error={errors[JOB_PATHS.status]}>
        <select value={form.status} onChange={(e) => { set("status", e.target.value as JobFormState["status"]); }}>
          {keysOf(JOB_STATUS).map((s) => <option key={s} value={s}>{JOB_STATUS[s]}</option>)}
        </select>
      </Field>
      {text("location", req("Location", "location"))}
      <Field label="Country" error={errors[JOB_PATHS.country]}>
        <select value={form.country} onChange={(e) => { set("country", e.target.value); }}>
          <option value="">—</option>
          <CountryOptions fav={favs.of("country")} keep={form.country} />
        </select>
      </Field>
      <Field label="Official intake date" error={errors[JOB_PATHS.intakeDate]}>
        <input type="date" value={form.intakeDate} onChange={(e) => { set("intakeDate", e.target.value || todayLocal()); }} />
      </Field>
      <Field label={req("Work type", "workType")} error={errors[JOB_PATHS.workType]}>
        <select value={form.workType} onChange={(e) => { set("workType", e.target.value as JobFormState["workType"]); }}>
          <option value="">—</option>
          {fs.options("work_type", form.workType).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </Field>
      <Field label={req("Where", "workArrangement")} error={errors[JOB_PATHS.workArrangement]}>
        <select value={form.workArrangement} onChange={(e) => { set("workArrangement", e.target.value as JobFormState["workArrangement"]); }}>
          <option value="">—</option>
          {fs.options("work_arrangement", form.workArrangement).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </Field>
      {text("openings", "Openings", { inputMode: "numeric" })}
      <div className="full">
        <Field label={req("Description", "description")} error={errors[JOB_PATHS.description]}>
          <textarea rows={8} value={form.description} onChange={(e) => { set("description", e.target.value); }} />
        </Field>
      </div>

      <div className="row full">
        <button type="submit" disabled={save.isPending}>{opened.id ? "Save" : "Add job"}</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <JobQuickAdd adding={adding} company={form.company} onClose={() => { setAdding(null); }}
        onCompany={(c) => { setForm((f) => ({ ...f, company: { id: c.id, name: withCountry(c.name, c.country) }, contactId: "" })); }}
        onContact={(c) => {
          setAdded(c);
          setForm((f) => (f.company?.id === c.companyId ? { ...f, contactId: c.id } : f));
        }} />
      <SaveError
        error={save.error}
        shown={Object.values(JOB_PATHS)}
        onReload={() => {
          if (opened.id) void queryClient.invalidateQueries({ queryKey: jobKey(opened.id) });
          onDone();
        }}
      />
    </form>
  );
}

/** The company's contacts, with one just added there until the list has them. */
type ContactChoice = Pick<Contact, "id" | "fullName" | "title" | "companyId">;
function contactOptions(list: ContactChoice[] | undefined, added: ContactChoice | null, companyId: string | undefined): ContactChoice[] {
  const all = list ?? [];
  return added && added.companyId === companyId && !all.some((c) => c.id === added.id) ? [...all, added] : all;
}

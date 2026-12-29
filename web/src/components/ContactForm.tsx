import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type InputHTMLAttributes, useEffect, useState } from "react";

import { api, type Contact, unwrap } from "../api/client";
import { contactKey, contactsKey } from "../api/keys";
import { companionAtLeast, useCompanion } from "../companion";
import { CONTACT_STATUS, keysOf } from "../labels";
import { CompanyPicker, type PickedCompany } from "./CompanyPicker";
import { withCountry } from "./CountryTag";
import { AddCompanyDialog } from "./QuickAddDialog";
import { ContactFromLinkedin } from "./ContactFromLinkedin";
import { ContactLinkedinSearch } from "./ContactLinkedinSearch";
import { afterContactAdded, type Filled, filledIn, nameParts, type ProfileBoxes } from "./contactLinkedin";
import { useCan } from "./useCan";
import { CONTACT_PATHS, contactFields, type ContactFormState, contactProblems, formFromContact } from "./contactFormState";
import { Field } from "./Field";
import { labelFor, useFieldSettings } from "./useFieldSettings";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { LINKEDIN_PAGE_BOX } from "./linkedin/LinkedinByHand";
import { SaveError } from "./SaveError";
import { keepSaved } from "../api/keepSaved";
import { phoneBox, phonesRead } from "../phonePlus";

type TextKey = "firstName" | "lastName" | "title" | "email" | "phone" | "mobile" | "linkedinUrl";

/**
 * Add a contact (contact = null, optionally at `company`) or edit one. Edits
 * save with the version they were opened with. `companyFixed`: a new contact
 * at `company` only (a job's hiring contact), with no company box. A company
 * not on record is added from the company box, in a dialog above the form (1.212.0).
 */
export function ContactForm({ contact, company = null, companyFixed = false, onDone, onSaved }: {
  contact: Contact | null;
  company?: PickedCompany | null;
  companyFixed?: boolean;
  onDone: () => void;
  onSaved?: (contact: Contact) => void;
}) {
  const queryClient = useQueryClient();
  const fs = useFieldSettings();
  const [opened] = useState(() => ({ id: contact?.id, version: contact?.version ?? 0, form: formFromContact(contact, company) }));
  const [form, setForm] = useState<ContactFormState & { filled?: Filled }>(opened.form); // filled: by a LinkedIn profile
  const companion = useCompanion();
  const canRole = useCan("contacts.role:update"); // a new contact's role is theirs to set; changing one needs the permission
  const canAddCompany = useCan("companies:create");
  const [addingCompany, setAddingCompany] = useState<string | null>(null); // the name typed in the company box
  const save = useMutation({
    // The form is passed in, never read from this render: the mutation's options
    // update after a render, so a click right after a change would save the old form.
    mutationFn: async (form: ContactFormState) => {
      const typed = await phonesRead(form, opened.form, ["phone", "mobile"]); // a number typed without its "+": saved with it
      const problems = contactProblems(typed);
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      const fields = contactFields(typed);
      if (!opened.id) return unwrap(await api.POST("/v1/contacts", { body: fields }));
      if (sameBody(fields, contactFields(opened.form))) return null; // nothing changed
      return unwrap(await api.PATCH("/v1/contacts/{contactId}", {
        params: { path: { contactId: opened.id } }, body: { ...fields, version: opened.version },
      }));
    },
    onSuccess: (saved) => {
      // A new contact: an email guessed (then verified) and their time at the
      // company checked on LinkedIn, while you go on working.
      if (saved && !opened.id) {
        void afterContactAdded(saved, companion.ready === true && companionAtLeast(companion.version, "1.0.0")).catch(() => undefined).finally(() => {
          void queryClient.invalidateQueries({ queryKey: contactsKey });
          void queryClient.invalidateQueries({ queryKey: contactKey(saved.id) });
        });
      }
      if (saved) {
        void keepSaved(queryClient, contactKey(saved.id), saved);
        void queryClient.invalidateQueries({ queryKey: contactsKey });
        onSaved?.(saved);
      }
      onDone();
    },
  });
  const errors = fieldErrors(save.error);
  const taken = useEmailTaken(form.email, opened.id);
  const set = <K extends keyof ContactFormState>(key: K, value: ContactFormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };
  // A profile taken in: what was typed stays, what another person's profile put in goes (filledIn). Editing, the name in HyPlug stays, whoever was picked before.
  const takeIn = (profile: ProfileBoxes & { linkedinUrl: string }) => {
    setForm((f) => {
      const { boxes, filled } = filledIn(f, profile, f.filled);
      return { ...f, ...boxes, linkedinUrl: profile.linkedinUrl, filled: opened.id ? { ...filled, name: "" } : filled };
    });
  };
  /** A label with " *" when the company made the field mandatory (Settings). */
  const req = (label: string, field: string) => labelFor(label, fs.mandatory("contact", field));
  const text = (key: TextKey, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={req(label, CONTACT_PATHS[key])} error={errors[CONTACT_PATHS[key]]}>
      <input value={form[key]} onChange={(e) => { set(key, e.target.value); }} {...extra} />
    </Field>
  );

  return (
    <form
      className="panel form-grid"
      aria-label={opened.id ? "Edit contact" : "Add contact"}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(form);
      }}
    >
      {(!opened.id || !opened.form.linkedinUrl) && (
        <ContactLinkedinSearch firstName={form.firstName} lastName={form.lastName} company={form.company} fill={!opened.id}
          value={form.linkedinUrl} onPick={(p) => { takeIn({ ...nameParts(p.name), title: "", linkedinUrl: p.url }); }} />
      )}
      {companyFixed && form.company ? (
        <div className="field">
          <span className="field-label">Company</span>
          <span>{form.company.name}</span>
        </div>
      ) : (
        <Field label={req("Company", "companyId")} error={errors[CONTACT_PATHS.company]}>
          <CompanyPicker value={form.company} onChange={(c) => { set("company", c); }}
            onAdd={canAddCompany ? (name) => { setAddingCompany(name); } : undefined} />
        </Field>
      )}
      {addingCompany !== null && !companyFixed && (
        <AddCompanyDialog name={addingCompany} onClose={() => { setAddingCompany(null); }}
          onSaved={(c) => { set("company", { id: c.id, name: withCountry(c.name, c.country) }); }} />
      )}
      {!opened.id && <>
        {text("linkedinUrl", "LinkedIn profile", { placeholder: "linkedin.com/in/name", ...LINKEDIN_PAGE_BOX })}
        <ContactFromLinkedin url={form.linkedinUrl} company={form.company} onRead={takeIn}
          onCompany={(c) => { if (!companyFixed) set("company", c); }} />
      </>}
      {text("firstName", "First name")}
      {text("lastName", "Last name")}
      {text("title", "Job title", { placeholder: "e.g. HR Manager" })}
      {/* Not type="email": the browser's rule refuses addresses the API accepts. */}
      {text("email", "Email", { inputMode: "email", autoComplete: "off", spellCheck: false })}
      {taken && (
        <p className="warning small full" role="alert">
          Already a contact: <a href={`#/contacts/${taken.id}`}>{taken.fullName}</a>{taken.companyName ? ` at ${taken.companyName}` : ""}.
        </p>
      )}
      {text("phone", "Office phone", phoneBox((v) => { set("phone", v); }))}
      {text("mobile", "Mobile", phoneBox((v) => { set("mobile", v); }))}
      {opened.id && text("linkedinUrl", "LinkedIn", { placeholder: "linkedin.com/in/name", ...LINKEDIN_PAGE_BOX })}
      {opened.id && (
        // Update from LinkedIn: their job title there now replaces this one, unless it was typed since the click; a name already here stays.
        <ContactFromLinkedin update title={form.title} url={form.linkedinUrl} company={form.company}
          onRead={(fill) => { setForm((f) => ({ ...f, firstName: f.firstName || fill.firstName, lastName: f.lastName || fill.lastName, title: fill.title || f.title })); }}
          onCompany={(c) => { if (!companyFixed) set("company", c); }} />
      )}
      <Field label={req("Role", "role")} error={errors[CONTACT_PATHS.role]}>
        <select value={form.role} disabled={!!opened.id && !canRole} title={opened.id && !canRole ? "Your role may not change a contact's role" : undefined}
          onChange={(e) => { set("role", e.target.value); }}>
          <option value="">Not set</option>
          {fs.options("contact_role", form.role || null).map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </Field>
      <Field label="Status" error={errors[CONTACT_PATHS.status]}>
        <select value={form.status} onChange={(e) => { set("status", e.target.value as ContactFormState["status"]); }}>
          {keysOf(CONTACT_STATUS).map((s) => <option key={s} value={s}>{CONTACT_STATUS[s]}</option>)}
        </select>
      </Field>
      <div className="full">
        <Field label="Notes" error={errors[CONTACT_PATHS.notes]}>
          <textarea rows={3} value={form.notes} onChange={(e) => { set("notes", e.target.value); }} />
        </Field>
      </div>

      <div className="row full">
        <button type="submit" disabled={save.isPending}>{opened.id ? "Save" : "Add contact"}</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <SaveError
        error={save.error}
        shown={Object.values(CONTACT_PATHS)}
        onReload={() => {
          if (opened.id) void queryClient.invalidateQueries({ queryKey: contactKey(opened.id) });
          onDone();
        }}
      />
    </form>
  );
}

/** Another contact with this email, as soon as it is typed (one email, one contact). */
function useEmailTaken(email: string, self: string | undefined) {
  const typed = email.trim().toLowerCase();
  const [settled, setSettled] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { setSettled(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed) ? typed : ""); }, 400);
    return () => { clearTimeout(t); };
  }, [typed]);
  const found = useQuery({
    queryKey: [...contactsKey, "email", settled],
    queryFn: async () => unwrap(await api.GET("/v1/contacts", { params: { query: { q: settled, limit: 5 } } })).items,
    enabled: settled !== "",
    staleTime: 30_000,
  });
  return settled === typed ? found.data?.find((c) => c.email?.toLowerCase() === settled && c.id !== self) : undefined;
}

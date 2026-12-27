// Editing a record of the Waiting list: exactly what Make live writes into
// HyPlug for its kind, as the server gives it. What JobAdder sent stays shown
// under a field that differs from it, with a way back. JobAdder's own record
// is never changed, and a newer export keeps what was typed here.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type InputHTMLAttributes, type ReactElement, useEffect, useRef, useState } from "react";

import { api, unwrap } from "../../api/client";
import { phoneBox, phonesRead } from "../../phonePlus";
import { CountryOptions, useFavourites } from "../favourites";
import { Field } from "../Field";
import { fieldErrors, FormInvalid } from "../forms";
import { SaveError } from "../SaveError";
import { SearchPicker } from "../SearchPicker";
import { useCategories } from "./companyCategories";
import {
  type Box, differs, editOf, FIELD_LABEL, type FieldIn, type FieldName, type Form, inWordsOf, isDay, isPicked, NO_CONTACT, openForm, optionsOf, ROWS, sentBox,
  unchosen, type WaitingRecord, withCompany,
} from "./waitingForm";
import { fillFrom, type Laid, withoutLaid } from "./waitingLinkedin";
import { WaitingLinkedinPage } from "./WaitingLinkedinPage";
import { ONE, reread, RUN_GOING, waitingKey } from "./waitingQuery";

const WHERE = { waiting: "waiting", hyplug: "in HyPlug" };
const LONGEST = 20_000;
/** A field as typed. */
const typed = (text: string): Box => ({ text, pick: null, back: false });
/** What Sort contacts reads of a contact: another one of these, and they are not sorted any more. */
const SCORED: FieldName[] = ["firstName", "lastName", "email", "company"];

export function WaitingEdit({ record, running, onDirty, onSaved, onCancel, onReopen }: {
  record: WaitingRecord; running: boolean;
  /** Whether something typed is not saved. */
  onDirty: (dirty: boolean) => void;
  onSaved: (saved: WaitingRecord) => void; onCancel: () => void;
  /** Someone else changed it since: read it again. */
  onReopen: () => void;
}) {
  const client = useQueryClient();
  const [opened] = useState(record); // as it was when Edit was pressed: a save is refused when it changed since
  const { editable: fields, version, item } = opened;
  const entity = item.entity;
  const [form, setForm] = useState<Form>(() => openForm(fields));
  const edit = editOf(fields, form, version);
  const dirty = edit !== null;
  useEffect(() => { onDirty(dirty); return () => { onDirty(false); }; }, [dirty, onDirty]);
  const top = useRef<HTMLFormElement>(null);
  useEffect(() => { top.current?.querySelector<HTMLElement>("input, select, textarea")?.focus(); }, []);

  const save = useMutation({
    mutationFn: async (what: "typed" | "all back") => {
      const missing = what === "typed" ? unchosen(fields, form) : {};
      if (Object.keys(missing).length) throw new FormInvalid(missing);
      const changed = fields.filter((f) => f.changed).map((f) => f.field);
      const body = what === "all back" ? { version, reset: changed } : editOf(fields, await withPhones(fields, form), version);
      if (!body) return null; // nothing changed (a phone typed without its "+", say)
      const long = body.set?.filter((s) => (s.value?.length ?? 0) > LONGEST) ?? [];
      if (long.length) throw new FormInvalid(Object.fromEntries(long.map((s) => [s.field, "is too long: at most 20,000 characters"])));
      return unwrap(await api.PATCH("/v1/jobadder/transfer/waiting/{recordId}", { params: { path: { recordId: item.id } }, body }));
    },
    onSuccess: (saved) => { if (saved) onSaved(saved); else onCancel(); },
    onSettled: (_, error) => { void reread(client, error); },
  });
  const errors = fieldErrors(save.error);
  const categories = useCategories(form.category?.text);
  const favourites = useFavourites();
  // What the LinkedIn page put in here filled in goes with it when another is put in, or none.
  const laid = useRef<Laid>({});
  const setPage = (url: string) => {
    const was = laid.current;
    laid.current = {};
    setForm((f) => ({ ...withoutLaid(f, was), linkedinUrl: typed(url) }));
  };
  const put = (field: FieldName, box: Box) => { setForm((f) => (field === "company" ? withCompany(fields, f, box) : { ...f, [field]: box })); };

  const control = (f: FieldIn, b: Box): ReactElement<{ id?: string }> => {
    const options = optionsOf(entity, f.field, categories);
    if (f.field === "country") {
      return (
        <select value={b.text} onChange={(e) => { put(f.field, typed(e.target.value)); }}>
          <option value="">—</option>
          <CountryOptions fav={favourites.of("country")} keep={b.text || null} />
        </select>
      );
    }
    if (options) {
      return <select value={b.text} onChange={(e) => { put(f.field, typed(e.target.value)); }}>{options.map(([k, word]) => <option key={k} value={k}>{word}</option>)}</select>;
    }
    if (isPicked(f.field)) return <ChoicePicker field={f.field} box={b} company={form.company?.pick?.id ?? ""} onChange={(box) => { put(f.field, box); }} />;
    const set = (text: string) => { put(f.field, typed(text)); };
    const rows = ROWS[f.field];
    if (rows) return <textarea rows={rows} value={b.text} onChange={(e) => { set(e.target.value); }} />;
    return <input value={b.text} onChange={(e) => { set(e.target.value); }} {...extras(f, b, set)} />;
  };

  const resort = entity === "contacts" && item.bucket !== null && edit !== null
    && [...(edit.set ?? []).map((s) => s.field), ...(edit.reset ?? [])].some((f) => SCORED.includes(f));
  return (
    <form ref={top} className="form-grid jobadder-waiting-edit" aria-label={`Edit ${ONE[entity]}`}
      onSubmit={(e) => { e.preventDefault(); if (dirty || Object.keys(unchosen(fields, form)).length) save.mutate("typed"); else onCancel(); }}>
      <p className="full muted small">What Make live writes into HyPlug. JobAdder’s own record is kept as it is, and a newer export keeps what you change here.</p>
      {fields.map((f) => {
        const b = form[f.field];
        if (!b) return null;
        const label = FIELD_LABEL[f.field];
        const long = f.field === "description" || f.field === "about";
        return (
          <div key={f.field} className={ROWS[f.field] || f.field === "linkedinUrl" ? "full" : undefined}>
            {f.field === "linkedinUrl" ? (
              <WaitingLinkedinPage name={form.name?.text ?? item.name} value={b.text} error={errors.linkedinUrl} onChange={setPage}
                onRead={(about) => {
                  const now = fillFrom(fields, form, about);
                  laid.current = now.laid;
                  setForm(now.form);
                  return now.laid;
                }} />
            ) : f.locked ? (
              <div className="field">
                <span className="field-label">{label}</span>
                <span className="jobadder-waiting-locked">{f.value ?? "—"}</span>
                <small className="muted">An amount of money was taken out of this text, so it cannot be edited here.</small>
              </div>
            ) : <Field label={f.required ? `${label} *` : label} error={errors[f.field]}>{control(f, b)}</Field>}
            {f.hidesMoney && !f.locked && <small className="muted">An amount of money is not shown.</small>}
            {differs(f, b) && <Sent label={label} words={inWordsOf(entity, f.field, f.sent, f.sentShown, categories)} long={long} onBack={() => { put(f.field, sentBox(f)); }} />}
          </div>
        );
      })}
      {resort && <p className="full small muted" role="status">They will need sorting again before Make live.</p>}
      <SaveError error={save.error} shown={fields.map((f) => f.field)} onReload={onReopen} reloadLabel="Open it again (what you typed here is lost)" />
      {running && <p className="full muted small">{RUN_GOING}</p>}
      <div className="row full jobadder-waiting-foot">
        <button type="submit" disabled={save.isPending || running}>{save.isPending ? "Saving…" : "Save"}</button>
        <button type="button" onClick={onCancel}>Cancel</button>
        {fields.some((f) => f.changed) && (
          <button type="button" className="link" disabled={save.isPending || running}
            onClick={() => { if (window.confirm("Put every field back to what JobAdder sent?")) save.mutate("all back"); }}>Back to JobAdder’s for all</button>
        )}
      </div>
    </form>
  );
}

/** What JobAdder sent, under a field that differs from it, and the way back. */
function Sent({ label, words, long, onBack }: { label: string; words: string; long: boolean; onBack: () => void }) {
  const back = <button type="button" className="link small" aria-label={`Back to JobAdder’s: ${label}`} onClick={onBack}>Back to JobAdder’s</button>;
  if (long && words) return <div className="jobadder-waiting-sent small"><details><summary>What JobAdder sent</summary><p>{words}</p></details>{back}</div>;
  return <div className="jobadder-waiting-sent small"><span>{words ? <>JobAdder sent: {words}</> : "JobAdder sent nothing"}</span> {back}</div>;
}

/** A company, or a contact of the company chosen, from those waiting and those in HyPlug. */
function ChoicePicker({ field, box, company, onChange, ...aria }: {
  field: FieldName; box: Box; company: string; onChange: (box: Box) => void;
  id?: string; "aria-invalid"?: boolean; "aria-describedby"?: string;
}) {
  const kind = field === "contact" ? "contacts" : "companies";
  const none = kind === "contacts" && box.open && !box.pick && (
    <button type="button" className="link small" onClick={() => { onChange({ text: "", pick: NO_CONTACT, back: false }); }}>No contact</button>
  );
  if (kind === "contacts" && !box.pick && !company) return <><span {...aria} className="muted small">Choose a company first.</span> {none}</>;
  return (
    <>
      <SearchPicker {...aria} value={box.pick} onChange={(pick) => { onChange({ text: "", pick, back: false, open: !pick }); }}
        onTyped={(text) => { onChange({ ...box, text }); }}
        queryKey={[...waitingKey, "choices", kind, kind === "contacts" ? company : ""]} browse={kind === "contacts"}
        placeholder={kind === "contacts" ? "Contacts of the company chosen" : "Search companies waiting or in HyPlug"}
        noMatch={kind === "contacts" ? "No contact of this company found." : "No company matches."}
        search={async (q) => unwrap(await api.GET("/v1/jobadder/transfer/waiting/choices", {
          params: { query: { kind, ...(kind === "contacts" ? { company } : {}), ...(q ? { q } : {}) } },
        })).items.map((c) => ({ id: c.id, name: c.name, detail: [c.detail, WHERE[c.where]].filter(Boolean).join(" · ") }))} />
      {none}
    </>
  );
}

/** What a typed field's box is for: a day, a phone (its "+" put in once typed), a number, an email. */
function extras(f: FieldIn, b: Box, set: (text: string) => void): InputHTMLAttributes<HTMLInputElement> {
  if (isDay(f.field)) return { type: "date" };
  if (f.field === "guaranteeDays") return { inputMode: "numeric" };
  if (f.field === "jobTitle" || f.field === "companyName") return { placeholder: "As on its job" }; // an empty one is the job's own
  // Not type="email": the browser's rule refuses addresses HyPlug accepts.
  if (f.field === "email") return { inputMode: "email", autoComplete: "off", spellCheck: false };
  if (f.field === "phone" || f.field === "mobile") {
    const { inputMode, onBlur } = phoneBox(set);
    return { inputMode, onBlur: (e) => { if (b.text !== (f.value ?? "") && !b.back) onBlur(e); } }; // one left as JobAdder wrote it stays so
  }
  return f.field === "website" ? { inputMode: "url" } : {};
}

/** The form with each phone typed as the server reads it (its "+"), as HyPlug's own forms save one. */
async function withPhones(fields: FieldIn[], form: Form): Promise<Form> {
  const phones = (["mobile", "phone"] as const).filter((k) => form[k] && !form[k].back);
  const texts = (of: Form) => ({ mobile: of.mobile?.text ?? "", phone: of.phone?.text ?? "" });
  const read = await phonesRead(texts(form), texts(openForm(fields)), phones);
  return { ...form, ...Object.fromEntries(phones.map((k) => [k, typed(read[k])])) };
}

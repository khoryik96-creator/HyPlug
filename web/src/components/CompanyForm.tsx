import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type InputHTMLAttributes, useRef, useState } from "react";

import { api, ApiError, type Company, unwrap } from "../api/client";
import { companiesKey, companyKey } from "../api/keys";
import { COMPANY_SIZE, COMPANY_TYPE, keysOf } from "../labels";
import { COMPANY_PATHS, companyFields, type CompanyFormState, companyProblems, formFromCompany } from "./companyFormState";
import { companionCall, operationId, useCompanion } from "../companion";
import { guessCompanyName } from "./companyNameGuess";
import { companionCan, companyPage, companyWithPage, type LinkedinAbout, sizeFromLinkedin } from "./linkedinCompany";
import { CompanyLinkedinFind } from "./CompanyLinkedinFind";
import { countryIn } from "./CompanyExtras";
import type { LinkedinCompanyFound } from "./LinkedinPageFinder";
import { IndustryPicker } from "./IndustryPicker";
import { Field } from "./Field";
import { CountryList, useFavourites } from "./favourites";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { SaveError } from "./SaveError";
import { labelFor, useFieldSettings } from "./useFieldSettings";
import { keepSaved } from "../api/keepSaved";
import { phoneBox, phonesRead } from "../phonePlus";

/** Saving stopped: another company in HyPlug has the LinkedIn page (shown beside it, not as a save error). */
class PageTaken extends Error {}

type TextKey = "name" | "website" | "linkedinUrl" | "industry" | "phone" | "city" | "country" | "registrationNumber";

/** A company's fields but its industry (left as saved). */
function withoutIndustry(fields: ReturnType<typeof companyFields>): ReturnType<typeof companyFields> {
  const out = { ...fields };
  delete out.industry;
  delete out.industrySelections;
  return out;
}

/**
 * Add a company (company = null) or edit one. Saving a new company calls
 * onSaved with it; an edit saves with the version it was opened with, so a
 * newer change by someone else comes back as a conflict. `name`: a new
 * company's name as typed elsewhere (the job form's company box), which a
 * company picked on LinkedIn replaces as it would one LinkedIn filled in.
 */
export function CompanyForm({ company, name = "", onDone, onSaved }: {
  company: Company | null;
  name?: string;
  onDone: () => void;
  onSaved?: (company: Company) => void;
}) {
  const queryClient = useQueryClient();
  const typedName = company ? "" : name.trim().slice(0, 200);
  const [opened] = useState(() => ({ id: company?.id, version: company?.version ?? 0, form: { ...formFromCompany(company), ...(typedName ? { name: typedName } : {}) } }));
  const [form, setForm] = useState(opened.form);
  // A new company: its name is guessed from its addresses until typed, and
  // saving reads its website (filling what is left empty).
  const isNew = !opened.id;
  const [nameGuessed, setNameGuessed] = useState(false);
  // Or from its LinkedIn page, read by the LinkedIn companion in this browser.
  const companion = useCompanion();
  const favs = useFavourites();
  const fs = useFieldSettings();
  /** A label with " *" when the agency made the field mandatory (Settings). */
  const req = (label: string, field: string) => labelFor(label, fs.mandatory("company", field));
  const linkedinPage = companyPage(form.linkedinUrl);
  const [fromLinkedin, setFromLinkedin] = useState<{ filled: string[]; industry: string } | null>(null);
  const [industryHint, setIndustryHint] = useState("");
  // Its own read only: Stop cancels this operation in the companion (a page
  // timeout alone does not stop it), and a late answer is then ignored.
  const [reading, setReading] = useState<string | null>(null);
  const current = useRef<string | null>(null);
  // What LinkedIn filled in, so another company picked replaces it.
  const fromPage = useRef<Partial<Record<keyof CompanyFormState, string>>>(typedName ? { name: typedName } : {});
  const readLinkedin = useMutation({
    mutationFn: async (page: string) => {
      const op = operationId();
      current.current = op;
      setReading(op);
      try {
        return { op, about: await companionCall<LinkedinAbout>("companyAbout", { company_url: page, operation_id: op }) };
      } finally {
        setReading((r) => (r === op ? null : r));
      }
    },
    onSuccess: ({ op, about: a }) => {
      if (current.current !== op) return; // stopped: a late answer is ignored
      // "Shah Alam, Selangor": its city is the first part; its country as a lead's new company gets it (Leads › Find HR).
      const read = { name: a.name.slice(0, 200), size: sizeFromLinkedin(a.size) ?? "", website: a.website, about: a.about,
        city: (a.headquarters.split(",")[0]?.trim() ?? "").slice(0, 100), country: countryIn(a.headquarters) } as const;
      // Each is filled when empty, or replaced when an earlier page filled it (another company picked): what was typed stays.
      const before = fromPage.current;
      const filled: string[] = [];
      const next = { ...form };
      for (const k of keysOf(read)) {
        const free = !form[k].trim() || form[k] === before[k] || (k === "name" && nameGuessed);
        if (!free || (k === "name" && !read.name)) continue;
        Object.assign(next, { [k]: read[k] });
        if (read[k]) filled.push(k);
      }
      fromPage.current = { ...before, ...Object.fromEntries(filled.map((k) => [k, next[k as keyof typeof read]])) };
      setForm(next);
      // LinkedIn's industry is only a hint: the AI picks the closest of yours once the company is saved.
      setIndustryHint(a.industry);
      if (filled.includes("name")) setNameGuessed(false);
      setFromLinkedin({ filled, industry: a.industry });
    },
  });
  // A company in HyPlug has the LinkedIn page chosen already: saving it here would make a second (as in Leads › Find HR).
  const [pageOwner, setPageOwner] = useState<{ page: string; id: string; name: string } | null>(null);
  // Only the page asked last is shown: a slow answer for one picked before does not clear or set the warning.
  const askedPage = useRef("");
  const ownerOf = async (page: string) => {
    askedPage.current = page;
    const owner = page && page !== companyPage(opened.form.linkedinUrl) ? await companyWithPage(page) : undefined;
    const other = owner && owner.id !== opened.id ? { page, ...owner } : null;
    if (askedPage.current === page) setPageOwner(other);
    return other;
  };
  const samePage = pageOwner && pageOwner.page === linkedinPage ? pageOwner : null;
  // Picked from what LinkedIn found: its page, its name when none is typed, and then what its About page says.
  const pick = (c: LinkedinCompanyFound) => {
    const page = companyPage(c.url);
    const name = !form.name.trim() || nameGuessed || form.name === fromPage.current.name ? c.name.slice(0, 200) : form.name;
    fromPage.current = { ...fromPage.current, ...(name !== form.name ? { name } : {}) };
    setForm((f) => ({ ...f, linkedinUrl: page, name }));
    setNameGuessed(false);
    setFromLinkedin(null);
    void ownerOf(page).catch(() => undefined); // checked again on saving
    if (!companionCan(companion.version)) return;
    if (reading) void companionCall("cancel", { operation_id: reading }, 10_000).catch(() => undefined); // the page picked before
    readLinkedin.mutate(page);
  };
  const save = useMutation({
    mutationFn: async () => {
      const typed = await phonesRead(form, opened.form, ["phone"]); // a number typed without its "+": saved with it
      const problems = companyProblems(typed);
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      if (await ownerOf(linkedinPage)) throw new PageTaken();
      const fields = companyFields(typed);
      if (!opened.id) {
        const fill = {
          ...(form.website.trim() ? { fillFromWebsite: true, nameGuessed } : {}),
          ...(industryHint && !form.industrySelections?.ids.length ? { industryHint } : {}),
        };
        return unwrap(await api.POST("/v1/companies", { body: { ...fields, ...fill } }));
      }
      if (sameBody(fields, companyFields(opened.form))) return null; // nothing changed
      const id = opened.id;
      const patch = async (body: typeof fields, version: number) =>
        unwrap(await api.PATCH("/v1/companies/{companyId}", { params: { path: { companyId: id } }, body: { ...body, version } }));
      try {
        return await patch(fields, opened.version);
      } catch (err) {
        // The AI may have picked the industry since this form opened (a new
        // company): when that is all that changed, and this form leaves the
        // industry as it was, save over it, keeping both.
        if (!(err instanceof ApiError) || err.code !== "CONFLICT_STALE_VERSION") throw err;
        const latest = unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: id } } }));
        const industryUntouched = form.industry === opened.form.industry && sameBody(form.industrySelections ?? null, opened.form.industrySelections ?? null);
        if (!industryUntouched || !sameBody(withoutIndustry(companyFields(opened.form)), withoutIndustry(companyFields(formFromCompany(latest))))) throw err;
        return await patch(withoutIndustry(fields), latest.version);
      }
    },
    onSuccess: (saved) => {
      if (saved) {
        void keepSaved(queryClient, companyKey(saved.id), saved);
        void queryClient.invalidateQueries({ queryKey: companiesKey });
        onSaved?.(saved);
      }
      onDone();
    },
  });
  const errors = fieldErrors(save.error);
  const set = <K extends keyof CompanyFormState>(key: K, value: CompanyFormState[K]) => {
    if (isNew && (key === "website" || key === "linkedinUrl") && (!form.name.trim() || nameGuessed)) {
      const next = { ...form, [key]: value };
      const guess = guessCompanyName(next.website, next.linkedinUrl);
      setForm({ ...next, name: guess });
      setNameGuessed(guess !== "");
      return;
    }
    setForm((f) => ({ ...f, [key]: value }));
    if (key === "name") setNameGuessed(false); // typed: theirs
  };
  const text = (key: TextKey, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={req(label, COMPANY_PATHS[key])} error={errors[COMPANY_PATHS[key]]}>
      <input value={form[key]} onChange={(e) => { set(key, e.target.value); }} {...extra} />
    </Field>
  );
  const area = (key: "address" | "about", label: string) => (
    <div className="full">
      <Field label={req(label, key)} error={errors[COMPANY_PATHS[key]]}>
        <textarea rows={key === "about" ? 4 : 2} value={form[key]} onChange={(e) => { set(key, e.target.value); }} />
      </Field>
    </div>
  );

  return (
    <form
      className="panel form-grid"
      aria-label={opened.id ? "Edit company" : "Add company"}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {text("name", "Name")}
      <Field label="Type" error={errors[COMPANY_PATHS.type]}>
        <select value={form.type} onChange={(e) => { set("type", e.target.value as CompanyFormState["type"]); }}>
          {keysOf(COMPANY_TYPE).map((t) => <option key={t} value={t}>{COMPANY_TYPE[t]}</option>)}
        </select>
      </Field>
      {text("website", "Website", { placeholder: "example.com", inputMode: "url" })}
      {text("linkedinUrl", "LinkedIn page", { placeholder: "linkedin.com/company/…", inputMode: "url" })}
      {isNew && <CompanyLinkedinFind name={form.name} value={form.linkedinUrl} onPick={pick} disabled={save.isPending} />}
      {samePage && (
        <div className="full warning small" role="alert">
          {samePage.name} in HyPlug has this LinkedIn page. Choose another page, or open that company instead: <a href={`#/companies/${samePage.id}`} target="_blank" rel="noreferrer">Open {samePage.name} ↗</a>
        </div>
      )}
      {isNew && linkedinPage && (
        <div className="full row company-linkedin-fill">
          {companion.ready && !companionCan(companion.version) ? (
            <span className="muted small">Update the HyPlug LinkedIn companion (version 1.1 or later) to fill this in from LinkedIn: <a href="#/companion">download it again</a>.</span>
          ) : companion.ready ? (
            <>
              <button type="button" className="pill-btn" disabled={readLinkedin.isPending} onClick={() => { readLinkedin.mutate(linkedinPage); }}>
                {readLinkedin.isPending ? "Reading LinkedIn…" : "Fill in from LinkedIn"}
              </button>
              {reading && (
                <button type="button" className="link small" onClick={() => {
                  void companionCall("cancel", { operation_id: reading }, 10_000).catch(() => undefined);
                  current.current = null;
                  setReading(null);
                  readLinkedin.reset();
                }}>Stop</button>
              )}
            </>
          ) : companion.ready === false && (
            <span className="muted small">With the HyPlug LinkedIn companion in this browser, the name, size and industry fill in from LinkedIn. <a href="#/companion">Set it up</a></span>
          )}
          {readLinkedin.error && <span className="warning small" role="alert">{readLinkedin.error.message}</span>}
          {fromLinkedin && (
            <span className="muted small" role="status">
              {fromLinkedin.filled.length ? `From LinkedIn: ${fromLinkedin.filled.join(", ")}.` : "LinkedIn had nothing to add."}
              {fromLinkedin.industry && !form.industrySelections?.ids.length && ` LinkedIn says “${fromLinkedin.industry}”: once saved, the AI picks the closest of your industries (change it if it is wrong).`}
            </span>
          )}
        </div>
      )}
      {isNew && form.website.trim() && (
        <p className="muted small full company-fill-hint">
          Saving reads the website and fills in what is left empty (phone, address, size…){nameGuessed ? ", and the company’s own name" : ""}.
        </p>
      )}
      <IndustryPicker required={fs.mandatory("company", "industry")} value={form.industrySelections} legacy={form.industry} onChange={(industrySelections, industry) => { setForm((f) => ({ ...f, industrySelections, industry })); }} />
      <Field label={req("Size", "size")} error={errors[COMPANY_PATHS.size]}>
        <select value={form.size} onChange={(e) => { set("size", e.target.value as CompanyFormState["size"]); }}>
          <option value="">—</option>
          {keysOf(COMPANY_SIZE).map((s) => <option key={s} value={s}>{COMPANY_SIZE[s]}</option>)}
        </select>
      </Field>
      {text("phone", "Phone", phoneBox((v) => { set("phone", v); }))}
      {text("city", "City")}
      {text("country", "Country (2-letter code)", { list: "company-countries", placeholder: "e.g. MY", className: "code" })}
      <CountryList id="company-countries" fav={favs.of("country")} />
      {text("registrationNumber", "Registration no. (e.g. SSM)")}
      {area("address", "Address")}
      {area("about", "About")}

      <div className="row full">
        <button type="submit" disabled={save.isPending || samePage !== null}>{opened.id ? "Save" : "Add company"}</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <SaveError
        error={save.error instanceof PageTaken ? null : save.error}
        shown={Object.values(COMPANY_PATHS)}
        onReload={() => {
          if (opened.id) void queryClient.invalidateQueries({ queryKey: companyKey(opened.id) });
          onDone();
        }}
      />
    </form>
  );
}

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type InputHTMLAttributes, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { api, type Company, unwrap } from "../api/client";
import { companiesKey, companyKey } from "../api/keys";
import { COMPANY_SIZE, COMPANY_TYPE, keysOf } from "../labels";
import { COMPANY_PATHS, companyFields, type CompanyFormState, companyProblems, formFromCompany } from "./companyFormState";
import { saveCompanyEdit } from "./companySave";
import { useCompanion } from "../companion";
import { guessCompanyName } from "./companyNameGuess";
import { companyByHand } from "./linkedin/companyByHand";
import { fillEmpty, type Laid, laidBy, takeOut } from "./linkedin/companyPick";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { LINKEDIN_PAGE_BOX } from "./linkedin/LinkedinByHand";
import { companionCan, companyPage, companyWithPage, type LinkedinAbout, sizeFromLinkedin } from "./linkedinCompany";
import { CompanyLinkedinFind } from "./CompanyLinkedinFind";
import { CompanyLinkedinFill } from "./CompanyLinkedinFill";
import { placeFill } from "./companyPlace";
import type { LinkedinCompanyFound } from "./LinkedinPageFinder";
import { IndustryPicker } from "./IndustryPicker";
import { Field } from "./Field";
import { CountryOptions, useFavourites } from "./favourites";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { SaveError } from "./SaveError";
import { labelFor, useFieldSettings } from "./useFieldSettings";
import { keepSaved } from "../api/keepSaved";
import { phoneBox, phonesRead } from "../phonePlus";

/** Saving stopped: another company in HyPlug has the LinkedIn page (shown beside it, not as a save error). */
class PageTaken extends Error {}

type TextKey = "name" | "website" | "linkedinUrl" | "industry" | "phone" | "city" | "registrationNumber";

/** The fields the quick form (Add company from the job or contact form) folds under More details. */
const FOLDED: (keyof CompanyFormState)[] = ["industry", "industrySelections", "size", "phone", "city", "registrationNumber", "address", "about"];

/**
 * Add a company (company = null) or edit one. Saving a new company calls
 * onSaved with it; an edit saves with the version it was opened with, so a
 * newer change by someone else comes back as a conflict. `name`: a new
 * company's name as typed elsewhere (a job's or contact's company box), which a
 * company picked on LinkedIn replaces as it would one LinkedIn filled in.
 * `quick` (the job or contact form's dialog): a search of LinkedIn for it first, then
 * the few fields LinkedIn fills in, the rest folded under More details.
 */
export function CompanyForm({ company, name = "", quick = false, onDone, onSaved }: {
  company: Company | null;
  name?: string;
  quick?: boolean;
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
  // A company in HyPlug without its page is looked for by name too, and once that search is there it stays, to pick another.
  const [searchable, setSearchable] = useState(isNew || !linkedinPage);
  if (!searchable && !form.linkedinUrl.trim()) setSearchable(true);
  const pageBox = useRef<HTMLInputElement>(null);
  const [fromLinkedin, setFromLinkedin] = useState<{ filled: string[]; industry: string; kept?: boolean; left?: string[] } | null>(null);
  const [industryHint, setIndustryHint] = useState("");
  // Its own read only: Stop, another page or closing the form ends it in the companion, and a late answer is left unused.
  const asked = useLinkedinAsk(GIVE_UP_MS.company);
  // What LinkedIn filled in, so another company picked replaces it.
  const fromPage = useRef<Partial<Record<keyof CompanyFormState, string>>>(typedName ? { name: typedName } : {});
  // The form as Update from LinkedIn was pressed, until an answer comes (Try again keeps it): what was there then is
  // replaced, never what was typed since.
  const formThen = useRef<CompanyFormState | null>(null);
  // A company in HyPlug: what LinkedIn put in it, and what stood there, for when another is picked (companyPick.ts).
  const laid = useRef<Laid>({});
  // onlyEmpty: a company in HyPlug whose page was just picked, not updated on a click.
  const readLinkedin = useMutation({
    mutationFn: ({ page }: { page: string; onlyEmpty: boolean }) => asked.ask<LinkedinAbout>("companyAbout", { company_url: page }),
    onSuccess: (a, { onlyEmpty }) => {
      if (!a) return; // stopped
      if (onlyEmpty) {
        const { form: next, filled, left } = fillEmpty(form, a);
        laid.current = laidBy(laid.current, form, next);
        setForm(next);
        setFromLinkedin({ filled, industry: a.industry, left });
        return;
      }
      // Each is filled when empty, or replaced when an earlier page filled it (another company picked): what was typed stays.
      const before = fromPage.current;
      // "Shah Alam, Selangor": its city and its country, as one place (companyPlace.ts, 1.240.0).
      const then = formThen.current ?? form;
      formThen.current = null;
      const typedSince = (k: "size" | "website" | "about" | "city" | "country") => !isNew && form[k] !== then[k];
      const placed = placeFill({ city: form.city, country: form.country }, before, a.headquarters, !isNew);
      const place = typedSince("city") || typedSince("country") ? null : placed;
      const read = { name: a.name.slice(0, 200), size: sizeFromLinkedin(a.size) ?? "", website: a.website, about: a.about, city: place?.city ?? "", country: place?.country ?? "" };
      const filled: string[] = [];
      let kept = !place && !!placed && (placed.city !== form.city || placed.country !== form.country);
      const next = { ...form };
      for (const k of keysOf(read).filter((f) => place || (f !== "city" && f !== "country"))) {
        // Update from LinkedIn (a company in HyPlug): what LinkedIn says replaces what differs, the name staying. A country
        // an earlier read put there goes when this page's city is elsewhere (placeFill gives it empty): never "Lyon, Malaysia".
        const free = isNew ? !form[k].trim() || form[k] === before[k] || (k === "name" && nameGuessed)
          : k !== "name" && (!!read[k] || k === "country") && read[k] !== form[k];
        if (!free || (k === "name" && !read.name)) continue;
        if (k !== "name" && typedSince(k)) { kept = true; continue; }
        Object.assign(next, { [k]: read[k] });
        if (read[k]) filled.push(k);
      }
      fromPage.current = { ...before, ...Object.fromEntries(filled.map((k) => [k, next[k as keyof typeof read]])) };
      if (!isNew) laid.current = laidBy(laid.current, form, next);
      setForm(next);
      // LinkedIn's industry is only a hint: the AI picks the closest of yours once the company is saved.
      setIndustryHint(a.industry);
      if (filled.includes("name")) setNameGuessed(false);
      setFromLinkedin({ filled, industry: a.industry, kept });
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
  // Its About page read, the read before stopped (a page picked or pasted before).
  const readFor = useRef("");
  const readPage = (page: string, onlyEmpty = false) => {
    readFor.current = page;
    if (!companionCan(companion.version)) return;
    formThen.current = onlyEmpty ? null : formThen.current ?? form;
    readLinkedin.mutate({ page, onlyEmpty });
  };
  // The page taken out or changed while it is read: that read stops, so it never fills in a page no longer there.
  const { stop } = asked;
  const { reset: resetRead } = readLinkedin;
  useEffect(() => {
    if (readFor.current && readFor.current !== linkedinPage) { stop(); resetRead(); readFor.current = ""; }
  }, [linkedinPage, stop, resetRead]);
  // A page pasted or typed in is read by itself, once, a moment after the last key (no button to click).
  useEffect(() => {
    if (!isNew || !linkedinPage || companion.ready !== true || readFor.current === linkedinPage) return;
    const t = setTimeout(() => {
      setFromLinkedin(null);
      void ownerOf(linkedinPage).catch(() => undefined); // checked again on saving
      readPage(linkedinPage);
    }, 500);
    return () => { clearTimeout(t); };
  }, [isNew, linkedinPage, companion.ready]); // eslint-disable-line react-hooks/exhaustive-deps -- readPage reads the form as it is then
  // The company picked last, so by hand for another one takes out what this one's page filled in.
  const picked = useRef<LinkedinCompanyFound | null>(null);
  // A company in HyPlug, as it stood before LinkedIn filled anything in, with what was typed since.
  const withoutPicked = () => {
    const was = takeOut(form, laid.current);
    if (formThen.current) formThen.current = takeOut(formThen.current, laid.current); // emptied here, not typed since
    laid.current = {};
    fromPage.current = {};
    setFromLinkedin(null);
    return was;
  };
  // Picked from what LinkedIn found: its page, its name when none is typed, and then what its About page says.
  const pick = (c: LinkedinCompanyFound) => {
    const page = companyPage(c.url);
    picked.current = c;
    if (!isNew) {
      setForm({ ...withoutPicked(), linkedinUrl: page });
      void ownerOf(page).catch(() => undefined); // checked again on saving
      readPage(page, true);
      return;
    }
    const name = !form.name.trim() || nameGuessed || form.name === fromPage.current.name ? c.name.slice(0, 200) : form.name;
    fromPage.current = { ...fromPage.current, ...(name !== form.name ? { name } : {}) };
    setForm((f) => ({ ...f, linkedinUrl: page, name }));
    setNameGuessed(false);
    setFromLinkedin(null);
    void ownerOf(page).catch(() => undefined); // checked again on saving
    readPage(page);
  };
  // By hand, after a name LinkedIn could not find: into Name, unless one is typed there (companyByHand.ts).
  const nameByHand = (name: string) => {
    const by = companyByHand(form, fromPage.current, picked.current, name);
    fromPage.current = by.held;
    if (!by.another) { setForm(by.form); return; }
    // At once: the cursor then goes to the first box this empties (toFirstEmptyBox).
    flushSync(() => { setForm(by.form); setFromLinkedin(null); setIndustryHint(""); });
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
      return await saveCompanyEdit(opened.id, opened.version, opened.form, form, fields);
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
  // The LinkedIn page box. The page picked for a company in HyPlug taken out or changed: what it filled in goes with it.
  const setPage = (value: string) => {
    const page = companyPage(value);
    if (isNew || !picked.current || companyPage(picked.current.url) !== linkedinPage || page === linkedinPage) { set("linkedinUrl", value); return; }
    picked.current = null;
    setForm({ ...withoutPicked(), linkedinUrl: value });
  };
  const text = (key: TextKey, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={req(label, COMPANY_PATHS[key])} error={errors[COMPANY_PATHS[key]]}>
      <input {...(key === "linkedinUrl" ? { ref: pageBox } : {})} value={form[key]}
        onChange={(e) => { if (key === "linkedinUrl") setPage(e.target.value); else set(key, e.target.value); }} {...extra} />
    </Field>
  );
  const area = (key: "address" | "about", label: string) => (
    <div className="full">
      <Field label={req(label, key)} error={errors[COMPANY_PATHS[key]]}>
        <textarea rows={key === "about" ? 4 : 2} value={form[key]} onChange={(e) => { set(key, e.target.value); }} />
      </Field>
    </div>
  );

  const type = (
    <Field label="Type" error={errors[COMPANY_PATHS.type]}>
      <select value={form.type} onChange={(e) => { set("type", e.target.value as CompanyFormState["type"]); }}>
        {keysOf(COMPANY_TYPE).map((t) => <option key={t} value={t}>{COMPANY_TYPE[t]}</option>)}
      </select>
    </Field>
  );
  // A 2-letter code, chosen by its name; one saved before that is not a known country stays as it is.
  const country = (
    <Field label={req("Country", COMPANY_PATHS.country)} error={errors[COMPANY_PATHS.country]}>
      <select value={form.country} onChange={(e) => { set("country", e.target.value); }}>
        <option value="">—</option>
        <CountryOptions fav={favs.of("country")} keep={form.country || null} />
      </select>
    </Field>
  );
  const linkedinFind = searchable && <CompanyLinkedinFind name={form.name} value={form.linkedinUrl} onPick={pick} onHand={isNew ? nameByHand : undefined}
    onSearch={() => { if (readLinkedin.isError) asked.byHand(); }} disabled={save.isPending} first={quick} top={!quick} pageBox={isNew ? undefined : pageBox} />;
  // Quick (the job form's dialog): these fold away under More details, shown open when one of them is mandatory
  // (Settings) or has a problem, so a save it stops says why where it can be seen.
  const foldedOpen = FOLDED.some((k) => fs.mandatory("company", k) || errors[COMPANY_PATHS[k]] !== undefined);
  const details = <>
    <IndustryPicker required={fs.mandatory("company", "industry")} value={form.industrySelections} legacy={form.industry} error={errors[COMPANY_PATHS.industry] ?? errors[COMPANY_PATHS.industrySelections]}
      onChange={(industrySelections, industry) => { setForm((f) => ({ ...f, industrySelections, industry })); }} />
    <Field label={req("Size", "size")} error={errors[COMPANY_PATHS.size]}>
      <select value={form.size} onChange={(e) => { set("size", e.target.value as CompanyFormState["size"]); }}>
        <option value="">—</option>
        {keysOf(COMPANY_SIZE).map((s) => <option key={s} value={s}>{COMPANY_SIZE[s]}</option>)}
      </select>
    </Field>
    {text("phone", "Phone", phoneBox((v) => { set("phone", v); }))}
    {text("city", "City")}
    {!quick && country}
    {text("registrationNumber", "Registration no. (e.g. SSM)")}
    {area("address", "Address")}
    {area("about", "About")}
  </>;

  return (
    <form
      className={`panel form-grid${quick ? " company-quick" : ""}`}
      aria-label={opened.id ? "Edit company" : "Add company"}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {linkedinFind}
      {text("name", "Name")}
      {!quick && type}
      {quick && text("linkedinUrl", "LinkedIn page", { ...LINKEDIN_PAGE_BOX, placeholder: "linkedin.com/company/…", inputMode: "url" })}
      {text("website", "Website", { placeholder: "example.com", inputMode: "url" })}
      {quick ? <>{country}{type}</> : text("linkedinUrl", "LinkedIn page", { ...LINKEDIN_PAGE_BOX, placeholder: "linkedin.com/company/…", inputMode: "url" })}
      {samePage && (
        <div className="full warning small" role="alert">
          {samePage.name} in HyPlug has this LinkedIn page. Choose another page, or open that company instead: <a href={`#/companies/${samePage.id}`} target="_blank" rel="noreferrer">Open {samePage.name} ↗</a>
        </div>
      )}
      {linkedinPage && (
        <CompanyLinkedinFill companion={companion} asked={asked} busy={readLinkedin.isPending} error={readLinkedin.error}
          filled={samePage && fromLinkedin?.left ? null : fromLinkedin /* a page to be changed: nothing to save yet */}
          update={!isNew} picking={!samePage && !!readLinkedin.variables?.onlyEmpty} lackSaid={!isNew && searchable} industryChosen={!isNew || !!form.industrySelections?.ids.length}
          onRead={() => { setFromLinkedin(null); readPage(linkedinPage); }}
          onRetry={() => { setFromLinkedin(null); readPage(linkedinPage, readLinkedin.variables?.onlyEmpty); }} />
      )}
      {isNew && form.website.trim() && (
        <p className="muted small full company-fill-hint">
          Saving reads the website and fills in what is left empty (phone, address, size…){nameGuessed ? ", and the company’s own name" : ""}.
        </p>
      )}
      {quick ? (
        <details className="full company-more" open={foldedOpen || undefined}>
          <summary>More details</summary>
          <div className="form-grid">{details}</div>
        </details>
      ) : details}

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

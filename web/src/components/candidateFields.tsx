// A candidate's boxes, shared by the two forms that have them: Edit profile
// (CandidateForm) and a candidate added by hand (byhand/CandidateByHand).
// Each is labelled, marked when Settings makes it mandatory, and shows what
// the save said about it.
import type { InputHTMLAttributes } from "react";

import type { Candidate } from "../api/client";
import { phoneBox } from "../phonePlus";
import { type CandidateFormState, FIELD_PATHS } from "./candidateFormState";
import { CountryList, CountryOptions, useFavourites } from "./favourites";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
import { IndustryPicker } from "./IndustryPicker";
import { NoticeField, WorkAuthFields } from "./ProfileFields";
import { SourcePicker } from "./SourcePicker";
import { labelFor, useFieldSettings } from "./useFieldSettings";

type TextKey = "firstName" | "lastName" | "email" | "phone" | "altEmail" | "altPhone" | "linkedinUrl" | "nationality" | "waNote" | "industry"
  | "specialization" | "currentTitle" | "currentCompany" | "location";

/** change: puts what was typed into the form; error: of the last save. */
export function useCandidateFields(form: CandidateFormState, change: (patch: Partial<CandidateFormState>) => void, error: unknown) {
  const fs = useFieldSettings();
  const favs = useFavourites();
  const req = (label: string, field: string) => labelFor(label, fs.mandatory("candidate", field));
  const errors = fieldErrors(error);
  const errorFor = (key: keyof CandidateFormState) => errors[FIELD_PATHS[key]];
  const text = (key: TextKey, label: string, extra: InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} error={errorFor(key)}>
      <input value={form[key]} onChange={(e) => { change({ [key]: e.target.value }); }} {...extra} />
    </Field>
  );
  return {
    fs, favs, errorFor, text,
    firstName: () => text("firstName", req("First name", "firstName")),
    lastName: () => text("lastName", "Last name"),
    // Not type="email": the browser's rule refuses addresses the API accepts (e.g. josé@…).
    email: () => text("email", req("Email", "email"), { inputMode: "email", autoComplete: "off", spellCheck: false }),
    phone: () => text("phone", req("Phone", "phone"), { placeholder: "+60 12 345 6789", ...phoneBox((v) => { change({ phone: v }); }) }),
    linkedin: () => text("linkedinUrl", req("LinkedIn profile", "linkedinUrl"), { placeholder: "linkedin.com/in/…", inputMode: "url", spellCheck: false }),
    nationality: () => <>
      {text("nationality", req("Nationality (2-letter code)", "nationality"), { list: "countries", placeholder: "e.g. MY", className: "code" })}
      <CountryList id="countries" fav={favs.of("country")} />
    </>,
    residence: () => (
      <Field label={req("Country of residence", "residenceCountry")} error={errorFor("residenceCountry")}>
        <select value={form.residenceCountry} onChange={(e) => { change({ residenceCountry: e.target.value }); }}>
          <option value="">NA (not known)</option>
          <CountryOptions fav={favs.of("country")} keep={form.residenceCountry} />
        </select>
      </Field>
    ),
    workAuthorization: () => <>
      <WorkAuthFields form={form} onChange={change} label={req("Work authorization", "workAuthorization")}
        errors={{ status: errorFor("waStatus") ?? errors.workAuthorization, basis: errorFor("waBasis") }} />
      {form.waStatus !== "" && text("waNote", "Work authorization note")}
    </>,
    notice: () => (
      <NoticeField form={form} onChange={change} label={req("Notice period", "noticePeriod")}
        error={errorFor("noticeValue") ?? errorFor("noticeUnit") ?? errors.noticePeriod} />
    ),
    /** candidate: one in HyPlug, whose employer suggests theirs. */
    industry: (candidate?: Candidate, sourceChanged = false) => <>
      <IndustryPicker required={fs.mandatory("candidate", "industry")} value={form.industrySelections} legacy={form.industry} candidate={candidate}
        sourceChanged={sourceChanged} onChange={(industrySelections, industry) => { change({ industrySelections, industry }); }} />
      {errorFor("industry") && <small className="full error">Industry {errorFor("industry")}</small>}
    </>,
    currentTitle: () => text("currentTitle", req("Current title", "currentTitle")),
    currentCompany: () => text("currentCompany", req("Current company", "currentCompany")),
    location: () => text("location", req("Location", "location")),
    source: () => (
      <div className="full field">
        <span>{req("Source", "source")}</span>
        <SourcePicker value={form.source} onChange={(v) => { change({ source: v }); }} label={req("Source", "source")} />
        {errorFor("source") && <small className="error">{errorFor("source")}</small>}
      </div>
    ),
  };
}

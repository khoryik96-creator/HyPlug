// The candidate edit form's state, its checks, and its conversion to the API request.
import type { Candidate, Schemas } from "../api/client";
import { orNull, sameBody } from "./forms";

export interface CandidateFormState {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  altEmail: string; // a second email
  altPhone: string; // a second phone number
  linkedinUrl: string;
  nationality: string;
  residenceCountry: string; // "" = not known (NA)
  waStatus: "" | Schemas["WorkAuthorizationStatus"];
  waBasis: "" | Schemas["WorkAuthorizationBasis"];
  waNote: string;
  noticeValue: string;
  noticeUnit: Schemas["NoticePeriodUnit"];
  industry: string;
  industrySelections?: Schemas["IndustrySelections"];
  specialization: string;
  currentTitle: string;
  currentCompany: string;
  location: string;
  source: string;
  tags: string[];
  skills: string[];
  certifications: string[];
}

/** Where the API reports a problem with each input (the VALIDATION_FAILED field path). */
export const FIELD_PATHS: Record<keyof CandidateFormState, string> = {
  firstName: "firstName",
  lastName: "lastName",
  email: "email",
  phone: "phone",
  altEmail: "altEmail",
  altPhone: "altPhone",
  linkedinUrl: "linkedinUrl",
  nationality: "nationality",
  residenceCountry: "residenceCountry",
  waStatus: "workAuthorization.status",
  waBasis: "workAuthorization.basis",
  waNote: "workAuthorization.note",
  noticeValue: "noticePeriod.value",
  noticeUnit: "noticePeriod.unit",
  industry: "industry",
  industrySelections: "industrySelections",
  specialization: "specialization",
  currentTitle: "currentTitle",
  currentCompany: "currentCompany",
  location: "location",
  source: "source",
  tags: "tags",
  skills: "skills",
  certifications: "certifications",
};

/** The problems a box shows beside itself: each input's, and the two the API names whole when a mandatory one is left empty. */
export const SHOWN_FIELDS: readonly string[] = [...Object.values(FIELD_PATHS), "workAuthorization", "noticePeriod"];

export function formFromCandidate(c: Candidate): CandidateFormState {
  return {
    firstName: c.firstName,
    lastName: c.lastName,
    email: c.email ?? "",
    phone: c.phone ?? "",
    altEmail: c.altEmail ?? "",
    altPhone: c.altPhone ?? "",
    linkedinUrl: c.linkedinUrl ?? "",
    nationality: c.nationality ?? "",
    residenceCountry: c.residenceCountry ?? "",
    waStatus: c.workAuthorization?.status ?? "",
    waBasis: c.workAuthorization?.basis ?? "",
    waNote: c.workAuthorization?.note ?? "",
    noticeValue: c.noticePeriod ? String(c.noticePeriod.value) : "",
    noticeUnit: c.noticePeriod?.unit ?? "month",
    industry: c.industry ?? "",
    industrySelections: c.industrySelections,
    specialization: c.specialization ?? "",
    currentTitle: c.currentTitle ?? "",
    currentCompany: c.currentCompany ?? "",
    location: c.location ?? "",
    source: c.source ?? "",
    tags: c.tags,
    skills: c.skills,
    certifications: c.certifications,
  };
}

/**
 * Mistakes worth catching before sending, keyed like the API's field errors.
 * The API checks everything again; this only gives clearer messages.
 */
export function candidateProblems(f: CandidateFormState): Record<string, string> {
  const problems: Record<string, string> = {};
  const nationality = f.nationality.trim();
  if (nationality !== "" && !/^[A-Za-z]{2}$/.test(nationality)) {
    problems[FIELD_PATHS.nationality] = "Use the 2-letter country code, e.g. MY for Malaysia.";
  }
  return problems;
}

/** The PATCH body of a form holding everything: every field is sent; empty inputs clear the field. */
export function toUpdateBody(f: CandidateFormState, version: number): Schemas["CandidateUpdate"] {
  return {
    version,
    firstName: f.firstName,
    lastName: f.lastName,
    email: orNull(f.email),
    phone: orNull(f.phone),
    altEmail: orNull(f.altEmail),
    altPhone: orNull(f.altPhone),
    linkedinUrl: orNull(f.linkedinUrl),
    nationality: orNull(f.nationality.toUpperCase()),
    residenceCountry: orNull(f.residenceCountry),
    workAuthorization: f.waStatus
      ? {
          status: f.waStatus,
          basis: f.waStatus === "expat_eligible" && f.waBasis ? f.waBasis : null,
          note: orNull(f.waNote),
        }
      : null,
    noticePeriod: f.noticeValue.trim() === "" ? null : { value: Number(f.noticeValue), unit: f.noticeUnit },
    industry: orNull(f.industry),
    ...(f.industrySelections ? { industrySelections: f.industrySelections } : {}),
    specialization: orNull(f.specialization),
    currentTitle: orNull(f.currentTitle),
    currentCompany: orNull(f.currentCompany),
    location: orNull(f.location),
    source: f.source === "" ? null : f.source,
    tags: f.tags,
    skills: f.skills,
    certifications: f.certifications,
  };
}

/** What Edit profile leaves to the Details tab, where each is changed in place and saved at once (1.261.6). */
const ON_DETAILS: readonly string[] = ["industry", "industrySelections", "specialization", "source", "tags", "skills", "certifications"];

/** The problems Edit profile shows beside its boxes: any other is listed at the bottom, never left unsaid. */
export const EDIT_FIELDS: readonly string[] = SHOWN_FIELDS.filter((field) => !ON_DETAILS.includes(field));

/**
 * Edit profile's PATCH body: only what that form shows. A field left out stays
 * as it is, so what was changed on the Details tab, or by the AI reading a CV,
 * while the form was open is never put back.
 */
export function toEditBody(f: CandidateFormState, version: number): Schemas["CandidateUpdate"] {
  return { ...Object.fromEntries(Object.entries(toUpdateBody(f, version)).filter(([field]) => !ON_DETAILS.includes(field))), version };
}

/** Someone not in HyPlug yet, added by hand: nothing known but what is given. */
export function emptyCandidateForm(known: Partial<CandidateFormState> = {}): CandidateFormState {
  return {
    firstName: "", lastName: "", email: "", phone: "", altEmail: "", altPhone: "", linkedinUrl: "", nationality: "", residenceCountry: "",
    waStatus: "", waBasis: "", waNote: "", noticeValue: "", noticeUnit: "month", industry: "", specialization: "",
    currentTitle: "", currentCompany: "", location: "", source: "", tags: [], skills: [], certifications: [], ...known,
  };
}

/** The POST body of a new candidate: only what was filled in, so the API names a mandatory one left out. */
export function toCreateBody(f: CandidateFormState): Schemas["CandidateCreate"] {
  const said = Object.entries(toUpdateBody(f, 0)).filter(([key, value]) => key !== "version" && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0));
  return { ...Object.fromEntries(said), firstName: f.firstName.trim(), joinExisting: false };
}

/**
 * A save refused as changed meanwhile (the AI read a CV into the profile, or
 * someone else saved), made again on the newest version (1.176.4): the
 * fields this form changed put on top of it, when the newest changed none of
 * them; null when it did (a real clash, for the person to see). Pure: unit tested.
 */
export function rebased(form: CandidateFormState, opened: CandidateFormState, latest: CandidateFormState): CandidateFormState | null {
  const keys = Object.keys(form) as (keyof CandidateFormState)[];
  const changed = keys.filter((k) => !sameBody(form[k], opened[k]));
  if (changed.some((k) => !sameBody(latest[k], opened[k]))) return null;
  return { ...latest, ...Object.fromEntries(changed.map((k) => [k, form[k]])) };
}

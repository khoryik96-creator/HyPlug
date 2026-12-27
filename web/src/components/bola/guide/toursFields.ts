// Bola's tutorials on each detail of a candidate, a company or a contact
// (1.268.0): "how do I change the industry?". tours.ts says how they are written.
import type { Permission } from "../../../api/client";
import type { Step, TargetRole, WrittenTour } from "./guideTypes";

const EDIT = ["edit", "change", "update", "correct", "fix", "add", "set", "put", "enter", "key in", "fill in", "fill", "remove", "tag", "tagging", "tukar", "tambah"];
const PEOPLE = ["candidate", "candidates", "calon", "profile"];
const NOT_THEIRS = ["contact", "contacts", "company", "companies", "client", "clients", "my", "search", "find", "filter", "template", "templates", "sort", "column", "columns", "list", "required", "mandatory"];
const UPDATE: readonly Permission[] = ["candidates:update"];

/** Changed in Edit profile, in a box or list of its own. */
const inForm = (id: string, title: string, words: string[], role: TargetRole, name: string, say: string, not: string[] = []): WrittenTour => ({
  id: `field-${id}`, title, on: "candidate", needs: UPDATE, words: [EDIT, words, [...PEOPLE, ...words]], not: [...NOT_THEIRS, "job ad", ...not],
  steps: [
    { at: { role: "button", name: "Edit profile" }, press: true, say: "Edit profile opens their details." },
    { at: { role, name, near: ".shell-page form" }, say },
    { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Then press Save. Who changed what is kept in their history." }],
});

const DETAILS: Step = { at: { role: "tab", name: "Details" }, press: true, say: "It is under Details, where you change things without opening a form." };
/** Changed on the Details tab, saved at once. */
const onDetails = (id: string, title: string, words: string[], name: string | string[], say: string, more: Step[] = [], not: string[] = []): WrittenTour => ({
  id: `field-${id}`, title, on: "candidate", needs: UPDATE, words: [EDIT, words, [...PEOPLE, ...words]], not: [...NOT_THEIRS, ...not],
  steps: [DETAILS, { at: { role: "button", name }, say }, ...more],
});

export const FIELD_TOURS: readonly WrittenTour[] = [
  onDetails("industry", "Change a candidate's industry", ["industry", "industries", "subindustry", "industry tag", "sector", "industri"], "Add an industry",
    "Press the plus and pick one, or type part of its name. Pick a main industry to see the ones inside it.",
    [{ say: "With several, press one's name to make it the current one, and its cross to take it off. All of it is saved at once." }], ["taxonomy", "catalogue", "categories", "rename"]),
  onDetails("specialization", "Change a candidate's specialization", ["specialization", "specialisation", "specialism", "specialty", "speciality"], "Specialization*",
    "Press it and choose from the list. It is saved at once.", [], ["options", "dropdown"]),
  onDetails("source", "Change where a candidate came from", ["source", "came from", "where they came from"], "Source*",
    "Press it and choose: JobStreet, LinkedIn, a referral and so on. Reports count by it.", [], ["linkedin", "sourcing", "job", "jobs", "leads", "boolean", "options", "dropdown", "filter"]),
  onDetails("certification", "Add a certification to a candidate", ["certification", "certifications", "certified", "acca", "licence", "license"], "Add a certification",
    "Press the plus and pick one, or type a new one. The cross on one takes it off.", [], ["options", "dropdown", "file", "certificate"]),
  inForm("title", "Change a candidate's job title", ["job title", "current title", "position", "designation", "current role", "jawatan"], "box", "Current title", "Their job title now goes here."),
  { ...inForm("employer", "Change a candidate's current company", ["current company", "employer", "current employer", "company they work", "workplace"], "box", "Current company", "Who they work for now goes here."),
    not: NOT_THEIRS.filter((w) => w !== "company") },
  inForm("notice", "Change a candidate's notice period", ["notice period", "notice", "tempoh notis"], "list", "Notice period", "Choose it here: immediately, a week, a month and so on.", ["reminder", "email", "cv", "salary", "call"]),
  inForm("location", "Change where a candidate lives", ["location", "city", "country", "address", "where they live", "residence", "lives"], "box", "Location", "Where they live goes here, and the country in Country of residence.", ["interview", "job", "jobs", "office"]),
  inForm("phone", "Change a candidate's phone number", ["phone", "phone number", "mobile", "another number", "second number", "whatsapp number", "nombor telefon"], "box", "Phone", "Their number goes here, with the country code. Alternate phone beside it keeps a second one.", ["search", "unlock"]),
  inForm("email", "Change a candidate's email address", ["email address", "another email", "second email", "alternate email", "their email", "candidate's email", "candidate s email", "emel"], "box", "Email", "Their address goes here. Alternate email beside it keeps a second one.", ["send", "signature", "banner", "verify"]),
  inForm("nationality", "Change a candidate's nationality", ["nationality", "citizenship", "warganegara", "nationalities"], "box", "Nationality", "Two letters say it: MY, SG, IN. Their right to work follows on the coloured stripe."),
  inForm("linkedin", "Add a candidate's LinkedIn link", ["linkedin link", "linkedin url", "linkedin address", "linkedin profile link"], "box", "LinkedIn profile", "Paste the address of their LinkedIn page here.", ["import", "from"]),
  {
    id: "company-fields", title: "Change a company's industry, website or address", on: "company", needs: ["companies:update"],
    words: [EDIT, ["industry", "industries", "website", "address", "size", "registration", "ssm", "linkedin page", "city"], ["company", "company's", "companies", "client", "clients", "client's", "syarikat"]], not: ["candidate", "contact", "job", "benefits", "list", "email"],
    steps: [
      { at: { role: "button", name: "Edit company" }, press: true, say: "Edit company opens its details." },
      { at: { role: "box", name: "Industries", near: ".shell-page form" }, maybe: true, say: "Industries: press the box and pick, or type part of a name. The cross on one takes it off." },
      { at: { role: "box", name: "Website", near: ".shell-page form" }, maybe: true, say: "The website, LinkedIn page, size and address are here too." },
      { at: { role: "button", name: "Save", near: ".shell-page form" }, say: "Then press Save." }],
  },
  {
    id: "contact-role", title: "Mark a contact as HR or a hiring manager", on: "contact", needs: ["contacts:update"],
    words: [["mark", "set", "change", "tag", "make", "update", "edit"], ["hr", "hiring manager", "role", "decision maker", "contact's role", "roles"], ["contact", "contacts", "person", "as hr", "as a hiring manager", "as hiring manager", "as decision maker"]], not: ["candidate", "add a role", "new role", "permission", "user", "colleague", "job"],
    steps: [{ at: { role: "button", name: ["Hiring manager", "HR"] }, say: "Press what they are. It is saved at once, and the circle around their initials takes that colour." }],
  },
  {
    id: "contact-left", title: "Mark a contact who left the company", on: "contact", needs: ["contacts:update"],
    words: [["left", "leave", "leaves", "resigned", "still works", "no longer works", "inactive", "moved company"], ["contact", "contacts", "hiring manager", "hr", "client"]], not: ["candidate", "benefit", "benefits"],
    steps: [
      { at: { role: "list", name: "Still works there?" }, say: "Choose No here. Nobody emails them at the old address, and their history stays." },
      { at: { role: "tab", name: "Employment check" }, maybe: true, say: "Not sure? Employment check compares them with their LinkedIn page." }],
  },
];

// A candidate's CVs that may go on a client link, as the server gives them
// (which ones, in what order, and what each one itself shows): only the
// words for the recruiter are made here.
import type { Schemas } from "../../api/client";
import { added, SOURCE_LABEL } from "../documentLabels";

export type ClientCv = Schemas["ClientCv"];

/** Under the candidate's documents, so a CV added, edited or binned anywhere refreshes it too. */
export const clientCvsKey = (candidateId: string) => ["documents", candidateId, "client-cvs"] as const;

const GROUPS: { kind: ClientCv["kind"]; label: string }[] = [
  { kind: "blind", label: "Blind, made by HyPlug" },
  { kind: "formatted", label: "With their name, made by HyPlug" },
  { kind: "edited", label: "Edited in HyPlug" },
  { kind: "uploaded", label: "Uploaded" },
];

/** The CVs by how they came to be, in the server's order; only the groups there are. */
export function cvGroups(cvs: ClientCv[]): { label: string; cvs: ClientCv[] }[] {
  return GROUPS.map((g) => ({ label: g.label, cvs: cvs.filter((c) => c.kind === g.kind) })).filter((g) => g.cvs.length > 0);
}

/** A CV in the list: its file name and what tells it from another of the same name. */
export function cvOption(cv: ClientCv): string {
  const what = cv.kind === "uploaded" ? `${SOURCE_LABEL[cv.source]}${cv.main ? " (main)" : ""}, ` : "";
  return `${cv.fileName} · ${what}${added(cv.createdAt)}`;
}

const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}` : (words[0] ?? ""));

/** What the recruiter must know of a CV before the client gets it; hidden: the client sees the reference, not the name. */
export function cvWarnings(cv: ClientCv, hidden: boolean): string[] {
  const s = cv.shows;
  const contact = [...(s.email ? ["email"] : []), ...(s.phone ? ["phone"] : []), ...(s.linkedIn ? ["LinkedIn profile"] : [])];
  return [
    ...(contact.length > 0 ? [`Shows their ${listed(contact)}: the client could contact them directly.`] : []),
    ...(s.salary ? ["Shows their salary."] : []),
    ...(hidden && s.name ? ["The CV itself shows their name."] : []),
    ...(cv.checked ? [] : [`${contact.length > 0 || s.name || s.salary ? "Part of it" : "It"} could not be checked for their name, contact details or salary: look at it first.`]),
  ];
}

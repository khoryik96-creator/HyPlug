// A candidate's CVs that may go on a client link, as the server gives them
// (which ones, in what order, and what each one itself shows): only the
// words for the recruiter are made here.
import type { Schemas } from "../../api/client";
import { formatWhen } from "../../labels";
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

const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}` : (words[0] ?? ""));

/** Their contact details a CV shows. */
const contactIn = ({ shows: s }: ClientCv) => [...(s.email ? ["email"] : []), ...(s.phone ? ["phone"] : []), ...(s.linkedIn ? ["LinkedIn profile"] : [])];

/**
 * A CV in the list: its file name, its kind and its day. Where that is the same for another of `all` (the same CV
 * made twice in a day), also what each shows and the time it was made, to the second if need be.
 */
export function cvOption(cv: ClientCv, all: ClientCv[]): string {
  const what = (c: ClientCv) => (c.kind === "uploaded" ? `${SOURCE_LABEL[c.source]}${c.main ? " (main)" : ""}, ` : "");
  const plain = (c: ClientCv) => `${c.fileName} · ${what(c)}${added(c.createdAt)}`;
  const twins = all.filter((c) => c.kind === cv.kind && plain(c) === plain(cv));
  if (twins.length < 2) return plain(cv);
  const has = [...(cv.shows.salary ? ["salary"] : []), ...contactIn(cv)];
  const minute = (c: ClientCv) => formatWhen(c.createdAt);
  const time = new Date(cv.createdAt).toLocaleTimeString("en-GB", {
    hour: "2-digit", minute: "2-digit", ...(twins.filter((c) => minute(c) === minute(cv)).length > 1 && { second: "2-digit" }),
  });
  return `${plain(cv)}, ${time}${has.length > 0 ? ` · with ${listed(has)}` : ""}`;
}

/** Said of a CV that shows the client how to reach the candidate; null when it does not. */
export function contactWarning(cv: ClientCv): string | null {
  const contact = contactIn(cv);
  return contact.length > 0 ? `Shows their ${listed(contact)}: the client could contact them directly.` : null;
}

/** What the recruiter must know of a CV before the client gets it; hidden: the client sees the reference, not the name. */
export function cvWarnings(cv: ClientCv, hidden: boolean): string[] {
  const s = cv.shows;
  const contact = contactWarning(cv);
  return [
    ...(contact ? [contact] : []),
    ...(s.salary ? ["Shows their salary."] : []),
    ...(hidden && s.name ? ["The CV itself shows their name."] : []),
    ...(cv.checked ? [] : [`${contact !== null || s.name || s.salary ? "Part of it" : "It"} could not be checked for their name, contact details or salary: look at it first.`]),
  ];
}

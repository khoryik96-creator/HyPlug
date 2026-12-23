// Bola searches and shortlists (1.250.0): a search Bola wrote from what was
// asked ("find data engineers with Snowflake") runs as the recruiter through
// the Candidates page's own search, so only those they may see are found; the
// top ones show under the answer, with Open in search and Save to folder.
// Since 1.254.7 those found are ranked for the role asked for (roleFit.ts).
// Nothing leaves HyPlug: no export, download or file.
import { useEffect } from "react";

import type { Schemas } from "../../api/client";
import { hashParam } from "../../hashQuery";
import { EMPTY, type SearchState } from "../search/candidateSearch";
import { capital, heldLine } from "../search/roleFit";

export type BolaSearchSpec = Schemas["AssistantSearch"];
type Hit = Schemas["CandidateSearchHit"];
type Ranking = Schemas["CandidateRanking"];
type Answer = Schemas["AssistantAnswer"];
type Folder = Schemas["Folder"];

/** The most saved to a folder at once ("all found, up to 50"). */
export const SAVE_MOST = 50;
/** The most written out under the answer (Bola never lists more than 10). */
export const SHOWN = 10;

/**
 * The search's request: one more than SAVE_MOST, to tell "more than 50", ranked
 * for the role asked for (none given, as an older answer or a plain search: the
 * one its words plainly name).
 */
export function searchBody(s: BolaSearchSpec): Schemas["CandidateSearch"] {
  return {
    limit: SAVE_MOST + 1, skillsMatch: "all",
    ...(s.role?.trim() ? { role: s.role.trim() } : { findRole: true }),
    ...(s.boolean?.trim() ? { boolean: s.boolean.trim() } : {}),
    ...(s.location?.trim() ? { location: s.location.trim() } : {}),
  };
}

/**
 * Who was found, in a line. For a role: "Found 23 for business analyst; top
 * 10:", only those it fits (the others are said below); without one, the
 * newest first: "Found more than 50; newest 10:". "Found nobody."
 */
export function foundSummary(n: number, ranking?: Ranking | null): string {
  if (ranking) {
    if (ranking.fits === 0 && ranking.apart === 0) return "Found nobody.";
    if (ranking.fits === 0) return `Found ${ranking.apart.toLocaleString("en")}, but none is a fit for ${ranking.role}.`;
    const found = `Found ${ranking.more ? "more than " : ""}${ranking.fits.toLocaleString("en")} for ${ranking.role}`;
    return ranking.fits > SHOWN ? `${found}; top ${String(SHOWN)}:` : `${found}:`;
  }
  if (n === 0) return "Found nobody.";
  if (n > SAVE_MOST) return `Found more than ${String(SAVE_MOST)}; newest ${String(SHOWN)}:`;
  return n > SHOWN ? `Found ${String(n)}; newest ${String(SHOWN)}:` : `Found ${String(n)}:`;
}

/** The Candidates page with the same boolean, place and role filled in, to refine it there: the same people, in the same order. */
export function searchHref(s: BolaSearchSpec): string {
  const q = new URLSearchParams();
  if (s.boolean?.trim()) q.set("boolean", s.boolean.trim());
  if (s.location?.trim()) q.set("location", s.location.trim());
  if (s.role?.trim()) q.set("role", s.role.trim());
  return `#/candidates?${q.toString()}`;
}

/** The candidates list with one folder open. */
export const folderHref = (folderId: string) => `#/candidates?folder=${encodeURIComponent(folderId)}`;

/** A search given in the address (Open in search), as the advanced search keeps it; null for none. */
export function searchFromHash(empty: SearchState, hash = window.location.hash): SearchState | null {
  const at = hash.indexOf("?");
  if (at < 0) return null;
  const q = new URLSearchParams(hash.slice(at + 1));
  const boolean = q.get("boolean")?.trim() ?? "", location = q.get("location")?.trim() ?? "", role = q.get("role")?.trim() ?? "";
  return boolean || location ? { ...empty, boolean, location, role } : null;
}

/**
 * The Candidates page already open when Bola's Open in search or Open folder
 * is pressed (the route stays): its search becomes the one given, and a folder
 * given shows everyone in it, with no search left over.
 */
export function useBolaAddress(apply: (s: SearchState) => void) {
  useEffect(() => {
    const given = () => {
      const s = searchFromHash(EMPTY);
      if (s) apply(s);
      else if (hashParam("folder")) apply(EMPTY);
    };
    window.addEventListener("hashchange", given);
    return () => { window.removeEventListener("hashchange", given); };
  }, [apply]);
}

/** A link to where the page already is moves nothing: pressing it gives that address again. */
export function giveAgain(href: string) {
  if (window.location.hash === href) window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** "Data Engineer at Synthetic Data Co", the title or company alone, or "". */
export function titleLine(c: Hit["candidate"]): string {
  const title = c.currentTitle?.trim() ?? "", company = c.currentCompany?.trim() ?? "";
  return title && company ? `${title} at ${company}` : title || company;
}

/**
 * How they stand to the role, in one short line: "Far more senior · was
 * Business Analyst until 2014"; for someone who holds it now, or only mentions
 * it, why they were found.
 */
export function roleLine(h: Hit): string {
  const f = h.fit;
  const parts = f ? [f.mismatch ?? "", f.held === "past" ? heldLine(f) : ""].filter(Boolean) : [];
  return parts.length > 0 ? capital(parts.join("\u00a0· ")) : whyLine(h); // the dot never starts a line
}

/** Why they were found, in one short line: the words their CV matched, else where it did, else their profile. */
export function whyLine(h: Hit, most = 110): string {
  const snippet = h.cvSnippet?.replace(/\s+/g, " ").trim();
  if (snippet) {
    const words: string[] = [];
    for (const m of snippet.matchAll(/\[\[(.*?)\]\]/g)) {
      const w = m[1]?.trim() ?? "";
      if (w && !words.some((x) => x.toLowerCase() === w.toLowerCase())) words.push(w);
    }
    if (words.length > 0) return `CV mentions ${words.slice(0, 5).join(", ")}`;
    const plain = snippet.replace(/\[\[|\]\]/g, "");
    return `CV: “${plain.length > most ? `${plain.slice(0, most - 1).trimEnd()}…` : plain}”`;
  }
  return h.matchedIn.includes("profile") ? "Their profile matches the search" : "";
}

/**
 * "That folder": the one saved to last in this chat before the answer
 * `before` (answers newest first), never one saved after it; with no
 * `before`, in the whole chat.
 */
export function lastFolder(answers: Answer[] | undefined, before?: string): string | undefined {
  const list = answers ?? [];
  const at = before === undefined ? -1 : list.findIndex((a) => a.id === before);
  if (before !== undefined && at < 0) return undefined; // not in this chat
  for (const a of list.slice(at + 1)) {
    const id = [...a.actions].reverse().find((x) => x.folderId)?.folderId;
    if (id) return id;
  }
  return undefined;
}

/** A name as compared: any dash a hyphen, spaces as one, any case ("Data engineers – Snowflake" is "data engineers - snowflake"). */
const sameName = (s: string) => s.replace(/\s*[-\u2010-\u2015\u2212]\s*/g, " - ").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The folder an offer means: the one named (by its name, their own before a
 * colleague's shared with them), else the chat's last, else none.
 */
export function pickFolder(folders: Folder[], named?: string | null, last?: string): Folder | undefined {
  const called = named ? folders.filter((f) => sameName(f.name) === sameName(named)) : [];
  return called.find((f) => f.mine) ?? called[0] ?? folders.find((f) => f.id === last);
}

/** The folder an offer names; null for none or "that folder" (the chat's last). */
export function namedFolder(folder?: string | null): string | null {
  const f = (folder ?? "").trim();
  return f === "" || /^(that|the|this|same|my|our)( same)? folder$/i.test(f) ? null : f;
}

// Words a plain "search …" carries that are no part of what is searched for.
const FILLER = new Set(["a", "an", "the", "for", "of", "in", "at", "with", "and", "who", "that", "has", "have", "having", "know", "knows",
  "knowing", "some", "any", "all", "me", "my", "our", "please", "candidates", "candidate", "people", "person", "someone", "anyone",
  "experience", "experienced", "skills", "skilled", "years", "year", "yrs", "hyplug", "plus"]);

/**
 * Without the AI (switched off): "search data engineer snowflake" or "find data
 * engineers with Snowflake" as a plain search of those words, each to be found
 * (a plural also as its singular, "BAs" as BA); null for anything else.
 */
export function plainSearch(said: string): BolaSearchSpec | null {
  const m = /^\s*(?:please\s+)?(?:search|find|look)\s+(?:for\s+)?(.+?)[.!?]*\s*$/i.exec(said);
  if (!m?.[1] || said.trim().startsWith("/")) return null;
  const words = m[1].split(/[\s,;]+/).map((w) => w.replace(/[^\p{L}\p{N}+#.-]/gu, "")).filter((w) => w && !FILLER.has(w.toLowerCase()) && !/^\d+\+?$/.test(w))
    .map((w) => (/^[A-Z]{2,5}s$/.test(w) ? w.slice(0, -1).toLowerCase() : /^[a-z]{4,}s$/i.test(w) && !/(ss|us|is|ics)$/i.test(w) ? `${w.slice(0, -1).toLowerCase()}*` : w.toLowerCase()));
  return words.length > 0 ? { boolean: words.join(" ").slice(0, 1000) } : null;
}

/** A name for a new folder of a plain search: its words, the first one capitalised. */
export function nameOf(s: BolaSearchSpec): string {
  const text = [s.boolean ?? "", s.location ?? ""].join(" ").replace(/[()"*]/g, "").replace(/\s+/g, " ").trim().slice(0, 100);
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Bola's search";
}

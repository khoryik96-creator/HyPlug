// Lead finder's words: its sites, countries, depths and filter choices.
import type { Permission, Schemas } from "../api/client";
import { regionName } from "../labels";
import { ALL_COUNTRIES } from "./countries";

export type Portal = Schemas["LeadFinderPortal"];
export type Filters = Schemas["LeadFinderFilters"];

/** The sites Lead finder looks on (1.164.0): LinkedIn and JobStreet, until another is wanted. */
export const DEFAULT_PORTALS: Portal[] = ["jobstreet", "linkedin"];

/** The countries offered as buttons (any other is picked from the list, or typed); APAC is the whole region. */
export const FINDER_COUNTRIES = ["Malaysia", "Singapore", "Indonesia", "Philippines", "Brunei", "Thailand", "Vietnam", "APAC"];

/** The countries JobStreet has a site for; its ads for work in any other are on these. */
export const JOBSTREET_COUNTRIES = ["Malaysia", "Singapore", "Indonesia", "Philippines"];

/** The most places one search may have. */
export const MAX_PLACES = 12;
/** How many of them, the first, its internet searches are made for (the server's WebQueries). */
export const INTERNET_PLACES = 3;

// A country as job ads write it, where the browser's name for it is longer or another ("Hong Kong SAR China").
const AS_ADS_SAY: Record<string, string> = {
  CD: "DR Congo", CG: "Congo", CI: "Ivory Coast", HK: "Hong Kong", MM: "Myanmar", MO: "Macau", PS: "Palestine", TR: "Turkey",
};
/** The place a search is given for a country picked from a list: "Saudi Arabia". */
export const placeName = (code: string) => AS_ADS_SAY[code] ?? regionName(code) ?? code;

/** Every country a search can be given but these, by name. */
export function otherPlaces(than: string[]): string[] {
  return ALL_COUNTRIES.map(placeName).filter((n) => !than.includes(n)).sort((a, b) => a.localeCompare(b));
}

export const FINDER_DEPTH: Record<Schemas["LeadFinderDepth"], string> = {
  quick: "Quick (20 results)", standard: "Standard (40)", thorough: "Thorough (60)",
};

export const SENIORITY: Record<NonNullable<Filters["seniority"]>, string> = {
  entry: "Fresh graduate / entry level", junior: "Junior / executive", senior: "Senior / specialist", lead: "Lead / manager", head: "Head / director / VP",
};
export const WORK_SETUP: Record<NonNullable<Filters["workSetup"]>, string> = { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" };
export const EMPLOYMENT: Record<NonNullable<Filters["employmentType"]>, string> = {
  permanent: "Permanent", contract: "Contract", internship: "Internship / graduate", part_time: "Part-time",
};
export const POSTED_WITHIN = [7, 14, 30] as const;

/** Countries typed in, comma separated: each once (any case), with the chosen ones first. */
export function countriesOf(chosen: string[], typed: string): string[] {
  const out: string[] = [];
  for (const c of [...chosen, ...typed.split(/[,;\n]+/)]) {
    const t = c.trim().replace(/\s+/g, " ");
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
  }
  return out.slice(0, MAX_PLACES);
}

/** May use Lead finder: manage leads, and read candidates and their CVs. */
export const canFindLeads = (permissions: Permission[]) =>
  (["leads:manage", "candidates:read", "documents:read"] as Permission[]).every((p) => permissions.includes(p));

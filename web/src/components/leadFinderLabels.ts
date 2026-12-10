// Lead finder's words: its sites, countries, depths and filter choices.
import type { Permission, Schemas } from "../api/client";

export type Portal = Schemas["LeadFinderPortal"];
export type Filters = Schemas["LeadFinderFilters"];

/** CV Studio's sites, in its order. */
export const FINDER_PORTAL: Record<Portal, string> = {
  jobstreet: "JobStreet", linkedin: "LinkedIn Jobs", foundit: "Monster/Foundit", indeed: "Indeed", glassdoor: "Glassdoor",
  hiredly: "Hiredly", jobsdb: "JobsDB", mycareersfuture: "MyCareersFuture", kalibrr: "Kalibrr", company_careers: "Company careers",
  other: "Other sites",
};
/** The sites Lead finder looks on (1.164.0): LinkedIn and JobStreet, until another is wanted. */
export const DEFAULT_PORTALS: Portal[] = ["jobstreet", "linkedin"];

/** The countries offered as buttons (any other can be typed); APAC is the whole region. */
export const FINDER_COUNTRIES = ["Malaysia", "Singapore", "Indonesia", "Philippines", "Brunei", "Thailand", "Vietnam", "APAC"];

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
  return out.slice(0, 12);
}

/** May use Lead finder: manage leads, and read candidates and their CVs. */
export const canFindLeads = (permissions: Permission[]) =>
  (["leads:manage", "candidates:read", "documents:read"] as Permission[]).every((p) => permissions.includes(p));

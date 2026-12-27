// The ready-made views of the three lists: what recruiters look for most,
// each a set of the list's own filters. One that needs something the person
// may not see, or a role or category the agency has taken away, is left out.
import { EMPTY, type SearchState } from "../../search/candidateSearch";
import { type CompanyFilters, NO_COMPANY_FILTERS } from "../companyFilters";
import { type ContactFilters, NO_CONTACT_FILTERS } from "../contactFilters";
import type { ReadyView } from "./views";

/** A candidate, then a contact or company, nobody was in touch with for so long. */
const QUIET_PEOPLE = 90, QUIET_CLIENTS = 60;

type May = { notes: boolean; jobs: boolean; pipeline: boolean; leads: boolean };
type Offered = { key: string; label: string }[];

const when = <F>(ok: boolean, key: string, label: string, filters: F): ReadyView<F>[] => (ok ? [{ key, label, filters }] : []);
const quiet = <F>(may: May, filters: F) => when(may.notes, "quiet", `Quiet for ${String(QUIET_CLIENTS)} days`, filters);

export const candidateViews = (may: May): ReadyView<SearchState>[] => [
  { key: "all", label: "All", filters: EMPTY },
  { key: "looking", label: "Looking out", filters: { ...EMPTY, availability: ["looking"] } },
  { key: "soon", label: "Free within a month", filters: { ...EMPTY, noticeMaxDays: 30 } },
  ...when(may.jobs && may.pipeline, "on_job", "On a job now", { ...EMPTY, onJob: true }),
  ...when(may.notes, "quiet", `Not spoken to in ${String(QUIET_PEOPLE)} days`, { ...EMPTY, quietDays: QUIET_PEOPLE }),
];

/** One for each of these the agency has, named as it calls them (or shorter). */
const each = <F>(offered: Offered, keys: [key: string, short?: string][], filters: (key: string) => F): ReadyView<F>[] =>
  keys.flatMap(([key, short]) => offered.filter((o) => o.key === key).map((o) => ({ key, label: short ?? o.label, filters: filters(key) })));

export const contactViews = (may: May, roles: Offered): ReadyView<ContactFilters>[] => [
  { key: "all", label: "All", filters: NO_CONTACT_FILTERS },
  ...each(roles, [["hr"], ["hiring_manager", "Hiring managers"]], (role) => ({ ...NO_CONTACT_FILTERS, role })),
  ...when(may.jobs, "open_jobs", "With open jobs", { ...NO_CONTACT_FILTERS, status: "active" as const, withOpenJobs: true }),
  ...quiet(may, { ...NO_CONTACT_FILTERS, quietDays: QUIET_CLIENTS }),
  { key: "left", label: "Has left", filters: { ...NO_CONTACT_FILTERS, status: "left" } },
];

export const companyViews = (may: May, categories: Offered): ReadyView<CompanyFilters>[] => [
  { key: "all", label: "All", filters: NO_COMPANY_FILTERS },
  ...each(categories, [["signed_client", "Signed"], ["vip_client", "VIP"], ["prospective_client", "Prospects"]], (category) => ({ ...NO_COMPANY_FILTERS, category })),
  ...when(may.leads && may.jobs, "hiring", "Hiring, no job with us", { ...NO_COMPANY_FILTERS, hiringElsewhere: true }),
  ...quiet(may, { ...NO_COMPANY_FILTERS, quietDays: QUIET_CLIENTS }),
];

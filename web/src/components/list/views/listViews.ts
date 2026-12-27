// The views of each of the three lists: which it offers this person, and how
// the server counts them.
import { api, type Schemas, unwrap } from "../../../api/client";
import { candidatesKey, companiesKey, contactsKey } from "../../../api/keys";
import type { FolderView } from "../../folders/FolderView";
import { EMPTY, type SearchState, toBody } from "../../search/candidateSearch";
import { useCan } from "../../useCan";
import { useFieldSettings } from "../../useFieldSettings";
import { type CompanyFilters, companyFilter, NO_COMPANY_FILTERS } from "../companyFilters";
import { contactFilter, type ContactFilters, NO_CONTACT_FILTERS } from "../contactFilters";
import { candidateViews, companyViews, contactViews } from "./readyViews";
import { type Counted, useListViews } from "./useListViews";
import type { Shown } from "./views";

type Given<F> = { shown: Shown<F>; show: (s: Shown<F>) => void; folders: Pick<FolderView, "on" | "list">; /** The list has come. */ listed: boolean };

const useMay = () => ({ notes: useCan("notes:read"), jobs: useCan("jobs:read"), pipeline: useCan("pipeline:read"), leads: useCan("leads:read") });

/** Whether a view's folder is there no more (or folders are not for them). */
const gone = (folders: Given<unknown>["folders"]) => (id: string) => !folders.on || (folders.list !== undefined && !folders.list.some((f) => f.id === id));

const owned = <F>({ owners }: Counted<F>) => (owners.length > 0 ? { owners: owners as Schemas["ContactFilter"]["owners"] } : {});

export function useCandidateViews({ folders, ...given }: Given<SearchState>) {
  return useListViews({
    ...given, kind: "candidate", listKey: candidatesKey, ready: candidateViews(useMay()), none: EMPTY, folderGone: gone(folders),
    count: async (views) => unwrap(await api.POST("/v1/candidates/counts", {
      body: { searches: views.map((v) => toBody(v.filters, "", v.owners, undefined, "newest", v.folder ?? undefined)) },
    })).counts,
  });
}

export function useContactViews({ folders, ...given }: Given<ContactFilters>) {
  const roles = useFieldSettings().options("contact_role");
  return useListViews({
    ...given, kind: "contact", listKey: contactsKey, ready: contactViews(useMay(), roles), none: NO_CONTACT_FILTERS, folderGone: gone(folders),
    count: async (views) => unwrap(await api.POST("/v1/contacts/counts", { body: { filters: views.map((v) => ({ ...contactFilter(v.filters, v.folder), ...owned(v) })) } })).counts,
  });
}

export function useCompanyViews({ folders, ...given }: Given<CompanyFilters>) {
  const categories = useFieldSettings().options("company_category");
  return useListViews({
    ...given, kind: "company", listKey: companiesKey, ready: companyViews(useMay(), categories), none: NO_COMPANY_FILTERS, folderGone: gone(folders),
    count: async (views) => unwrap(await api.POST("/v1/companies/counts", { body: { filters: views.map((v) => ({ ...companyFilter(v.filters, v.folder), ...owned(v) })) } })).counts,
  });
}

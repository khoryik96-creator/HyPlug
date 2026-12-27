// What a list says beside its rows and asks for all of them in one go (when
// each was last in touch, how things stand with a company), a page of rows at
// a time: a longer list asks only for the rows it gained.
import { useQueries } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidatesKey, companiesKey, contactsKey } from "../../api/keys";
import { useCan } from "../useCan";

/** What came for a record: undefined while it is not known, null when there is nothing. */
export type ById<T> = (id: string) => T | null | undefined;

/** The most asked for at once (the API takes 200). */
const PAGE = 100;

function useByIds<T extends { id: string }>(key: readonly string[], ids: string[], enabled: boolean, read: (ids: string[]) => Promise<T[]>): ById<T> {
  const unique = [...new Set(ids)];
  const groups: string[][] = [];
  for (let i = 0; i < unique.length; i += PAGE) groups.push(unique.slice(i, i + PAGE).sort());
  const known = useQueries({
    queries: groups.map((group) => ({
      queryKey: [...key, group],
      enabled,
      queryFn: async () => new Map<string, T | null>([...group.map((id) => [id, null] as const), ...(await read(group)).map((x) => [x.id, x] as const)]),
      placeholderData: (before: Map<string, T | null> | undefined) => before, // no flicker while a longer list is read
    })),
    combine: (results) => new Map(results.flatMap((r) => [...(r.data ?? [])])),
  });
  return (id) => known.get(id);
}

export type LastContact = Schemas["LastContacts"]["items"][number];
const LISTS = { candidate: candidatesKey, contact: contactsKey, company: companiesKey } as const;

/** When each was last in touch, by a call, a message, a meeting, a note or an email (for those who may read notes). */
export function useLastContacts(kind: keyof typeof LISTS, ids: string[], wanted: boolean): ById<LastContact> {
  const may = useCan("notes:read");
  return useByIds([...LISTS[kind], "last-contacts"], ids, wanted && may,
    async (group) => unwrap(await api.POST("/v1/notes/last-contacts", { body: { subjectType: kind, ids: group } })).items);
}

export type CompanyFacts = Schemas["CompanyFacts"];

/** Each company's open jobs, those placed there, its job ads out and its fee: null where one may not see it. */
export function useCompanyFacts(ids: string[], wanted: boolean): ById<CompanyFacts> {
  const may = useCan("companies:read");
  return useByIds([...companiesKey, "facts"], ids, wanted && may,
    async (group) => unwrap(await api.POST("/v1/companies/facts", { body: { ids: group } })).items);
}

import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { api, type Schemas, unwrap } from "../api/client";
import { IndustryBox } from "./industries/IndustryBox";
import { type Category, namesOf } from "./industries/names";
import { errorText, refusedText } from "./refused";
import { searchable } from "./searchable";
import "./industries.css";

export type { Category };
export type IndustryChoices = Schemas["IndustrySelections"];
export const industryKey = ["industries"] as const;
/** The catalogue with how many records use each category (Settings only: counting is slow with many records). */
export const industryCountsKey = ["industries", "counts"] as const;
export const useIndustries = (counts = false) => useQuery({
  queryKey: counts ? industryCountsKey : industryKey,
  queryFn: async () => unwrap(await api.GET("/v1/industries", { params: { query: counts ? { counts: true } : {} } })),
});
export const categoryLabel = (item: Category, items: Category[]) => {
  const parent = items.find((i) => i.id === item.parentId);
  return parent ? `${parent.label} / ${item.label}` : item.label;
};
export const categoryMatches = (item: Category, search: string) => searchable([item.label, ...item.aliases].join(" ")).includes(searchable(search));

/**
 * The Industries field of a form (a company's, a candidate added by hand; on their page: QuickIndustries): one box
 * with the industries chosen, by their short names, and the list to choose from under it. legacy: the words an older
 * record has instead of a choice from the list. error: what the save said about it. Save validation runs in Go.
 */
export function IndustryPicker({ value, legacy, onChange, required = false, error }: {
  value?: IndustryChoices; legacy: string; onChange: (value: IndustryChoices, label: string) => void; required?: boolean; error?: string | undefined;
}) {
  const query = useIndustries();
  const id = useId();
  const data = query.data;
  const said = error && <small id={`${id}-error`} className="error">{error}</small>;
  // A role that may not read the company's lists fills in the rest of the form: said plainly, not as a failure to retry.
  const refused = refusedText(query.error);
  if (!data && refused) return <div className="industry-field"><p className="muted small">Industries &amp; subindustries{legacy && `: ${legacy}`}. {refused}</p>{said}</div>;
  const choices = value ?? { catalogueVersion: data?.version ?? 0, ids: [] };
  const change = (ids: string[], primaryId?: string) => {
    if (!data) return;
    const selected = data.items.find((i) => i.id === primaryId);
    const root = selected?.parentId ? data.items.find((i) => i.id === selected.parentId) : selected;
    onChange({ catalogueVersion: data.version, ids, ...(primaryId ? { primaryId } : {}) }, root?.label ?? "");
  };
  const toggle = (one: string) => {
    const ids = choices.ids.includes(one) ? choices.ids.filter((i) => i !== one) : [...choices.ids, one];
    change(ids, choices.primaryId === one ? ids[0] : choices.primaryId ?? ids[0]);
  };
  return (
    <div className="field industry-field">
      <label htmlFor={id}>{required ? "Industries *" : "Industries"}</label>
      {data ? (
        <IndustryBox id={id} names={namesOf(data.items)} choices={choices} required={required} invalid={!!error} describedBy={error ? `${id}-error` : undefined}
          onToggle={toggle} onCurrent={(one) => { change(choices.ids, one); }} />
      ) : (
        <div className="industry-box off">
          <input id={id} type="search" disabled placeholder={query.error ? "The list could not be loaded" : "Loading industries…"} />
          {query.error && <button type="button" className="link" aria-label="Retry industry catalogue" onClick={() => { void query.refetch(); }}>Retry</button>}
        </div>
      )}
      {query.error && <small className="error" role="alert">{errorText(query.error)}</small>}
      {choices.ids.length === 0 && legacy && <small className="muted">Existing industry: {legacy}</small>}
      {data && choices.catalogueVersion !== data.version && (
        <small role="status" className="muted">The industry catalogue changed. Review your selections. <button type="button" className="link" onClick={() => { change(choices.ids, choices.primaryId); }}>Use updated catalogue</button></small>
      )}
      {said}
    </div>
  );
}

export function IndustrySummary({ value, legacy }: { value?: IndustryChoices; legacy?: string | null }) {
  const query = useIndustries();
  if (!value?.ids.length || !query.data) return <>{legacy ?? "—"}</>;
  const names = namesOf(query.data.items);
  return <div className="industry-selections">{value.ids.map((id) => {
    const i = names.get(id);
    return <span key={id} title={i?.path}>{i?.short ?? "Removed category"}{i?.apart && <small className="muted"> {i.apart}</small>}{id === value.primaryId && <small> · Current</small>}{i?.retired && <small> · Retired</small>}</span>;
  })}</div>;
}

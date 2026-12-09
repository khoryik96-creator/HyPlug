// Lead finder › More options: notes about the candidate, industry, how many
// results, and the named filters (CV Studio's).
import type { Schemas } from "../api/client";
import { keysOf } from "../labels";
import { EMPLOYMENT, type Filters, FINDER_DEPTH, POSTED_WITHIN, SENIORITY, WORK_SETUP } from "./leadFinderLabels";

export type Options = { context: string; industry: string; depth: Schemas["LeadFinderDepth"]; filters: Filters };
export const NO_OPTIONS: Options = { context: "", industry: "", depth: "standard", filters: {} };

export function LeadFinderOptions({ value: o, onChange }: { value: Options; onChange: (o: Options) => void }) {
  const set = <K extends keyof Options>(k: K, v: Options[K]) => { onChange({ ...o, [k]: v }); };
  const filter = <K extends keyof Filters>(k: K, v: Filters[K] | "") => {
    // An emptied filter is left out, not sent empty.
    const next: Filters = Object.fromEntries(Object.entries({ ...o.filters, [k]: v }).filter(([, x]) => x !== ""));
    set("filters", next);
  };
  const text = (k: "mustHave" | "exclude" | "includeCompanies" | "excludeCompanies", label: string, hint: string) => (
    <label className="field">{label}
      <input value={o.filters[k] ?? ""} maxLength={300} placeholder={hint} onChange={(e) => { filter(k, e.target.value); }} />
    </label>
  );
  return (
    <details className="finder-options">
      <summary>More options: notes, filters, how many results</summary>
      <div className="finder-options-body">
        <label className="field">Notes about the candidate
          <textarea rows={2} maxLength={2000} value={o.context} placeholder="What they want next, what they do best (amounts of money are left out)"
            onChange={(e) => { set("context", e.target.value); }} />
        </label>
        <div className="finder-grid">
          <label className="field">Industry
            <input value={o.industry} maxLength={200} placeholder="e.g. Banking" onChange={(e) => { set("industry", e.target.value); }} />
          </label>
          <label className="field">How many results
            <select value={o.depth} onChange={(e) => { set("depth", e.target.value as Options["depth"]); }}>
              {keysOf(FINDER_DEPTH).map((d) => <option key={d} value={d}>{FINDER_DEPTH[d]}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="finder-filters">
          <legend>Filters</legend>
          <div className="finder-grid">
            {text("mustHave", "Must-have words", "e.g. SQL, Databricks")}
            {text("exclude", "Leave out ads with", "e.g. night shift")}
          </div>
          <div className="finder-grid four">
            <label className="field">Seniority
              <select value={o.filters.seniority ?? ""} onChange={(e) => { filter("seniority", e.target.value as Filters["seniority"] | ""); }}>
                <option value="">Any level</option>
                {keysOf(SENIORITY).map((k) => <option key={k} value={k}>{SENIORITY[k]}</option>)}
              </select>
            </label>
            <label className="field">Posted
              <select value={o.filters.postedWithinDays ?? ""} onChange={(e) => { filter("postedWithinDays", e.target.value ? Number(e.target.value) as Filters["postedWithinDays"] : ""); }}>
                <option value="">Any date</option>
                {POSTED_WITHIN.map((d) => <option key={d} value={d}>Within {d} days</option>)}
              </select>
            </label>
            <label className="field">Work setup
              <select value={o.filters.workSetup ?? ""} onChange={(e) => { filter("workSetup", e.target.value as Filters["workSetup"] | ""); }}>
                <option value="">Any setup</option>
                {keysOf(WORK_SETUP).map((k) => <option key={k} value={k}>{WORK_SETUP[k]}</option>)}
              </select>
            </label>
            <label className="field">Employment type
              <select value={o.filters.employmentType ?? ""} onChange={(e) => { filter("employmentType", e.target.value as Filters["employmentType"] | ""); }}>
                <option value="">Any type</option>
                {keysOf(EMPLOYMENT).map((k) => <option key={k} value={k}>{EMPLOYMENT[k]}</option>)}
              </select>
            </label>
          </div>
          <div className="finder-grid">
            {text("includeCompanies", "Prefer companies or industries", "e.g. bank, Petronas")}
            {text("excludeCompanies", "Leave out companies or industries", "e.g. Acme")}
          </div>
        </fieldset>
      </div>
    </details>
  );
}

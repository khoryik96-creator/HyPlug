// The advanced candidate search: a boolean search of their CVs and profiles,
// and dropdowns to narrow by status, work authorization, where they are
// from and live, source, industry, IT skills, specialization, certifications,
// notice and expected salary; and whose they are (the owner, kept in the
// page's address).
import { type ReactNode, useState } from "react";

import { countryName } from "../../labels";
import { AVAILABILITY } from "../candidateLook";
import { useCan } from "../useCan";
import { useFieldSettings } from "../useFieldSettings";
import { useUsedValues } from "../useUsedValues";
import { booleanTokens, EMPTY, NOTICE_CHOICES, type SearchState, UPDATED_CHOICES, WORK_KINDS } from "./candidateSearch";
import { type Category, categoryLabel, useIndustries } from "../IndustryPicker";
import { FilterSelect } from "./ListFilters";
import { MultiSelect } from "./MultiSelect";
import { QuietFilter } from "./QuietFilter";
import { SearchWriter } from "./SearchWriter";
import { countryGroups, type Fav, useFavourites } from "../favourites";
import { OwnerFilter, type Owners } from "../OwnerFilter";

export function AdvancedSearch({ value, canSeeSalary, onSearch, onClose, owners = [], meId }: {
  value: SearchState;
  canSeeSalary: boolean;
  /** The search, and the owners chosen (none: anyone's). */
  onSearch: (s: SearchState, owners: Owners) => void;
  onClose: () => void;
  owners?: Owners;
  meId?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [whose, setWhose] = useState(owners);
  // The search's own boolean (the AI's, say), to check and change before searching; once shown it stays.
  const [showBoolean, setShowBoolean] = useState(value.boolean.trim() !== "");
  return (
    <form className="panel power-search-search" aria-label="Advanced search" onSubmit={(e) => { e.preventDefault(); onSearch(draft, whose); }}>
      <div className="power-search-head">
        <h3>Advanced search</h3>
        <button type="button" className="link" onClick={onClose}>Close</button>
      </div>
      <SearchWriter draft={draft} onWritten={(s) => { setDraft(s); if (s.boolean.trim()) setShowBoolean(true); }} />
      {showBoolean && <BooleanField value={draft.boolean} onChange={(boolean) => { setDraft((d) => ({ ...d, boolean })); }} />}
      {!showBoolean && <BooleanTips />}{/* the boolean box has its own */}
      <SearchFields draft={draft} setDraft={setDraft} canSeeSalary={canSeeSalary}
        lead={<OwnerFilter value={whose} onChange={setWhose} meId={meId} />} end={<LatelyFilters draft={draft} setDraft={setDraft} />} />
      <div className="power-search-actions">
        <button type="submit">Search</button>
        <button type="button" className="link" onClick={() => { setDraft(EMPTY); setWhose([]); onSearch(EMPTY, []); }}>Clear all</button>
      </div>
    </form>
  );
}

/** The boolean box, and how it is read (or how to write one). */
export function BooleanField({ value, onChange, label = "Boolean search", note = "in their CVs and profiles" }: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  note?: string;
}) {
  return (
    <>
      <label className="power-search-boolean">
        <span className="power-search-label">{label} <span className="muted small">{note}</span></span>
        <input value={value} placeholder="SAP AND (BW OR BPC) NOT internship" spellCheck={false}
          onChange={(e) => { onChange(e.target.value); }} />
      </label>
      {value.trim() ? (
        <p className="bool-preview" aria-label="How it is read">
          {booleanTokens(value).map((t, i) => <span key={i} className={`bool-${t.kind}`}>{t.text}</span>)}
        </p>
      ) : <BooleanTips />}
    </>
  );
}

/** How to write a boolean (the search box above the list reads one). */
export function BooleanTips() {
  return (
    <p className="muted small power-search-help">
      <b>AND</b> both · <b>OR</b> either · <b>NOT</b> or <b>-word</b> leaves out · <b>( )</b> groups · <b>&quot;exact phrase&quot;</b> · <b>manag*</b> any ending.
      Words side by side must all appear.
    </p>
  );
}

/** Whether they are on a job now and how long nobody spoke to them, for those who may see jobs and notes. */
function LatelyFilters({ draft, setDraft }: { draft: SearchState; setDraft: (f: (d: SearchState) => SearchState) => void }) {
  const mayJobs = useCan("jobs:read"), mayPipeline = useCan("pipeline:read"), mayNotes = useCan("notes:read");
  return (
    <>
      {mayJobs && mayPipeline && (
        <FilterSelect label="Jobs" value={draft.onJob ? "on" : ""} onChange={(v) => { setDraft((d) => ({ ...d, onJob: v === "on" })); }}>
          <option value="">Any</option>
          <option value="on">On a job now</option>
        </FilterSelect>
      )}
      {mayNotes && <QuietFilter label="Not spoken to in" value={draft.quietDays} onChange={(quietDays) => { setDraft((d) => ({ ...d, quietDays })); }} />}
    </>
  );
}

/** The dropdowns of a search: status, work authorization, where they are from and live, and the rest. */
export function SearchFields({ draft, setDraft, canSeeSalary, lead, end }: {
  draft: SearchState;
  setDraft: (f: (d: SearchState) => SearchState) => void;
  canSeeSalary: boolean;
  /** A field before the rest (the candidate list's Owner). */
  lead?: ReactNode;
  /** Fields after the rest. */
  end?: ReactNode;
}) {
  const used = useUsedValues();
  const industries = useIndustries();
  const fs = useFieldSettings();
  const favs = useFavourites();
  // Every country: the person's favourites (or the usual ones) first, then the rest by name.
  const countries = (chosen: string[]) => {
    const g = countryGroups(undefined);
    return [...new Set([...g.top, ...g.rest, ...chosen])].map((c) => ({ value: c, label: countryName(c) }));
  };
  const set = <K extends keyof SearchState>(k: K) => (v: SearchState[K]) => { setDraft((d) => ({ ...d, [k]: v })); };
  const plain = (vs: string[]) => vs.map((v) => ({ value: v, label: v }));
  // Values already in use, plus any chosen before that are no longer used.
  const withChosen = (vs: string[], chosen: string[]) => plain([...new Set([...vs, ...chosen])]);
  // A Settings list first (its order), then words candidates already have, then any chosen before.
  const fromList = (name: "it_skill" | "specialization" | "certification", vs: string[], chosen: string[]) => {
    const listed = fs.options(name).map((o) => o.label);
    const seen = new Set(listed.map((l) => l.toLowerCase()));
    return plain([...listed, ...[...new Set([...vs, ...chosen])].filter((v) => !seen.has(v.toLowerCase()))]);
  };
  return (
    <div className="power-search-grid">
      {lead}
      <MultiSelect label="Status" choices={Object.entries(AVAILABILITY).map(([v, a]) => ({ value: v, label: a.label }))}
        value={draft.availability} onChange={(v) => { set("availability")(v as SearchState["availability"]); }} />
      <MultiSelect label="Work authorization" choices={WORK_KINDS} value={draft.workAuthorization}
        onChange={(v) => { set("workAuthorization")(v as SearchState["workAuthorization"]); }} />
      <MultiSelect label="Nationality" choices={countries(draft.nationality)} value={draft.nationality} onChange={set("nationality")} fav={favs.of("country")} />
      <MultiSelect label="Lives in" choices={countries(draft.residence)} value={draft.residence} onChange={set("residence")} fav={favs.of("country")} />
      <MultiSelect label="Source" choices={fs.options("candidate_source").map((o) => ({ value: o.key, label: o.label }))}
        value={draft.source} onChange={set("source")} />
      {industries.data ? <IndustryFilters items={industries.data.items} value={draft.industry} onChange={set("industry")} fav={favs.of("industry")} />
        : <MultiSelect label="Industry" align="end" choices={withChosen(used.industries, draft.industry)} value={draft.industry} onChange={set("industry")} />}
      <div className="power-search-skills">
        <MultiSelect label="IT skills" choices={fromList("it_skill", used.skills, draft.skills)} value={draft.skills} onChange={set("skills")} fav={favs.of("itSkill")} />
        {draft.skills.length > 1 && (
          <div className="seg" role="group" aria-label="Skills needed">
            <button type="button" aria-pressed={draft.skillsMatch === "all"} onClick={() => { set("skillsMatch")("all"); }}>All</button>
            <button type="button" aria-pressed={draft.skillsMatch === "any"} onClick={() => { set("skillsMatch")("any"); }}>Any</button>
          </div>
        )}
      </div>
      <MultiSelect label="Specialization" choices={fromList("specialization", used.specializations, draft.specialization)}
        value={draft.specialization} onChange={set("specialization")} fav={favs.of("specialization")} />
      <MultiSelect label="Certifications" choices={fromList("certification", used.certifications, draft.certifications)}
        value={draft.certifications} onChange={set("certifications")} fav={favs.of("certification")} />
      <MultiSelect label="Tags" choices={withChosen(used.tags, draft.tags)} value={draft.tags} onChange={set("tags")} />
      <label className="power-search-field"><span className="multi-label">Location</span>
        <input value={draft.location} placeholder="e.g. Petaling Jaya" onChange={(e) => { set("location")(e.target.value); }} />
      </label>
      <label className="power-search-field"><span className="multi-label">Notice period</span>
        <select value={draft.noticeMaxDays ?? ""} onChange={(e) => { set("noticeMaxDays")(e.target.value === "" ? null : Number(e.target.value)); }}>
          <option value="">Any</option>
          {NOTICE_CHOICES.map((n) => <option key={n.days} value={n.days}>{n.label}</option>)}
        </select>
      </label>
      {canSeeSalary && (
        <label className="power-search-field"><span className="multi-label">Expects at most (RM / month)</span>
          <input inputMode="decimal" value={draft.salaryMax} placeholder="e.g. 12000" onChange={(e) => { set("salaryMax")(e.target.value); }} />
        </label>
      )}
      <label className="power-search-field"><span className="multi-label">Profile updated</span>
        <select value={draft.updatedWithinDays ?? ""} onChange={(e) => { set("updatedWithinDays")(e.target.value === "" ? null : Number(e.target.value)); }}>
          <option value="">Any time</option>
          {UPDATED_CHOICES.map((u) => <option key={u.days} value={u.days}>{u.label}</option>)}
        </select>
      </label>
      {end}
    </div>
  );
}

/**
 * Industry, then subindustry: two dropdowns writing one filter. An industry
 * alone matches its subindustries too (the server includes them); the
 * subindustry list narrows to the industries chosen. Retired entries are
 * offered only while chosen.
 */
function IndustryFilters({ items, value, onChange, fav }: { items: Category[]; value: string[]; onChange: (v: string[]) => void; fav: Fav }) {
  const offered = (i: Category) => !i.retired || value.includes(i.id);
  const label = (i: Category, text: string) => text + (i.retired ? " · Retired" : "");
  const roots = items.filter((i) => !i.parentId && offered(i));
  const rootIds = new Set(items.filter((i) => !i.parentId).map((i) => i.id));
  const chosenRoots = value.filter((v) => rootIds.has(v));
  // Sorted as read, whatever dash a label uses ("FSI – Banking" with "FSI - Insurance").
  const byLabel = (a: Category, b: Category) => categoryLabel(a, items).replace(/[‐-―−]/g, "-").localeCompare(categoryLabel(b, items).replace(/[‐-―−]/g, "-"));
  const subs = items.filter((i) => i.parentId && offered(i) && (chosenRoots.length === 0 || chosenRoots.includes(i.parentId) || value.includes(i.id))).sort(byLabel);
  const chosenSubs = value.filter((v) => !rootIds.has(v));
  return (
    <>
      <MultiSelect label="Industry" choices={roots.map((i) => ({ value: i.id, label: label(i, i.label) }))}
        value={chosenRoots} onChange={(v) => { onChange([...v, ...chosenSubs]); }} fav={fav} />
      <MultiSelect label="Subindustry" align="end"
        choices={subs.map((i) => ({ value: i.id, label: label(i, chosenRoots.length === 1 ? i.label : categoryLabel(i, items)) }))}
        value={chosenSubs} onChange={(v) => { onChange([...chosenRoots, ...v]); }} fav={fav} />
    </>
  );
}

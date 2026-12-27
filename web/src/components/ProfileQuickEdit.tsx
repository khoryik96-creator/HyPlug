// A candidate's specialization, industries, IT skills, certifications, tags
// and source, changed right in their Details (Edit profile does not have them):
// a dropdown beside each, saved at once. The person's favourites sit on top.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Candidate, unwrap } from "../api/client";
import { useCalmRemovals } from "./calmRemovals";
import { ErrorMessage } from "./ErrorMessage";
import { FavDropdown } from "./FavDropdown";
import { useFavourites } from "./favourites";
import { sameBody } from "./forms";
import { IndustrySummary, useIndustries } from "./IndustryPicker";
import { AddIndustry } from "./industries/AddIndustry";
import { namesOf, spoken } from "./industries/names";
import { Chips, LabelInput } from "./LabelInput";
import { useCandidateUpdate } from "./useCandidateUpdate";
import { useFieldSettings } from "./useFieldSettings";

/** Saving, and a short "Saved" once done. */
function useQuickSave(candidate: Candidate) {
  const save = useCandidateUpdate(candidate);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => { setSaved(0); }, 2400);
    return () => { window.clearTimeout(t); };
  }, [saved]);
  const mutate = (change: Parameters<typeof save.mutate>[0], then: { saved?: (updated: Candidate) => void; failed?: () => void } = {}) => {
    save.mutate(change, { onSuccess: (updated) => { setSaved(Date.now()); then.saved?.(updated); }, onError: () => { then.failed?.(); } });
  };
  const status = <>
    {saved > 0 && <span key={saved} className="quick-saved" role="status">✓ Saved</span>}
    <ErrorMessage error={save.error} fields />
  </>;
  return { mutate, busy: save.isPending, status };
}

export function QuickSpecialization({ candidate, canEdit }: { candidate: Candidate; canEdit: boolean }) {
  const fs = useFieldSettings();
  const favs = useFavourites();
  const save = useQuickSave(candidate);
  if (!canEdit) return <>{candidate.specialization ?? "—"}</>;
  const current = candidate.specialization ?? "";
  return (
    <div className={`quick-edit${current ? "" : " fav-dropdown-add"}`}>
      <FavDropdown inline aria-label={`Specialization: ${current ? `${current}. Change` : "not set. Choose"}`} text={current || "+ Choose"} clear="— None" noun="specializations"
        disabled={save.busy} fav={favs.of("specialization")}
        choices={fs.options("specialization", current || null).map((o) => ({ value: o.key, label: o.label }))}
        onPick={(v) => { if (v !== current) save.mutate({ specialization: v || null }); }} />
      {save.status}
    </div>
  );
}

/** IT skills or certifications: chips with ×, and "+ Add" with the Settings list. */
export function QuickWords({ candidate, canEdit, field }: { candidate: Candidate; canEdit: boolean; field: "skills" | "certifications" }) {
  const fs = useFieldSettings();
  const favs = useFavourites();
  const save = useQuickSave(candidate);
  const calm = useCalmRemovals();
  const words = candidate[field];
  if (!canEdit) return <Chips labels={words} />;
  const meta = field === "skills"
    ? { list: "it_skill" as const, fav: favs.of("itSkill"), noun: "IT skills", one: "IT skill" }
    : { list: "certification" as const, fav: favs.of("certification"), noun: "certifications", one: "certification" };
  const has = (w: string) => words.some((x) => x.toLowerCase() === w.toLowerCase());
  const left = fs.options(meta.list).map((o) => o.label).filter((w) => !has(w));
  return (
    <div className="quick-edit" onClickCapture={calm}>
      {words.map((w) => (
        <span key={w} className="chip">{w}
          <button type="button" className="chip-x" aria-label={`Remove ${w}`} disabled={save.busy}
            onClick={() => { save.mutate({ [field]: words.filter((x) => x !== w) }); }}>×</button>
        </span>
      ))}
      {left.length > 0 && (
        <span className="fav-dropdown-add">
          <FavDropdown inline aria-label={`Add ${meta.one === "IT skill" ? "an" : "a"} ${meta.one}`} text="+ Add" noun={meta.noun} fav={meta.fav} disabled={save.busy}
            choices={left.map((w) => ({ value: w, label: w }))} onPick={(v) => { if (v) save.mutate({ [field]: [...words, v] }); }} />
        </span>
      )}
      {words.length === 0 && left.length === 0 && "—"}
      {save.status}
    </div>
  );
}

/** One change of tags: only what is added and taken off, so that a colleague's tags are never touched. */
type Step = { add: string[]; off: string[] };
const after = (tags: string[], steps: Step[]) => steps.reduce((now, { add, off }) =>
  [...now.filter((t) => !off.includes(t)), ...add.filter((t) => !now.some((n) => n.toLowerCase() === t.toLowerCase()))], tags);

/** Tags: chips with ×, and "+ Add" to type a new one or pick one used before. */
export function QuickTags({ candidate, canEdit }: { candidate: Candidate; canEdit: boolean }) {
  const save = useQuickSave(candidate);
  // Changed here, until the candidate shown has it (from that version on): several typed in a row each build on the one before.
  const [mine, setMine] = useState<{ steps: Step[]; from: number } | null>(null);
  if (!canEdit) return <Chips labels={candidate.tags} />;
  const unsaved = mine && candidate.version < mine.from ? mine.steps : [];
  const shown = after(candidate.tags, unsaved);
  const change = (to: string[]) => {
    const steps = [...unsaved, { add: to.filter((t) => !shown.includes(t)), off: shown.filter((t) => !to.includes(t)) }];
    setMine({ steps, from: Infinity });
    save.mutate(({ tags }) => { const all = after(tags, steps); return sameBody(all, tags) ? null : { tags: all }; },
      { saved: ({ version }) => { setMine({ steps, from: version }); }, failed: () => { setMine(null); } });
  };
  return <LabelInput value={shown} onChange={change}>{save.status}</LabelInput>;
}

/** Where they came from: the Settings list, with one no longer in it kept until another is chosen. */
export function QuickSource({ candidate, canEdit }: { candidate: Candidate; canEdit: boolean }) {
  const fs = useFieldSettings();
  const save = useQuickSave(candidate);
  const current = candidate.source ?? "";
  const label = current && fs.label("candidate_source", current);
  if (!canEdit) return <>{label || "—"}</>;
  return (
    <div className={`quick-edit${current ? "" : " fav-dropdown-add"}`}>
      <FavDropdown inline aria-label={`Source: ${label ? `${label}. Change` : "not set. Choose"}`} text={label || "+ Choose"} noun="sources" disabled={save.busy}
        clear={fs.mandatory("candidate", "source") ? undefined : "— None"}
        choices={fs.options("candidate_source", current || null).map((o) => ({ value: o.key, label: o.label }))}
        onPick={(v) => { if (v !== current) save.mutate({ source: v || null }); }} />
      {save.status}
    </div>
  );
}

/**
 * The industry of the candidate's employer, found by HyPlug from their work
 * history and the company of that name. None found, or not read: undefined,
 * never an error.
 */
function useEmployersIndustry({ id, currentCompany, currentTitle, experience }: Candidate, catalogue: number | undefined, wanted: boolean) {
  return useQuery({
    // By what it is read from, not the version: asked again when their jobs change, not after every tag.
    queryKey: ["industry-suggestion", id, catalogue, currentCompany, currentTitle, experience],
    enabled: wanted && catalogue !== undefined && (!!currentCompany || experience.length > 0),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/industry-suggestion", { params: { path: { candidateId: id }, query: {} } })),
  }).data;
}

/** What was chosen here, until the candidate shown has it (from that version on). */
type Chosen = { ids: string[]; primary: string | undefined; from: number };

/** Industries: chips (the current one marked, another made so by its name) with ×, "+ Add" with the forms' own list, and their employer's as a suggestion. */
export function QuickIndustries({ candidate, canEdit }: { candidate: Candidate; canEdit: boolean }) {
  const industries = useIndustries();
  const save = useQuickSave(candidate);
  const calm = useCalmRemovals();
  const row = useRef<HTMLDivElement>(null);
  const [mine, setMine] = useState<Chosen | null>(null);
  const data = industries.data;
  const suggestion = useEmployersIndustry(candidate, data?.version, canEdit);
  if (!canEdit || !data) return <IndustrySummary value={candidate.industrySelections} legacy={candidate.industry} />;
  const names = namesOf(data.items);
  // Several picked in a row, the list still open: each builds on the one before.
  const unsaved = mine && candidate.version < mine.from ? mine : null;
  const chosen = unsaved?.ids ?? candidate.industrySelections?.ids ?? [];
  const primary = unsaved ? unsaved.primary : candidate.industrySelections?.primaryId;
  const change = (ids: string[], primaryId?: string) => {
    const p = primaryId && ids.includes(primaryId) ? primaryId : ids[0];
    setMine({ ids, primary: p, from: Infinity });
    save.mutate({ industrySelections: { catalogueVersion: data.version, ids, ...(p ? { primaryId: p } : {}) }, industry: (p && names.get(p)?.industry) || null }, {
      saved: ({ version }) => { setMine((m) => (m?.ids === ids ? { ...m, from: version } : m)); }, // not what was picked since
      failed: () => { setMine(null); },
    });
  };
  // Of this catalogue, and not of a job someone gave them since: the page does not show that yet.
  const fits = suggestion?.status === "ready" && suggestion.catalogueVersion === data.version && suggestion.candidateVersion <= candidate.version;
  const found = fits && suggestion.categoryId ? names.get(suggestion.categoryId) : undefined;
  const theirs = found?.active && !chosen.includes(found.id) ? found : undefined;
  const employer = fits ? suggestion.employers.find((e) => e.index === suggestion.employerIndex)?.name : undefined;
  const addTheirs = theirs && `Add ${spoken(theirs)} as the current industry: suggested from their employer${employer ? `, ${employer}` : ""}`;
  return (
    <div ref={row} className="quick-edit" onClickCapture={calm}>
      {chosen.length === 0 && candidate.industry && <span className="muted">{candidate.industry}</span>}
      {chosen.map((id) => {
        const name = names.get(id), current = id === primary;
        const words = <>{name?.short ?? "Removed category"}{name?.apart && <span className="industry-apart"> {name.apart}</span>}</>;
        return (
          <span key={id} className={`chip${current ? " current" : ""}`} title={current && name ? `${name.path}: the current industry` : name?.path}>
            {current || !name ? words
              : <button type="button" className="chip-name" title={`${name.path}: press to make it the current one`} aria-label={`Make ${spoken(name)} the current industry`} disabled={save.busy}
                onClick={() => { change(chosen, id); }}>{words}</button>}
            {name?.retired && <small> Retired</small>}{current && chosen.length > 1 && <small> Current</small>}
            <button type="button" className="chip-x" aria-label={`Remove ${spoken(name)}`} disabled={save.busy}
              onClick={() => { change(chosen.filter((x) => x !== id), primary); }}>×</button>
          </span>
        );
      })}
      <AddIndustry names={names} chosen={chosen} row={row}
        onToggle={(id) => { if (chosen.includes(id)) change(chosen.filter((x) => x !== id), primary); else change([...chosen, id], primary ?? id); }} />
      {theirs && <button type="button" className="chip suggested" title={`${theirs.path}. ${addTheirs ?? ""}`} aria-label={addTheirs} disabled={save.busy}
        onClick={() => { change([...chosen, theirs.id], theirs.id); }}>+ {theirs.short}{theirs.apart && <span className="industry-apart"> {theirs.apart}</span>}</button>}
      {save.status}
    </div>
  );
}

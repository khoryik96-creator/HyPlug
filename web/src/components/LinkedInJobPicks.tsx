// Find on LinkedIn › the jobs read: a pick-and-save list (the owner's "Save
// only the ones I pick"). Each job says whether it is in Leads already (the
// same ad, or the same company and title) or new; filters by company and
// title; select all or none (of the new ones shown); Save selected saves the
// picked ones as leads from LinkedIn and says how it went.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import type { Schemas } from "../api/client";
import { formatDay } from "../labels";
import { ErrorMessage } from "./ErrorMessage";
import { type JobRow, savePicked } from "./linkedin/linkedinJobSearch";
import { jobLeadsKey } from "./LeadRow";

export type Known = Map<string, Schemas["JobLeadKnown"]>;

const contains = (value: string, words: string) => value.toLowerCase().includes(words.trim().toLowerCase());

function Posted({ row }: { row: JobRow }) {
  if (row.date_posted) return <>{formatDay(row.date_posted)}</>;
  if (row.date_posted_estimate) return <span title="LinkedIn shows how long ago, so the day is worked out from that">about {formatDay(row.date_posted_estimate)}</span>;
  return <span className="muted">Not shown</span>;
}

export function LinkedInJobPicks({ rows, known, reading, onSaved, onOpenLead }: {
  rows: JobRow[]; known: Known; reading: boolean;
  onSaved: (ids: Map<string, string>) => void; onOpenLead: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState({ company: "", title: "" });
  const [said, setSaid] = useState("");
  const inLeads = (r: JobRow) => known.get(r.url)?.jobLeadId ?? null;
  const shown = rows.filter((r) => contains(r.company, filter.company) && contains(r.role, filter.title));
  const pickable = shown.filter((r) => known.has(r.url) && !inLeads(r)).map((r) => r.url);
  const chosen = rows.filter((r) => picked.has(r.url) && !inLeads(r));
  const already = rows.filter((r) => inLeads(r)).length;
  const save = useMutation({
    mutationFn: () => savePicked(chosen),
    onSuccess: async ({ created, already: there, ids }) => {
      setSaid(`Saved ${String(created)}${there ? `, ${String(there)} already in Leads` : ""}.`);
      setPicked(new Set());
      onSaved(ids);
      await queryClient.invalidateQueries({ queryKey: jobLeadsKey });
    },
  });
  const pick = (url: string, on: boolean) => {
    const next = new Set(picked);
    if (on) next.add(url); else next.delete(url);
    setPicked(next);
    setSaid("");
  };
  return (
    <section className="li-picks" aria-label="Jobs found on LinkedIn">
      <div className="row li-picks-bar">
        <input aria-label="Filter by company" placeholder="Company" value={filter.company} onChange={(e) => { setFilter({ ...filter, company: e.target.value }); }} />
        <input aria-label="Filter by job title" placeholder="Job title" value={filter.title} onChange={(e) => { setFilter({ ...filter, title: e.target.value }); }} />
        <button type="button" className="doc-btn" disabled={pickable.length === 0} onClick={() => { setPicked(new Set([...picked, ...pickable])); setSaid(""); }}>Select all</button>
        <button type="button" className="doc-btn" disabled={picked.size === 0} onClick={() => { setPicked(new Set()); }}>Select none</button>
        <button type="button" className="primary" disabled={chosen.length === 0 || save.isPending} onClick={() => { save.mutate(); }}>
          {save.isPending ? "Saving…" : `Save selected${chosen.length ? ` (${String(chosen.length)})` : ""}`}
        </button>
      </div>
      <p className="muted small" role="status">
        {rows.length} {rows.length === 1 ? "job" : "jobs"} read{already > 0 && `, ${String(already)} already in Leads`}
        {shown.length !== rows.length && ` · ${String(shown.length)} shown`}. Nothing is saved until you pick it.
        {said && <strong className="li-saved"> {said}</strong>}
      </p>
      <ErrorMessage error={save.error} />
      {shown.length > 0 && (
        <div className="lead-table li-jobs">
          <table>
            <thead><tr>
              <th><span className="visually-hidden">Pick</span></th><th>Company</th><th>Job</th><th>Where</th><th>Posted</th><th>In Leads</th>
            </tr></thead>
            <tbody>{shown.map((r) => {
              const lead = inLeads(r);
              const checked = known.get(r.url)?.by;
              return (
                <tr key={r.url} className={lead ? "li-known" : undefined}>
                  <td className="lead-star">
                    <input type="checkbox" aria-label={`Pick ${r.role} at ${r.company}`} checked={!lead && picked.has(r.url)} disabled={!!lead || !known.has(r.url)}
                      onChange={(e) => { pick(r.url, e.target.checked); }} />
                  </td>
                  <td className="lead-c-company">{r.company}</td>
                  <td className="lead-c-job">
                    <span className="lead-title-line"><strong>{r.role}</strong>
                      <a className="lead-ad-link" href={r.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${r.role} on LinkedIn`}>↗</a></span>
                  </td>
                  <td className="lead-c-where">{r.location || <span className="muted">Not shown</span>}</td>
                  <td className="lead-c-posted"><Posted row={r} /></td>
                  <td className="lead-c-status">
                    {lead ? (
                      <button type="button" className="chip li-in-leads" title={checked === "company_title" ? "A lead has this company and job title" : "This ad is a lead"}
                        onClick={() => { onOpenLead(lead); }}>Already in Leads</button>
                    ) : known.has(r.url) ? <span className="chip li-new">New</span> : <span className="muted small">Checking…</span>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {shown.length === 0 && !reading && <p className="muted">No job read matches these filters.</p>}
    </section>
  );
}

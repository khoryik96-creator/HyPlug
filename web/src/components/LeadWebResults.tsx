// Job ads found on the internet (Job leads' Search the internet, and Lead
// finder's results from the internet): best first, each with why it scored
// as it did. None is a lead until picked: Save makes it one (origin "web"),
// or says it is one already.
import { useState } from "react";

import type { Schemas } from "../api/client";
import { formatDay, LEAD_PORTAL } from "../labels";
import { adLink, companyOnLinkedin, localDay } from "./LeadRow";

type WebResult = Schemas["LeadWebResult"];

/** The site an internet result is on ("LinkedIn"; another site by its name). */
export function webSite(r: Pick<WebResult, "portal" | "url">): string {
  if (r.portal !== "other") return LEAD_PORTAL[r.portal];
  try { return new URL(r.url).hostname.replace(/^www\./, ""); } catch { return LEAD_PORTAL.other; }
}

export function LeadWebResults({ results, busy, canSave, onSave, label }: {
  results: WebResult[]; busy: boolean; canSave: boolean; onSave: (ids: string[]) => void; label: string;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const savable = results.filter((r) => !r.saved && !r.alreadyLead).map((r) => r.id);
  const chosen = picked.filter((id) => savable.includes(id));
  const save = (ids: string[]) => { onSave(ids); setPicked([]); };
  return (
    <div className="lead-web-section">
      {canSave && savable.length > 0 && (
        <div className="row finder-actions">
          <button type="button" disabled={chosen.length === 0 || busy} onClick={() => { save(chosen); }}>
            Save selected{chosen.length > 0 && ` (${String(chosen.length)})`}
          </button>
          <span className="muted small">Only the ads you save become leads.</span>
        </div>
      )}
      <div className="lead-table finder-table">
        <table aria-label={label}>
          <thead><tr>
            <th>{canSave && <input type="checkbox" aria-label="Select all" checked={savable.length > 0 && chosen.length === savable.length}
              disabled={savable.length === 0} onChange={(e) => { setPicked(e.target.checked ? savable : []); }} />}</th>
            <th>Search relevance</th><th>Company</th><th>Job</th><th>Where</th><th>Posted</th><th><span className="visually-hidden">Actions</span></th>
          </tr></thead>
          <tbody>{results.map((r) => {
            const link = adLink(r.url);
            const open = !r.saved && !r.alreadyLead;
            return (
              <tr key={r.id}>
                <td className="finder-pick">{canSave && <input type="checkbox" aria-label={`Select ${r.title} at ${r.companyName}`} checked={chosen.includes(r.id)}
                  disabled={!open} onChange={(e) => { setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((id) => id !== r.id)); }} />}</td>
                <td className="finder-score"><span className="finder-relevance" title="Search relevance">{r.relevance}</span>
                  <ul className="finder-why small muted">{r.why.map((w) => <li key={w}>{w}</li>)}</ul></td>
                <td className="lead-c-company"><div className="lead-company-line"><strong>{r.companyName || <span className="muted">Company not named</span>}</strong>
                  {companyOnLinkedin(r.companyName, null) && <a className="lead-linkedin" href={companyOnLinkedin(r.companyName, null) ?? undefined}
                    target="_blank" rel="noreferrer noopener" aria-label={`Find ${r.companyName} on LinkedIn`} title="Find it on LinkedIn">
                    <span className="linkedin-mark" aria-hidden="true">in</span></a>}</div>
                  {canSave && !r.saved && !r.alreadyLead && r.companyName && <div className="muted small">Save it to add the company to HyPlug</div>}</td>
                <td className="lead-c-job"><div className="lead-title-line"><strong>{r.title}</strong>
                  {link && <a className="lead-ad-link" href={link} target="_blank" rel="noreferrer noopener" aria-label={`Open the ad: ${r.title}`} title="Open the ad">↗</a>}</div>
                  <div className="muted small">{webSite(r)}</div></td>
                <td className="lead-c-where">{r.location}</td>
                <td className="lead-c-posted">{r.postedAt ? formatDay(localDay(r.postedAt)) : <span className="muted">not said</span>}</td>
                <td className="finder-why-phone small muted">{r.why.join(" · ")}</td>
                <td className="finder-row-actions">
                  {r.saved ? <span className="finder-saved small">✓ Saved</span>
                    : r.alreadyLead ? <span className="lead-web-already small" title="This ad, or this job at this company, is in Job leads already">Already a lead</span>
                      : canSave && <button type="button" className="doc-btn" disabled={busy} aria-label={`Save ${r.title} at ${r.companyName}`}
                        onClick={() => { save([r.id]); }}>Save</button>}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

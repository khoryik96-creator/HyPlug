// Availability colours the card; work authorization is edited in Details.
import { type ReactNode, useState } from "react";
import type { Candidate } from "../api/client";
import { useCandidateUpdate } from "./useCandidateUpdate";
import { formatNotice, regionName } from "../labels";
import {
  AVAILABILITY, type Availability, jobLine, NO_STATUS_EDGE, raiseText, rangeText, salaryText, sinceText,
  WA_KIND, waColumnLabel, waKind,
} from "./candidateLook";
import { EditIcon } from "./ActionIcons";
import { cardGradient } from "./companyCategory";
import { CopyText } from "./CopyButton";
import { RecordGrip } from "./bola/RecordGrip";
import { WhatsAppButton } from "./WhatsApp";
import { ErrorMessage } from "./ErrorMessage";
import { InRinggit } from "./InRinggit";
import { useExchangeRates, wantsRates } from "./ringgit";

const SHOWN_SKILLS = 6;

export function CandidateBanner({ candidate: c, canEdit, canEditStatus = canEdit, onAdd, canEditSalary = false, onSalary, whereNow, lastContact, canAsk = false }: {
  candidate: Candidate; canEdit: boolean;
  /** Their status may be changed here (candidates.status:update, Settings › Roles and access). */
  canEditStatus?: boolean;
  /** Opens the profile's form, to fill in a box left empty. */
  onAdd?: () => void;
  /** Whether this person may set the salary (candidates.compensation:update). */
  canEditSalary?: boolean;
  /** Opens the salary form (the Salary tab): the salary is not in the profile's form. */
  onSalary?: () => void;
  /** The line under their name: the jobs they are on now (WhereNow). */
  whereNow?: ReactNode;
  /** The last contact with them, under their status and its "since" line (LastContact). */
  lastContact?: ReactNode;
  /** May use Bola (assistant:use): a grip beside the name drags them onto it (1.225.0). */
  canAsk?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const save = useCandidateUpdate(c);
  const status = c.availability ? AVAILABILITY[c.availability] : null;
  const kind = waKind(c.workAuthorization);
  const lives = livesIn(c.location, c.residenceCountry ? regionName(c.residenceCountry) ?? c.residenceCountry : null);
  const comp = c.compensation;
  const restricted = c.restrictedFields.includes("compensation");
  const current = comp?.currentSalary ? salaryText(comp.currentSalary) : null;
  const expected = comp?.expectedSalary ? rangeText(comp.expectedSalary) : null;
  // About how much in ringgit, under a salary in another currency.
  const rates = useExchangeRates(!restricted && wantsRates(comp?.currentSalary?.currency, comp?.expectedSalary?.currency));
  const cur = comp?.currentSalary;
  const exp = comp?.expectedSalary;

  return (
    <section className="banner candidate-banner" aria-label="Candidate" style={{ background: status ? cardGradient(status.edge, status.bg) : cardGradient(NO_STATUS_EDGE) }}>
      <div className="banner-body">
        <div className="banner-top">
          <div className="banner-who">
            <div className="row">
              <h2 className="banner-name">{c.fullName}<RecordGrip record={{ kind: "candidate", id: c.id, label: c.fullName }} canAsk={canAsk} /></h2>
              {/* The status and since when, then the last contact under them. */}
              <div className="banner-state">
                <div className="row tight">
                  {canEdit && canEditStatus ? <select className="banner-status" aria-label="Availability" value={c.availability ?? ""} disabled={save.isPending}
                    onChange={e => { save.mutate({ availability: (e.target.value || null) as Availability | null }); }}>
                    <option value="">Not set</option>
                    {(Object.keys(AVAILABILITY) as Availability[]).map(a => <option key={a} value={a}>{AVAILABILITY[a].label}</option>)}
                  </select> : status && <span className="banner-status">{status.label}</span>}
                  {status && sinceText(c.availabilitySince) && <span className="banner-since">{sinceText(c.availabilitySince)}</span>}
                </div>
                {lastContact}
              </div>
            </div>
            {whereNow}
          </div>
          {/* Where they are from, then how to reach them: click an email or number to copy it. */}
          <dl className="contact-plate" aria-label="Contact">
            <div><dt>Nationality</dt><dd>{c.nationality ? regionName(c.nationality) ?? c.nationality : "—"}</dd></div>
            <div><dt>Lives in</dt><dd>{lives || "—"}</dd></div>
            <div className="plate-reach"><dt>Email</dt><dd>{c.email ? <CopyText text={c.email} what="email" /> : "—"}</dd></div>
            {c.altEmail && <div><dt>Alt. email</dt><dd><CopyText text={c.altEmail} what="alternate email" /></dd></div>}
            <div><dt>Phone</dt><dd className="plate-phone">{c.phone ? <CopyText text={c.phone} what="phone number" /> : "—"}<WhatsAppButton subject={{ kind: "candidate", id: c.id, name: c.fullName }} hasNumber={!!(c.phone ?? c.altPhone)} /></dd></div>
            {c.altPhone && <div><dt>Alt. phone</dt><dd><CopyText text={c.altPhone} what="alternate phone number" /></dd></div>}
            <div><dt>LinkedIn</dt><dd>{c.linkedinUrl ? <a href={c.linkedinUrl} target="_blank" rel="noreferrer noopener" title={c.linkedinUrl}>Profile ↗</a> : "—"}</dd></div>
          </dl>
        </div>

        {c.skills.length > 0 && (
          <div className="banner-skills">
            <span>{(expanded ? c.skills : c.skills.slice(0, SHOWN_SKILLS)).join(" · ")}</span>
            {c.skills.length > SHOWN_SKILLS && <button type="button" className="link" aria-expanded={expanded}
              onClick={() => { setExpanded(!expanded); }}>{expanded ? "Fewer skills" : `+${c.skills.length - SHOWN_SKILLS} skills`}</button>}
          </div>
        )}

        <div className="banner-strip">
          <Fact label="Job title" value={jobLine(c) || null} onAdd={canEdit ? onAdd : undefined} />
          <Fact label="Current salary" restricted={restricted} onAdd={canEditSalary ? onSalary : undefined} onChange={canEditSalary ? onSalary : undefined}
            value={current && <>{current[0]} <small>{current[1]}</small></>}
            inRinggit={cur && <InRinggit min={cur.amount} currency={cur.currency} rates={rates} />} />
          <Fact label="Expected salary" restricted={restricted} onAdd={canEditSalary ? onSalary : undefined} onChange={canEditSalary ? onSalary : undefined}
            value={expected && <>{expected[0]} <small>{expected[1]}</small></>}
            inRinggit={exp && <InRinggit min={exp.min} max={exp.max} currency={exp.currency} rates={rates} />}
            note={!restricted && raiseText(comp) ? raiseText(comp) : null} />
          <Fact label="Notice period" value={c.noticePeriod ? formatNotice(c.noticePeriod) : null} onAdd={canEdit ? onAdd : undefined} />
        </div>

        <ErrorMessage error={save.error} />
      </div>
      <div className="banner-column" style={{ background: WA_KIND[kind].color }}>
        <span><span className="visually-hidden">Work authorization: </span>{waColumnLabel(c.workAuthorization)}</span>
      </div>
    </section>
  );
}

/** One of the card's boxes; an empty one asks to be filled in (dashed, "+ Add"); one with onChange can be changed from the card. */
function Fact({ label, value, note, inRinggit, restricted = false, onAdd, onChange }: {
  label: string; value: ReactNode; note?: string | null; restricted?: boolean; onAdd?: () => void; onChange?: () => void;
  /** A salary in another currency, about how much in ringgit. */
  inRinggit?: ReactNode;
}) {
  const empty = !restricted && (value === null || value === undefined || value === "");
  return (
    <div className={empty ? "fact empty" : "fact"}>
      <span className="label">{label}
        {!empty && !restricted && onChange && <button type="button" className="fact-change" aria-label={`Change ${label.toLowerCase()}`} title={`Change ${label.toLowerCase()}`} onClick={onChange}><EditIcon /></button>}
      </span>
      {restricted ? <span className="figure small">Restricted</span>
        : empty ? (onAdd ? <button type="button" className="link add" onClick={onAdd}>+ Add</button> : <span className="figure small">—</span>)
          : <span className="figure">{value}</span>}
      {!empty && !restricted && inRinggit}
      {note && <span className="note">{note}</span>}
    </div>
  );
}

/** "Petaling Jaya, Malaysia"; the country once when the location already names it. */
export function livesIn(location: string | null, country: string | null): string {
  if (location && country && location.toLowerCase().includes(country.toLowerCase())) return location;
  return [location, country].filter(Boolean).join(", ");
}

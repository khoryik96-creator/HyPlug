// What a contact's LinkedIn profile said, dropped as a PDF up to 1.306.1:
// whether they still worked at the company they are recorded at, and their jobs.
// (Since 1.307.0 their profile is searched for on LinkedIn: ContactOnLinkedin.tsx.)
import type { Schemas } from "../api/client";
import { formatWhen } from "../labels";
import { FollowLeaver } from "./FollowLeaver";

type Contact = Schemas["Contact"];
type Employment = Schemas["ContactEmployment"];
type Position = Schemas["ContactPosition"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-04" → "Apr 2026"; "2026" stays. */
export function monthYear(d: string | null): string {
  if (!d) return "";
  const [y, m] = d.split("-");
  return m ? `${MONTHS[Number(m) - 1] ?? m} ${y ?? ""}` : (y ?? "");
}

const role = (p: Position) => [p.title, p.company].filter(Boolean).join(" at ");
const span = (p: Position) => `${monthYear(p.startDate)}${p.startDate ? " – " : ""}${p.current ? "now" : monthYear(p.endDate)}`;

export function EmploymentCheck({ contact, canFollow }: { contact: Contact; canFollow: boolean }) {
  const e = contact.employment;
  if (!e || e.status === "failed") return null; // one that could not be read says nothing of them
  return (
    <section className="panel employment" aria-label="Employment check">
      <div className="row spread">
        <h3>From their LinkedIn PDF</h3>
        <span className="muted small">{formatWhen(e.checkedAt)}</span>
      </div>
      <Result e={e} contact={contact} canFollow={canFollow} />
    </section>
  );
}

function Result({ e, contact, canFollow }: { e: Employment; contact: Contact; canFollow: boolean }) {
  if (e.status === "reading") return <p className="muted" role="status">Reading {e.fileName}…</p>;
  const cur = e.current;
  return (
    <>
      {e.verdict === "same_company" && cur && (
        <p className="employment-verdict ok"><strong>Still at {contact.companyName}</strong> · {role(cur)}{cur.startDate && `, since ${monthYear(cur.startDate)}`}</p>
      )}
      {e.verdict === "moved" && cur && (
        <p className="employment-verdict moved"><strong>No longer at {contact.companyName}</strong> · now {role(cur)}{cur.startDate && `, since ${monthYear(cur.startDate)}`}
          {canFollow && cur.company && <>{" "}<FollowLeaver contactId={contact.id} move={{ companyUrl: "", companyName: cur.company, title: cur.title ?? "", since: cur.startDate ?? "" }} /></>}
        </p>
      )}
      {e.verdict === "no_current_job" && (
        <p className="employment-verdict moved"><strong>No current job on their profile</strong> · they may have left {contact.companyName}</p>
      )}
      {e.verdict === "unknown" && <p className="muted">Their current job does not name a company.</p>}
      {(e.nameMatches === false || e.urlMatches === false) && (
        <p className="warning small">
          This may be someone else&apos;s profile: {e.nameMatches === false ? `the name on it is ${e.profileName ?? "different"}` : "its LinkedIn address differs from the contact's"}.
        </p>
      )}
      {e.positions.length > 0 && (
        <ul className="employment-history">
          {e.positions.map((p, i) => (
            <li key={i} className={p.current ? "current" : undefined}><span>{role(p)}</span><span className="muted">{span(p)}</span></li>
          ))}
        </ul>
      )}
    </>
  );
}

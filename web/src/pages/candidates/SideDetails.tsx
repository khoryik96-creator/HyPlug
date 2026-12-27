// What a recruiter asks first of the person whose CV is open: their pay, when
// they can start, where they live, the last contact, the jobs they are on, and
// what happened lately.
import { type ReactNode, useState } from "react";

import type { Permission, Schemas } from "../../api/client";
import { EditIcon, InterviewIcon, MailIcon, PhoneIcon } from "../../components/ActionIcons";
import { workAuth } from "../../components/candidateColumns";
import { raiseText, rangeText, salaryText, waColumnLabel } from "../../components/candidateLook";
import { ErrorMessage } from "../../components/ErrorMessage";
import { InRinggit } from "../../components/InRinggit";
import { useLastContact } from "../../components/LastContact";
import { useExchangeRates, wantsRates } from "../../components/ringgit";
import { useNotesOf } from "../../components/useNotesOf";
import { WhatsAppIcon } from "../../components/WhatsApp";
import { fullWhen } from "../../components/when";
import { formatNotice, regionName, timeAgo } from "../../labels";
import { JobCard } from "./SideJobs";
import type { SideTab } from "./SidePanel";
import { useHappened, useTheirJobs } from "./theirs";
import { useColumnsOfJobs } from "../../components/stages/columns";
import { SHOWN_JOBS } from "../../components/whereNowRules";

type Summary = Schemas["CandidateSummary"];
/** How much of the last note is shown. */
const SAID = 220;
const LATELY = 3;

export function SideDetails({ candidate: c, permissions, onTab }: { candidate: Summary; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  return (
    <>
      <Facts c={c} />
      <LastSpoken c={c} permissions={permissions} onTab={onTab} />
      {permissions.includes("pipeline:read") && <OnJobs candidateId={c.id} permissions={permissions} onTab={onTab} />}
      <Lately candidateId={c.id} permissions={permissions} onTab={onTab} />
    </>
  );
}

function Facts({ c }: { c: Summary }) {
  const cur = c.currentSalary, exp = c.expectedSalary, notice = c.noticePeriod;
  const rates = useExchangeRates(!c.salaryRestricted && wantsRates(cur?.currency, exp?.currency));
  // A month is what is meant when nothing is said.
  const per = ([, period]: [string, string], pay: { period: string }) => (pay.period === "month" ? null : period);
  // The town in large, the rest under it: "Penang", "Malaysia · Local".
  const country = c.residenceCountry ? regionName(c.residenceCountry) ?? c.residenceCountry : "";
  const [town = "", ...rest] = (c.location ?? country).split(",").map((part) => part.trim()).filter(Boolean);
  if (country && ![town, ...rest].some((part) => part.toLowerCase() === country.toLowerCase())) rest.push(country);
  const pass = c.workAuthorizationStatus ? waColumnLabel(workAuth(c)) : "";
  return (
    <dl className="cvs-facts">
      {c.salaryRestricted ? <><Fact label="Earns now">Restricted</Fact><Fact label="Wants">Restricted</Fact></> : <>
        <Fact label="Earns now" more={cur && <>{per(salaryText(cur), cur)} <InRinggit min={cur.amount} currency={cur.currency} rates={rates} /></>}>
          {cur ? salaryText(cur)[0] : "Not known"}</Fact>
        <Fact label="Wants" more={exp ? <>{per(rangeText(exp), exp)} <InRinggit min={exp.min} max={exp.max} currency={exp.currency} rates={rates} /> {raiseText({ currentSalary: cur ?? null, expectedSalary: exp })}</> : "Ask them"}>
          {exp ? rangeText(exp)[0] : "Not known"}</Fact>
      </>}
      <Fact label="Can start" more={!notice ? "Ask them" : notice.value === 0 ? "No notice" : "Notice"}>{!notice ? "Not known" : notice.value === 0 ? "Now" : formatNotice(notice)}</Fact>
      <Fact label="Lives in" more={[rest.join(", "), pass].filter(Boolean).join(" · ")}>{town || "Not known"}</Fact>
    </dl>
  );
}

function Fact({ label, more, children }: { label: string; more?: ReactNode; children: ReactNode }) {
  return <div><dt>{label}</dt><dd className="cvs-figure">{children}</dd>{more && <dd className="cvs-more">{more}</dd>}</div>;
}

function LastSpoken({ c, permissions, onTab }: { c: Summary; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  const [now] = useState(() => Date.now());
  const contact = useLastContact(c, permissions);
  const notes = useNotesOf("candidate", c.id, permissions);
  const said = notes.data?.items.find((n) => n.createdAt === contact?.at)?.body.replace(/\s*\n+\s*/g, " · ").trim() ?? "";
  if (!permissions.includes("notes:read") && !contact) return null;
  return (
    <section>
      <h4>Last contact</h4>
      <ErrorMessage error={notes.error} />
      {!contact ? <p className="cvs-more">{notes.data ? "None on record yet." : "Loading…"}</p> : (
        <div className="cvs-spoken">
          <span className="cvs-how" aria-hidden="true">{howIcon(contact.kind)}</span>
          <div>
            <strong title={fullWhen(contact.at)}>{contact.kind}, {timeAgo(contact.at, now)}</strong>
            {said && <p>{said.length > SAID ? `${said.slice(0, SAID).trimEnd()}…` : said}</p>}
            {contact.by && <span className="cvs-more">by {contact.by}</span>}
          </div>
        </div>
      )}
      {(notes.data?.items.length ?? 0) > 1 && <button type="button" className="link small" onClick={() => { onTab("notes"); }}>All {notes.data?.items.length} notes</button>}
    </section>
  );
}

const howIcon = (kind: string) => (/^email/i.test(kind) ? <MailIcon /> : /^whatsapp/i.test(kind) ? <WhatsAppIcon /> : /call/i.test(kind) ? <PhoneIcon />
  : /interview|meeting/i.test(kind) ? <InterviewIcon /> : <EditIcon />);

function OnJobs({ candidateId, permissions, onTab }: { candidateId: string; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  const { live, ready, error, cats } = useTheirJobs(candidateId, permissions);
  const shown = live.slice(0, SHOWN_JOBS);
  const columnsOf = useColumnsOfJobs(shown);
  return (
    <section>
      <h4>On these jobs</h4>
      <ErrorMessage error={error} />
      {live.length === 0 && !error && <p className="cvs-more">{ready ? "On no job yet." : "Loading…"}</p>}
      {shown.map((a) => <JobCard key={a.id} app={a} columns={columnsOf(a.jobId)} cats={cats} />)}
      {live.length > shown.length && <button type="button" className="link small" onClick={() => { onTab("jobs"); }}>All {live.length} jobs</button>}
    </section>
  );
}

function Lately({ candidateId, permissions, onTab }: { candidateId: string; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  const [now] = useState(() => Date.now());
  const { items } = useHappened(candidateId, permissions);
  if (items.length === 0) return null;
  return (
    <section>
      <h4>Lately</h4>
      <ul className="cvs-lately">
        {items.slice(0, LATELY).map((h) => <li key={h.key}>{h.who} {h.what}<time dateTime={h.at} title={fullWhen(h.at)}>{timeAgo(h.at, now)}</time></li>)}
      </ul>
      {items.length > LATELY && <button type="button" className="link small" onClick={() => { onTab("activity"); }}>All activity</button>}
    </section>
  );
}

// What a recruiter asks first of the person whose CV is open: their pay, when
// they can start, where they live, the last contact, the jobs they are on, and
// what happened lately.
import type { Permission, Schemas } from "../../api/client";
import { workAuth } from "../../components/candidateColumns";
import { raiseText, rangeText, salaryText, waColumnLabel } from "../../components/candidateLook";
import { ErrorMessage } from "../../components/ErrorMessage";
import { InRinggit } from "../../components/InRinggit";
import { useLastContact } from "../../components/LastContact";
import { Fact, LastSpoken, Lately } from "../../components/list/beside/sideParts";
import type { SideTab } from "../../components/list/beside/SideTabs";
import { useExchangeRates, wantsRates } from "../../components/ringgit";
import { formatNotice, regionName } from "../../labels";
import { JobCard } from "./SideJobs";
import { useTheirJobs } from "./theirs";
import { useColumnsOfJobs } from "../../components/stages/columns";
import { SHOWN_JOBS } from "../../components/whereNowRules";

type Summary = Schemas["CandidateSummary"];

export function SideDetails({ candidate: c, permissions, onTab }: { candidate: Summary; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  const contact = useLastContact(c, permissions);
  return (
    <>
      <Facts c={c} />
      <LastSpoken kind="candidate" id={c.id} contact={contact} permissions={permissions} onTab={onTab} />
      {permissions.includes("pipeline:read") && <OnJobs candidateId={c.id} permissions={permissions} onTab={onTab} />}
      <Lately kind="candidate" id={c.id} permissions={permissions} onTab={onTab} />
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

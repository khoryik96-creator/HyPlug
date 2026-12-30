// The company open beside the list: what it is, how things stand with it in one
// row, and its open jobs with how far each is.
import type { Permission, Schemas } from "../../api/client";
import { BriefcaseIcon, MeetingIcon } from "../../components/ActionIcons";
import { CategoryPick } from "../../components/CategoryPick";
import { companyInitials } from "../../components/ColourDisc";
import { darken, tint, UNKNOWN_CATEGORY } from "../../components/companyCategory";
import { Band, BandChip } from "../../components/list/beside/Band";
import { Chevron } from "../../components/list/beside/Chevron";
import { OpenJobs, useOpenJobs } from "../../components/list/beside/OpenJobs";
import { Fact } from "../../components/list/beside/sideParts";
import { feeSaid, howSaid, lastSaid } from "../../components/list/said";
import type { CompanyFacts, LastContact } from "../../components/list/useByIds";
import { useFieldSettings } from "../../components/useFieldSettings";
import "../../components/list/beside/record-card.css";

export function CompanyCard({ company: c, facts, last, permissions }: {
  company: Schemas["CompanySummary"];
  /** How things stand with it, and when it was last in touch: undefined while not known, null when there is nothing. */
  facts: CompanyFacts | null | undefined; last: LastContact | null | undefined;
  permissions: readonly Permission[];
}) {
  const fs = useFieldSettings(), category = c.category ?? UNKNOWN_CATEGORY, color = fs.color("company_category", category);
  const may = (p: Permission) => permissions.includes(p);
  const { inProcess } = useOpenJobs(c.id, permissions);
  const page = `#/companies/${c.id}`, ads = facts?.jobAds ?? 0, jobs = facts?.openJobs?.count;
  const elsewhere = ads > 0 && jobs === 0 ? `${String(ads)} job ad${ads === 1 ? "" : "s"} out, none with us` : "None now";
  return (
    <>
      <Band square fill={tint(color, 0.84)} edge="transparent" letters={companyInitials(c.name)} name={c.name}
        under={[c.industry, c.city].filter(Boolean).join(", ") || "No industry or city yet"}
        chips={<>
          <CategoryPick company={c}><BandChip color={darken(color)} dot={color}>{fs.label("company_category", category)}</BandChip></CategoryPick>
          {c.website && <BandChip><a href={c.website} target="_blank" rel="noreferrer">{c.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></BandChip>}
        </>}
        acts={<>
          {may("jobs:create") && <a className="cvs-act primary" href={`${page}?tab=jobs&add=job`}><BriefcaseIcon />Create job</a>}
          {may("contacts:create") && <a className="cvs-act" href={`${page}?tab=find-hr`}><MeetingIcon />Find HR</a>}
          <a className="cvs-act" href={page}>Open<Chevron /></a>
        </>} />
      <dl className="cvs-tiles">
        <Fact label="Open jobs" more={jobs === undefined ? undefined : jobs === 0 ? elsewhere : inProcess === undefined ? undefined : `${String(inProcess)} candidate${inProcess === 1 ? "" : "s"} in process`}>{jobs ?? "–"}</Fact>
        <Fact label="Placed" more={facts?.placed == null ? undefined : facts.placed === 1 ? "person so far" : "people so far"}>{facts?.placed ?? "–"}</Fact>
        <Fact label="Terms" more={facts?.fee ? "of a year's pay" : facts ? "No terms saved" : undefined}>{facts?.fee ? feeSaid(facts.fee) : "–"}</Fact>
        <Fact label="Last contact" more={last ? howSaid(last.how) : undefined}>{lastSaid(last) ?? "–"}</Fact>
      </dl>
      {may("jobs:read") && <div className="cvs-left"><OpenJobs title="Open jobs" companyId={c.id} permissions={permissions} none={`${elsewhere}.`} /></div>}
    </>
  );
}

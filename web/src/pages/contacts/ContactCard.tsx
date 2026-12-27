// The contact open beside the list: who they are, their company and how to
// reach them in one row, the jobs open there and who could be sent to them.
import { useQuery } from "@tanstack/react-query";

import type { ContactSummary, Permission, Schemas } from "../../api/client";
import { MailIcon, PhoneIcon } from "../../components/ActionIcons";
import { CallMenu, contactCalls } from "../../components/CallMenu";
import { initials } from "../../components/candidateColumns";
import { darken, tint, UNKNOWN_CATEGORY } from "../../components/companyCategory";
import { roleColor, roleLabel } from "../../components/contactRole";
import { Band, BandChip } from "../../components/list/beside/Band";
import { Chevron } from "../../components/list/beside/Chevron";
import { OpenJobs } from "../../components/list/beside/OpenJobs";
import { Fact } from "../../components/list/beside/sideParts";
import { jobTitlesSaid, linkedinSaid } from "../../components/list/said";
import type { CompanyFacts } from "../../components/list/useByIds";
import { companyQuery } from "../../components/ofCompany";
import { useFieldSettings } from "../../components/useFieldSettings";
import { WhatsAppButton } from "../../components/WhatsApp";
import { EMAIL_CHECK, MAILBOX_CHECK } from "../../labels";
import { CouldSend } from "./CouldSend";
import "../../components/list/beside/record-card.css";

export function ContactCard({ contact: c, facts, permissions, onEmail, writing }: {
  contact: ContactSummary;
  /** How things stand with their company: undefined while it is not known. */
  facts: CompanyFacts | null | undefined;
  permissions: readonly Permission[];
  /** Left out for who may not send one. */
  onEmail?: () => void;
  /** An email is being written on the page: it is finished or closed first. */
  writing: boolean;
}) {
  const fs = useFieldSettings();
  const color = roleColor(fs, c.role), number = c.mobile ?? c.phone, left = c.status === "left";
  return (
    <>
      <Band fill={tint(color, 0.84)} edge={color} letters={initials(c.fullName)} name={c.fullName}
        under={<>{c.title ? `${c.title} at ` : "At "}<a href={`#/companies/${c.companyId}`}>{c.companyName}</a></>}
        chips={<>
          <BandChip color={darken(color)} dot={color}>{roleLabel(fs, c.role, "Role not set")}</BandChip>
          <BandChip color={left ? "#b91c1c" : undefined} title={c.linkedinEmployment ? linkedinSaid(c.linkedinEmployment) : undefined}>{left ? "Has left" : "Works there"}</BandChip>
        </>}
        acts={<>
          {onEmail && <button type="button" className="cvs-act primary" disabled={!c.email || writing} onClick={onEmail}
            title={!c.email ? `${c.fullName} has no email address here` : writing ? "Send or close the email you are writing first" : undefined}><MailIcon />Email</button>}
          <WhatsAppButton className="cvs-act" subject={{ kind: "contact", id: c.id, name: c.fullName }} hasNumber={!!number} />
          <CallMenu {...contactCalls(c, permissions.includes("notes:create"))} className="cvs-act" label={<><PhoneIcon />Call</>} />
          <a className="cvs-act" href={`#/contacts/${c.id}`}>Open<Chevron /></a>
        </>} />
      <dl className="cvs-tiles">
        <TheirCompany c={c} permissions={permissions} />
        <Fact label="Open jobs with you" more={facts?.openJobs && (facts.openJobs.count > 0 ? jobTitlesSaid(facts.openJobs) : "None at their company now")}>{facts?.openJobs?.count ?? "–"}</Fact>
        <TheirEmail c={c} />
        <Fact label={c.mobile ? "Mobile" : "Phone"} more={c.mobile && c.phone && c.phone !== c.mobile ? `Office ${c.phone}` : undefined}>{number ?? "–"}</Fact>
      </dl>
      {permissions.includes("jobs:read") && (
        <div className="cvs-left">
          <OpenJobs title={`Open jobs at ${c.companyName}`} companyId={c.companyId} permissions={permissions} none="None now." />
          {!left && <CouldSend companyId={c.companyId} permissions={permissions} />}
        </div>
      )}
    </>
  );
}

function TheirCompany({ c, permissions }: { c: ContactSummary; permissions: readonly Permission[] }) {
  const fs = useFieldSettings();
  const company = useQuery({ ...companyQuery(c.companyId), enabled: permissions.includes("companies:read") }).data;
  return (
    <Fact label="Their company" more={company && ([company.industry, company.city].filter(Boolean).join(", ") || c.companyName)}>
      {company ? fs.label("company_category", company.category ?? UNKNOWN_CATEGORY) : c.companyName}
    </Fact>
  );
}

/** What is known of an address, in a word: its mailbox says more than the quick check of the address. */
const MAILBOX: Record<Schemas["MailboxCheckStatus"], string> = { checking: "Checking…", accepted: "Works", catch_all: "May work", invalid: "Bounces", unknown: "Not confirmed" };
const ADDRESS: Record<Schemas["EmailCheckStatus"], string> = { valid: "Looks right", risky: "Not their own", invalid: "Bounces", unknown: "Not checked" };

function TheirEmail({ c }: { c: ContactSummary }) {
  if (!c.email) return <Fact label="Email">–</Fact>;
  const [said, why] = c.mailboxStatus ? [MAILBOX[c.mailboxStatus], MAILBOX_CHECK[c.mailboxStatus].meaning]
    : c.emailCheckStatus ? [ADDRESS[c.emailCheckStatus], EMAIL_CHECK[c.emailCheckStatus].meaning] : ["Not checked", ""];
  return <Fact label="Email" more={c.email} title={[c.email, why].filter(Boolean).join(". ")}>{said}</Fact>;
}

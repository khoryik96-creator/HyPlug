// What a list says of its records in words, in the table and beside the list alike.
import type { ContactSummary, Schemas } from "../../api/client";
import { linkedinDates, timeAgo } from "../../labels";
import type { CompanyFacts, LastContact } from "./useByIds";

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "3 open jobs"; nothing while it is not known or may not be seen. */
export const openJobsSaid = (f: CompanyFacts | null | undefined) =>
  f?.openJobs && (f.openJobs.count === 0 ? "No open job" : `${String(f.openJobs.count)} open job${f.openJobs.count === 1 ? "" : "s"}`);

/** The first of a company's open jobs: "Senior Accountant and 1 more". */
export function jobTitlesSaid({ count, titles }: NonNullable<CompanyFacts["openJobs"]>): string {
  const more = count - titles.length;
  return `${titles.join(", ")}${more > 0 ? ` and ${String(more)} more` : ""}`;
}

/** A company's fee: "20%", "18% to 25%". */
export const feeSaid = ({ lowest, highest }: NonNullable<CompanyFacts["fee"]>) => (lowest === highest ? `${lowest}%` : `${lowest}% to ${highest}%`);

/** When a record was last in touch: "Yesterday", "Not yet"; nothing while it is not known. */
export const lastSaid = (last: LastContact | null | undefined, now?: number) => (last === undefined ? undefined : last === null ? "Not yet" : upper(timeAgo(last.at, now)));

const HOW: Record<Schemas["LastContactHow"], string> = {
  general: "Note", screening: "Screening call", call: "Call", bd_call: "BD call", update_call: "Update call", whatsapp: "WhatsApp",
  interview: "Interview", internal_interview: "Internal interview", client_meeting: "Meeting", email: "Email",
};
/** How a record was last in touch: "BD call". */
export const howSaid = (how: Schemas["LastContactHow"]) => HOW[how];

/** What LinkedIn showed of a contact's time at the company. */
export const linkedinSaid = (e: NonNullable<ContactSummary["linkedinEmployment"]>) =>
  (e.current === null ? "LinkedIn: unclear" : e.current ? `LinkedIn: since ${linkedinDates(e.joined)}` : `LinkedIn: left ${linkedinDates(e.left)}`)
    + (e.matchedByName && e.current !== null ? " (by the company's name, not acted on)" : "");

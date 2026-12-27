// The Companies page with the details of one beside the list (Beside.tsx): the
// companies found on the left, on the right the one open.
import { type ReactNode, useState } from "react";

import type { ContactSummary, Permission, Schemas } from "../../api/client";
import { initials } from "../../components/candidateColumns";
import { companyInitials } from "../../components/ColourDisc";
import { tint, UNKNOWN_CATEGORY } from "../../components/companyCategory";
import { roleColor, roleLabel } from "../../components/contactRole";
import { ErrorMessage } from "../../components/ErrorMessage";
import { Beside, type Found, type Words } from "../../components/list/beside/Beside";
import { Folk } from "../../components/list/beside/Folk";
import type { Kept } from "../../components/list/beside/kept";
import { type Row, Rows } from "../../components/list/beside/Rows";
import { Lately, LastSpoken } from "../../components/list/beside/sideParts";
import { type SideTab, SideTabs } from "../../components/list/beside/SideTabs";
import { howSaid, lastSaid, openJobsSaid } from "../../components/list/said";
import { useCompanyFacts, useLastContacts } from "../../components/list/useByIds";
import { useContactsOf } from "../../components/ofCompany";
import { useFieldSettings } from "../../components/useFieldSettings";
import { CompanyCard } from "./CompanyCard";

type Company = Schemas["CompanySummary"];
type Ways = (c: ContactSummary) => ReactNode;

const WORDS: Words = {
  go: "Go through the companies", open: (name) => `Details of ${name}`, nothingOpen: "Details",
  nobody: "None", looking: "Looking for them…", none: "No company to show: the list is empty.",
};
const of = (c: Company) => ({ id: c.id, name: c.name });

export function CompaniesBeside({ found, kept, permissions, head, chosenBar, empty, chosen, onChoose, ways, shown }: {
  found: Found<Company>;
  kept: Kept<Company>;
  permissions: Permission[];
  head: ReactNode;
  chosenBar: ReactNode;
  /** Said when there are none. */
  empty: string;
  chosen: ReadonlySet<string>;
  /** Choosing one; left out for who may do nothing with those chosen. */
  onChoose?: (id: string, on: boolean) => void;
  /** How its people are reached: call, WhatsApp, email. */
  ways: Ways;
  shown: boolean;
}) {
  const [tab, setTab] = useState<SideTab>("details");
  return (
    <Beside kind="company" found={found} of={of} kept={kept} words={WORDS} permissions={permissions} head={head} chosenBar={chosenBar} shown={shown}
      className={permissions.includes("jobs:read") ? "record" : "record only-side"}
      after={found.items.length === 0 && !found.waiting && !found.failed && <p className="cvs-nobody">{empty}</p>}
      list={({ items, ...rest }) => <CompanyRows {...rest} items={items} kept={kept} chosen={chosen} onChoose={onChoose} />}
      card={(c, { among }) => <Open key={c.id} c={c} ids={among.map((x) => x.id)} permissions={permissions} />}
      side={(c, { mayClose, among }) => (
        <SideTabs kind="company" id={c.id} name={c.name} permissions={permissions} tab={tab} onTab={setTab} mayClose={mayClose}
          details={<CompanySide c={c} ids={among.map((x) => x.id)} permissions={permissions} ways={ways} onTab={setTab} />} />
      )} />
  );
}

function CompanyRows({ items, kept, chosen, onChoose, ...rest }: {
  items: Company[]; kept: Kept<Company>; chosen: ReadonlySet<string>; onChoose?: (id: string, on: boolean) => void;
} & Pick<Parameters<typeof Rows>[0], "openId" | "onOpen" | "onArrow" | "busy">) {
  const fs = useFieldSettings(), ids = items.map((c) => c.id);
  const last = useLastContacts("company", ids, true), facts = useCompanyFacts(ids, true);
  const rowOf = (c: Company): Row => {
    const category = c.category ?? UNKNOWN_CATEGORY, color = fs.color("company_category", category);
    return {
      id: c.id, name: c.name,
      disc: { letters: companyInitials(c.name), fill: tint(color, 0.84), edge: "transparent", is: `Category: ${fs.label("company_category", category)}`, square: true },
      top: openJobsSaid(facts(c.id)),
      under: [c.industry, c.city].filter(Boolean).join(", ") || "No industry or city yet",
      end: <span title="Last contact">{lastSaid(last(c.id))}</span>,
    };
  };
  return <Rows {...rest} label="Companies" rows={items.map(rowOf)} drafts={kept.drafts} chosen={chosen}
    onChoose={onChoose && ((at, on) => { const c = items[at]; if (c) onChoose(c.id, on); })} />;
}

function Open({ c, ids, permissions }: { c: Company; ids: string[]; permissions: Permission[] }) {
  const facts = useCompanyFacts(ids, true), last = useLastContacts("company", ids, true);
  return <CompanyCard company={c} facts={facts(c.id)} last={last(c.id)} permissions={permissions} />;
}

function CompanySide({ c, ids, permissions, ways, onTab }: { c: Company; ids: string[]; permissions: Permission[]; ways: Ways; onTab: (tab: SideTab) => void }) {
  const last = useLastContacts("company", ids, true)(c.id);
  return (
    <>
      {permissions.includes("contacts:read") && <PeopleThere companyId={c.id} ways={ways} />}
      <LastSpoken kind="company" id={c.id} contact={last && { kind: howSaid(last.how), at: last.at }} permissions={permissions} onTab={onTab} />
      <Lately kind="company" id={c.id} permissions={permissions} onTab={onTab} />
    </>
  );
}

/** How many of its contacts are shown; the rest are on its page. */
const SHOWN = 5;

function PeopleThere({ companyId, ways }: { companyId: string; ways: Ways }) {
  const fs = useFieldSettings();
  const list = useContactsOf(companyId);
  const there = list.data?.filter((c) => c.status !== "left") ?? [];
  return (
    <section>
      <h4>People there</h4>
      <ErrorMessage error={list.error} />
      {!list.error && there.length === 0 && <p className="cvs-more">{list.data ? "No contact there yet." : "Loading…"}</p>}
      {there.length > 0 && <Folk people={there.slice(0, SHOWN).map((c) => ({
        id: c.id, href: `#/contacts/${c.id}`, name: c.fullName, under: [c.title, c.role ? roleLabel(fs, c.role) : ""].filter(Boolean).join(", "),
        letters: initials(c.fullName), fill: tint(roleColor(fs, c.role), 0.84), edge: roleColor(fs, c.role), is: `Role: ${roleLabel(fs, c.role)}`, acts: ways(c),
      }))} />}
      {there.length > SHOWN && <a className="small" href={`#/companies/${companyId}?tab=contacts`}>All {there.length} people there</a>}
    </section>
  );
}

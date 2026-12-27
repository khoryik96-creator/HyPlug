// The Contacts page with the details of one beside the list (Beside.tsx): the
// contacts found on the left, on the right the one open.
import { type ReactNode, useState } from "react";

import type { ContactSummary, Permission } from "../../api/client";
import { initials } from "../../components/candidateColumns";
import { tint } from "../../components/companyCategory";
import { roleColor, roleLabel } from "../../components/contactRole";
import { Beside, type Found, type Words } from "../../components/list/beside/Beside";
import type { Kept } from "../../components/list/beside/kept";
import { type Row, Rows } from "../../components/list/beside/Rows";
import { Lately, LastSpoken } from "../../components/list/beside/sideParts";
import { type SideTab, SideTabs } from "../../components/list/beside/SideTabs";
import { howSaid, lastSaid, openJobsSaid } from "../../components/list/said";
import { useCompanyFacts, useLastContacts } from "../../components/list/useByIds";
import { useFieldSettings } from "../../components/useFieldSettings";
import { ContactCard } from "./ContactCard";

const WORDS: Words = {
  go: "Go through the contacts", open: (name) => `Details of ${name}`, nothingOpen: "Details",
  nobody: "Nobody", looking: "Looking for them…", none: "Nobody to show: the list is empty.",
};
const of = (c: ContactSummary) => ({ id: c.id, name: c.fullName });

export function ContactsBeside({ found, kept, permissions, head, chosenBar, empty, chosen, onChoose, onEmail, writing, shown }: {
  found: Found<ContactSummary>;
  kept: Kept<ContactSummary>;
  permissions: Permission[];
  head: ReactNode;
  chosenBar: ReactNode;
  /** Said when there are none. */
  empty: string;
  chosen: ReadonlySet<string>;
  /** Choosing one; left out for who may do nothing with those chosen. */
  onChoose?: (c: ContactSummary, on: boolean) => void;
  onEmail?: (c: ContactSummary) => void;
  writing: boolean;
  shown: boolean;
}) {
  const [tab, setTab] = useState<SideTab>("details");
  return (
    <Beside kind="contact" found={found} of={of} kept={kept} words={WORDS} permissions={permissions} head={head} chosenBar={chosenBar} shown={shown}
      className={permissions.includes("jobs:read") ? "record" : "record only-side"}
      after={found.items.length === 0 && !found.waiting && !found.failed && <p className="cvs-nobody">{empty}</p>}
      list={({ items, ...rest }) => <ContactRows {...rest} items={items} kept={kept} chosen={chosen} onChoose={onChoose} />}
      card={(c, { among }) => <Open key={c.id} c={c} among={among} permissions={permissions} onEmail={onEmail && (() => { onEmail(c); })} writing={writing} />}
      side={(c, { mayClose, among }) => (
        <SideTabs kind="contact" id={c.id} name={c.fullName} permissions={permissions} tab={tab} onTab={setTab} mayClose={mayClose}
          details={<ContactSide c={c} among={among} permissions={permissions} onTab={setTab} />} />
      )} />
  );
}

function ContactRows({ items, kept, chosen, onChoose, ...rest }: {
  items: ContactSummary[]; kept: Kept<ContactSummary>; chosen: ReadonlySet<string>; onChoose?: (c: ContactSummary, on: boolean) => void;
} & Pick<Parameters<typeof Rows>[0], "openId" | "onOpen" | "onArrow" | "busy">) {
  const fs = useFieldSettings();
  const last = useLastContacts("contact", items.map((c) => c.id), true), facts = useCompanyFacts(items.map((c) => c.companyId), true);
  const rowOf = (c: ContactSummary): Row => ({
    id: c.id, name: c.fullName,
    disc: { letters: initials(c.fullName), fill: tint(roleColor(fs, c.role), 0.84), edge: roleColor(fs, c.role), is: `Role: ${roleLabel(fs, c.role)}` },
    top: <span title="Last contact">{lastSaid(last(c.id))}</span>,
    under: [c.title, c.companyName].filter(Boolean).join(", "),
    end: openJobsSaid(facts(c.companyId)),
    more: c.status === "left" && <span className="cvs-found">Has left</span>,
  });
  return <Rows {...rest} label="Contacts" rows={items.map(rowOf)} drafts={kept.drafts} chosen={chosen}
    onChoose={onChoose && ((at, on) => { const c = items[at]; if (c) onChoose(c, on); })} />;
}

function Open({ c, among, ...rest }: { c: ContactSummary; among: ContactSummary[]; permissions: Permission[]; onEmail?: () => void; writing: boolean }) {
  const facts = useCompanyFacts(among.map((x) => x.companyId), true);
  return <ContactCard contact={c} facts={facts(c.companyId)} {...rest} />;
}

function ContactSide({ c, among, permissions, onTab }: {
  c: ContactSummary; among: ContactSummary[]; permissions: Permission[]; onTab: (tab: SideTab) => void;
}) {
  const last = useLastContacts("contact", among.map((x) => x.id), true)(c.id);
  return (
    <>
      <LastSpoken kind="contact" id={c.id} contact={last && { kind: howSaid(last.how), at: last.at }} permissions={permissions} onTab={onTab} />
      <Lately kind="contact" id={c.id} permissions={permissions} onTab={onTab} />
    </>
  );
}

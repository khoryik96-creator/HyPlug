// What the Details tab beside a list says of any record: when it was last in
// touch and what was said, and what happened lately.
import { type ReactNode, useState } from "react";

import type { Permission, Schemas } from "../../../api/client";
import { timeAgo } from "../../../labels";
import { EditIcon, InterviewIcon, MailIcon, PhoneIcon } from "../../ActionIcons";
import { ErrorMessage } from "../../ErrorMessage";
import { useNotesOf } from "../../useNotesOf";
import { WhatsAppIcon } from "../../WhatsApp";
import { fullWhen } from "../../when";
import { useHappened } from "./happened";
import type { SideTab } from "./SideTabs";

type Kind = Schemas["NoteSubjectType"];
/** How much of the last note is shown. */
const SAID = 220;
const LATELY = 3;

/** A figure with what it is over it and more of it under it. */
export function Fact({ label, more, children, title }: { label: string; more?: ReactNode; children: ReactNode; title?: string }) {
  return <div title={title}><dt>{label}</dt><dd className="cvs-figure">{children}</dd>{more && <dd className="cvs-more">{more}</dd>}</div>;
}

/** The last contact: how, when and by whom, with the words of the note it is (contact undefined: not known yet). */
export function LastSpoken({ kind, id, contact, permissions, onTab }: {
  kind: Kind; id: string;
  contact: { kind: string; at: string; by?: string | null } | null | undefined;
  permissions: Permission[]; onTab: (tab: SideTab) => void;
}) {
  const [now] = useState(() => Date.now());
  const notes = useNotesOf(kind, id, permissions);
  const note = notes.data?.items.find((n) => n.createdAt === contact?.at);
  const said = note?.body.replace(/\s*\n+\s*/g, " · ").trim() ?? "";
  const by = contact?.by === undefined && note && note.importedFrom !== "jobadder" ? note.authorName : contact?.by;
  if (!permissions.includes("notes:read") && !contact) return null;
  return (
    <section>
      <h4>Last contact</h4>
      <ErrorMessage error={notes.error} />
      {!contact ? <p className="cvs-more">{notes.data && contact === null ? "None on record yet." : "Loading…"}</p> : (
        <div className="cvs-spoken">
          <span className="cvs-how" aria-hidden="true">{howIcon(contact.kind)}</span>
          <div>
            <strong title={fullWhen(contact.at)}>{contact.kind}, {timeAgo(contact.at, now)}</strong>
            {said && <p>{said.length > SAID ? `${said.slice(0, SAID).trimEnd()}…` : said}</p>}
            {by && <span className="cvs-more">by {by}</span>}
          </div>
        </div>
      )}
      {(notes.data?.items.length ?? 0) > 1 && <button type="button" className="link small" onClick={() => { onTab("notes"); }}>All {notes.data?.items.length} notes</button>}
    </section>
  );
}

const howIcon = (kind: string) => (/^email/i.test(kind) ? <MailIcon /> : /^whatsapp/i.test(kind) ? <WhatsAppIcon /> : /call/i.test(kind) ? <PhoneIcon />
  : /interview|meeting/i.test(kind) ? <InterviewIcon /> : <EditIcon />);

export function Lately({ kind, id, permissions, onTab }: { kind: Kind; id: string; permissions: Permission[]; onTab: (tab: SideTab) => void }) {
  const [now] = useState(() => Date.now());
  const { items } = useHappened(kind, id, permissions);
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

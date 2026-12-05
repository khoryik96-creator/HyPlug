// Find HR › In HyPlug: who a person found is (the same LinkedIn profile)
// or may be (the same or a similar name), anywhere in the agency, with that
// contact's company and email, so their work email is known before anything
// is looked up.
import type { MouseEvent } from "react";

import type { Schemas } from "../api/client";
import { CopyText } from "./CopyButton";

type Person = Schemas["HrScanPerson"];
type Match = Schemas["HrScanMatch"];

const KIND: Record<Match["kind"], { label: string; tip: string }> = {
  profile: { label: "In HyPlug", tip: "A contact with this LinkedIn profile" },
  same_name: { label: "Same name", tip: "A contact with the same name, in any order (titles and bin/binti aside): may be them" },
  similar_name: { label: "Similar name", tip: "A contact whose name is inside this one, or this one inside theirs: may be them" },
};

const CHECK: Partial<Record<NonNullable<Match["emailCheckStatus"]>, string>> = {
  invalid: "does not exist", risky: "may not arrive",
};

const stop = (e: MouseEvent) => { e.stopPropagation(); };

/** Their work email is in HyPlug already: this profile, at this company, a work (not free mail) address not known to bounce. */
export const workEmailKnown = (p: Person) =>
  !!p.match && p.match.kind === "profile" && p.match.sameCompany && !!p.match.email && !p.match.emailPersonal && p.match.emailCheckStatus !== "invalid";

/** How sure a guess is, in words: "3 of 3 colleagues' addresses are spelled first.last@". */
export const guessBasis = (g: Schemas["EmailGuess"]) =>
  `${String(g.matches)} of ${String(g.of)} colleagues' addresses are spelled ${g.pattern}@`;

/** Their likely work email, free, from colleagues' addresses: not checked until it is saved on a contact. */
export function HRGuess({ guess }: { guess: Schemas["EmailGuess"] }) {
  return (
    <div className="hr-guess small" title={`${guessBasis(guess)}. Not checked yet: saved on a contact, it is checked with their mail server.`} onClick={stop}>
      <span className="hr-guess-label">Likely</span> <CopyText text={guess.email} what="email" />
    </div>
  );
}

/** The "In HyPlug" cell: New, or the contact they are or may be, with their email. */
export function HRMatch({ person }: { person: Person }) {
  const m = person.match;
  if (!m) return <span className="hr-chip new">New</span>;
  const kind = KIND[m.kind];
  const where = [m.title, m.sameCompany ? null : `at ${m.companyName}`].filter(Boolean).join(" · ");
  return (
    <div className="hr-match">
      <a className={`hr-chip ${m.kind === "profile" ? "have" : "dup"}`} href={`#/contacts/${m.contactId}`} title={kind.tip} onClick={stop}>{kind.label}</a>
      {m.kind !== "profile" && <a className="hr-match-name" href={`#/contacts/${m.contactId}`} onClick={stop}>{m.name}</a>}
      {(where || m.left) && <div className="muted small">{where}{m.left && <>{where ? " · " : ""}<span className="hr-match-left">left</span></>}</div>}
      {m.email ? (
        <div className="hr-match-email small" onClick={stop}>
          <CopyText text={m.email} what="email" />
          {m.emailPersonal && <span className="muted"> personal</span>}
          {m.emailCheckStatus && CHECK[m.emailCheckStatus] && <span className="hr-match-warn"> {CHECK[m.emailCheckStatus]}</span>}
        </div>
      ) : <div className="muted small">No email saved</div>}
      {m.more > 0 && <div className="muted small">{m.more === 1 ? "1 more contact may be them" : `${String(m.more)} more contacts may be them`}</div>}
    </div>
  );
}

/**
 * Someone in HyPlug is or may be them, with an email or elsewhere: look before unlocking theirs.
 * Not their own contact here with no email saved: that is just who the lookup is for.
 */
export const mayBeInHyPlug = (p: Person) => {
  const m = p.match;
  return !!m && !workEmailKnown(p) && !(m.kind === "profile" && m.sameCompany && !m.email);
};

/** Before an Apollo lookup: who in HyPlug is or may be them, with the email saved, so a credit is not spent on it. */
export function ApolloAlreadyIn({ match: m, asking }: { match: Match; asking: boolean }) {
  const where = m.sameCompany ? null : `at ${m.companyName}`;
  return (
    <div className="hr-apollo-box warn" role="note" aria-label="May be in HyPlug already">
      <span>
        <strong>{m.kind === "profile" ? "In HyPlug already" : `May be in HyPlug already (${KIND[m.kind].label.toLowerCase()})`}</strong><br />
        <a href={`#/contacts/${m.contactId}`}>{m.name}</a>{where && <span className="muted"> {where}</span>}
        {m.left && <span className="hr-match-left"> · left</span>}<br />
        {m.email ? <span className="hr-match-email"><CopyText text={m.email} what="email" />{m.emailPersonal && <span className="muted"> personal</span>}</span>
          : <span className="muted">No email saved</span>}
        {m.more > 0 && <><br /><span className="muted small">{m.more === 1 ? "1 more contact may be them" : `${String(m.more)} more contacts may be them`}</span></>}
        {asking && <><br /><span className="small">Check them before using a credit.</span></>}
      </span>
    </div>
  );
}

export type HRShow = "everyone" | "in" | "maybe" | "new";
/** Whether a person is shown under a filter of the "In HyPlug" column. */
export const shownUnder = (show: HRShow, p: Person) =>
  show === "everyone" || (show === "in" ? p.match?.kind === "profile" : show === "maybe" ? !!p.match && p.match.kind !== "profile" : !p.match);

/** How many found are in HyPlug, may be, or are new: each a filter, to go through who HyPlug has before looking anyone up. */
export function HRMatchFilter({ people, show, onShow }: { people: Person[]; show: HRShow; onShow: (show: HRShow) => void }) {
  const count = (s: HRShow) => people.filter((p) => shownUnder(s, p)).length;
  const emails = people.filter((p) => p.match?.email).length;
  const options: [HRShow, string][] = [["everyone", "Everyone"], ["in", "In HyPlug"], ["maybe", "May be"], ["new", "New"]];
  return (
    <span className="choose hr-match-filter" role="group" aria-label="Show">
      <span className="choose-label" aria-hidden="true">Show</span>
      <span className="segmented">
        {options.map(([value, label]) => (
          <button key={value} type="button" className={show === value ? "on" : undefined} aria-pressed={show === value}
            onClick={() => { onShow(value); }}>{label} {String(count(value))}</button>
        ))}
      </span>
      {emails > 0 && <span className="muted small">{emails} with an email</span>}
    </span>
  );
}

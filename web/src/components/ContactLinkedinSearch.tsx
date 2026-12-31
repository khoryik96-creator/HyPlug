// Search LinkedIn for a contact: a search box for their name (the form's first
// and last name until something is typed in it). With their company chosen and
// the LinkedIn companion, the people LinkedIn finds there are listed in the
// form, to pick the right one (contactPeople.ts; 1.295.0): the profile goes in
// the form, which fills in from it. Else LinkedIn's own people search opens in
// a new tab, with the company, and the profile's link is copied back. The same
// search stands on a contact's Employment check (ContactOnLinkedin.tsx), which
// keeps the one picked at once and takes a link pasted in the search box.
import { useId, useRef, useState } from "react";

import { useCompanion } from "../companion";
import type { PickedCompany } from "./CompanyPicker";
import { peopleSearch, peopleSearchUrl, profilePage } from "./contactLinkedin";
import { PEOPLE_NEEDS, type PersonFound, useContactPeople } from "./contactPeople";
import { companionLacks } from "./linkedin/byHandWords";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { LinkedinFoundList } from "./LinkedinPageFinder";

/** So many are listed at first. */
const FIRST = 5;

/**
 * fill: a new contact, whose form fills in from the profile. value: the LinkedIn profile in the form. onLink: there is no
 * form and no LinkedIn box around it, so a profile's link pasted in the search box is taken from there. busy: one is being kept.
 */
export function ContactLinkedinSearch({ firstName, lastName, company, value, onPick, fill = false, onLink, busy = false }: {
  firstName: string; lastName: string; company: PickedCompany | null; value: string; onPick: (person: PersonFound) => void; fill?: boolean;
  onLink?: (url: string) => void; busy?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const companion = useCompanion();
  const lacks = companionLacks(companion, PEOPLE_NEEDS);
  const able = companion.ready === true && !lacks;
  const listed = able && company !== null; // the people found are listed here
  const [typed, setTyped] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const query = typed ?? `${firstName} ${lastName}`.trim();
  const pasted = onLink ? profilePage(query) : "";
  const page = pasted || profilePage(value);
  const at = useContactPeople(query, company, page);
  const href = pasted ? "" : peopleSearch(query, company?.name ?? "");
  const find = () => {
    if (!query.trim() || at.busy) return;
    setTyped(query); // what is found stays as the pick fills in the name
    setAll(false);
    at.look();
  };
  const keep = () => { if (!busy) onLink?.(pasted); };
  const open = () => { if (pasted) keep(); else if (listed) find(); else if (href) window.open(href, "_blank", "noopener,noreferrer"); };
  const onLinkedin = (words: string) => <a href={href} target="_blank" rel="noopener noreferrer">{words}</a>;
  const found = (at.people ?? []).map((p) => ({ ...p, subtitle: [p.title, p.location].filter(Boolean).join(" · ") }));
  const picked = found.filter((p) => p.url === page);
  // The one picked alone, so the boxes it filled in are in sight again; the others are a click away.
  const shown = all ? found : picked.length > 0 ? picked : found.slice(0, FIRST);
  const notThis = at.another && picked.length === 0 && <button type="button" className="link small" onClick={at.another}>Not this company?</button>;
  const listing = found.length > 0 || (at.which ?? []).length > 0;
  return (
    <>
      <div className="field full company-linkedin-find contact-linkedin-search">
        <label htmlFor={id}>Search LinkedIn for the contact</label>
        <div className="row tight">
          <input ref={input} id={id} type="search" className="grow" placeholder="Their name, e.g. Dana Lim" value={query} maxLength={onLink ? 500 : 200}
            onChange={(e) => { setTyped(e.target.value); }}
            // Enter searches; it never saves the contact form around it. Not an input method's own (林, typed as "lin").
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); open(); } }} />
          {pasted ? <button type="button" className="primary" disabled={busy} onClick={keep}>{busy ? "Saving…" : "Save"}</button>
            : listed
            ? <button type="button" disabled={!query.trim() || at.busy || busy} onClick={find}>{at.busy ? "Searching…" : "Search"}</button>
            : href
              ? <a className="button" href={href} target="_blank" rel="noopener noreferrer">Search</a>
              : <button type="button" disabled>Search</button>}
        </div>
        {pasted ? <span className="muted small">Save keeps this profile on the contact.</span> : !at.searched && (listed
          ? <span className="muted small">The people LinkedIn finds at {at.firm} are listed here: {fill
            ? "pick the right one and the form fills in from their profile." : onLink ? "pick the right one and it is kept on the contact. Their profile’s link can be pasted here too."
              : "pick the right one, then Save."}</span>
          : able
            ? <span className="muted small">Choose their company to see the people LinkedIn finds right here. Without it, the search opens in a new tab.</span>
            : <NewTabHint typed={href !== ""} fill={fill} here={!!onLink} lacks={lacks} />)}
      </div>
      <LinkedinByHand what="people" why={at.why} error={at.error} onHand={at.byHand} onStop={at.stop} onRetry={at.retry} {...(onLink && {
        button: "Paste their profile’s link", goTo: input,
        way: `${at.why === "slow" ? "Wait a moment longer, or paste" : at.why === "none" ? "Try another spelling, or paste" : "You can paste"} their profile’s link in the search box.`,
      })} />
      {at.which && (
        <div className="full company-linkedin-results">
          {at.which.length > 0 ? <>
            <p className="muted small">HyPlug does not have {at.firm}’s LinkedIn page. Pick the right company to see its people:</p>
            <LinkedinFoundList found={at.which} value={at.chosen?.url ?? ""} onPick={(c) => { at.choose(c.url); }} />
          </> : <p className="muted small">LinkedIn found no company called {at.firm}. {onLinkedin("Search all of LinkedIn")} instead.</p>}
        </div>
      )}
      {found.length > 0 && (
        <div className="full company-linkedin-results">
          <p className="muted small">Found on LinkedIn for “{query.trim()}” at {at.firm}{shown === picked ? "" : ": pick the right one"}. {notThis}</p>
          <LinkedinFoundList found={shown} value={value} page={profilePage} disabled={busy} onPick={(p) => { setAll(false); onPick(p); }} />
          {shown.length < found.length && (
            <button type="button" className="link small" onClick={() => { setAll(true); }}>Show {found.length - shown.length} more</button>
          )}
        </div>
      )}
      {(listing || at.people || at.error) && picked.length === 0 && (
        <p className="full muted small contact-linkedin-else">
          {listing ? <>Not there? {onLinkedin("Search all of LinkedIn")} in a new tab.</>
            : notThis ? <>HyPlug looked at {at.chosen?.name} on LinkedIn. {notThis} Or {onLinkedin("search all of LinkedIn")} in a new tab.</>
            : <>{onLinkedin("Search all of LinkedIn")} in a new tab instead.</>}
        </p>
      )}
    </>
  );
}

/** LinkedIn's search opens in a new tab: what to do then (here: with the link in this very box), and what lists the people here instead. */
function NewTabHint({ typed, fill, here, lacks }: { typed: boolean; fill: boolean; here: boolean; lacks: "missing" | "old" | null }) {
  return (
    <>
      <span className="muted small">
        {!typed ? "Type their name: LinkedIn's people search opens in a new tab, with their company."
          : here ? "LinkedIn's people search opens in a new tab: copy their profile's link there and paste it in this box."
          : fill ? "Then paste their profile's link in the LinkedIn profile box: the form fills in from it."
            : "Then paste their profile's link in the LinkedIn box and Save."}
      </span>
      {lacks && <span className="muted small"><a href="#/companion">{lacks === "missing" ? "Set up" : "Update"} the LinkedIn companion</a> to pick them here instead.</span>}
    </>
  );
}

/** On a contact's card with no LinkedIn profile: the same search, as a link. */
export function ContactLinkedinSearchLink({ firstName, lastName, company }: { firstName: string; lastName: string; company: string }) {
  const href = peopleSearchUrl(firstName, lastName, company);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" title="LinkedIn's people search, in a new tab">Search LinkedIn</a> : <>—</>;
}

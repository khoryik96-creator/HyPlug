// Search LinkedIn for a contact: a search box for their name (the form's first
// and last name until something is typed in it). With their company chosen and
// the LinkedIn companion, the people LinkedIn finds there are listed in the
// form, to pick the right one (contactPeople.ts; 1.295.0): the profile goes in
// the form, which fills in from it. Else LinkedIn's own people search opens in
// a new tab, with the company, and the profile's link is copied back.
import { useId, useState } from "react";

import { useCompanion } from "../companion";
import type { PickedCompany } from "./CompanyPicker";
import { peopleSearch, peopleSearchUrl, profilePage } from "./contactLinkedin";
import { PEOPLE_NEEDS, type PersonFound, useContactPeople } from "./contactPeople";
import { companionLacks } from "./linkedin/byHandWords";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { LinkedinFoundList } from "./LinkedinPageFinder";

/** So many are listed at first. */
const FIRST = 5;

/** fill: a new contact, whose form fills in from the profile. value: the LinkedIn profile in the form. */
export function ContactLinkedinSearch({ firstName, lastName, company, value, onPick, fill = false }: {
  firstName: string; lastName: string; company: PickedCompany | null; value: string; onPick: (person: PersonFound) => void; fill?: boolean;
}) {
  const id = useId();
  const companion = useCompanion();
  const lacks = companionLacks(companion, PEOPLE_NEEDS);
  const able = companion.ready === true && !lacks;
  const listed = able && company !== null; // the people found are listed here
  const [typed, setTyped] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const query = typed ?? `${firstName} ${lastName}`.trim();
  const page = profilePage(value);
  const at = useContactPeople(query, company, page);
  const href = peopleSearch(query, company?.name ?? "");
  const find = () => {
    if (!query.trim() || at.busy) return;
    setTyped(query); // what is found stays as the pick fills in the name
    setAll(false);
    at.look();
  };
  const open = () => { if (listed) find(); else if (href) window.open(href, "_blank", "noopener,noreferrer"); };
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
          <input id={id} type="search" className="grow" placeholder="Their name, e.g. Dana Lim" value={query} maxLength={200}
            onChange={(e) => { setTyped(e.target.value); }}
            // Enter searches; it never saves the contact form around it. Not an input method's own (林, typed as "lin").
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); open(); } }} />
          {listed
            ? <button type="button" disabled={!query.trim() || at.busy} onClick={find}>{at.busy ? "Searching…" : "Search"}</button>
            : href
              ? <a className="button" href={href} target="_blank" rel="noopener noreferrer">Search</a>
              : <button type="button" disabled>Search</button>}
        </div>
        {!at.searched && (listed
          ? <span className="muted small">The people LinkedIn finds at {at.firm} are listed here: {fill
            ? "pick the right one and the form fills in from their profile." : "pick the right one, then Save."}</span>
          : able
            ? <span className="muted small">Choose their company to see the people LinkedIn finds right here. Without it, the search opens in a new tab.</span>
            : <NewTabHint typed={href !== ""} fill={fill} lacks={lacks} />)}
      </div>
      <LinkedinByHand what="people" why={at.why} error={at.error} onHand={at.byHand} onStop={at.stop} onRetry={at.retry} />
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
          <LinkedinFoundList found={shown} value={value} page={profilePage} onPick={(p) => { setAll(false); onPick(p); }} />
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

/** LinkedIn's search opens in a new tab: what to do then, and what lists the people here instead. */
function NewTabHint({ typed, fill, lacks }: { typed: boolean; fill: boolean; lacks: "missing" | "old" | null }) {
  return (
    <>
      <span className="muted small">
        {!typed ? "Type their name: LinkedIn's people search opens in a new tab, with their company."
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

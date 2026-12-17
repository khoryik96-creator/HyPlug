// Search LinkedIn for a contact: a search box for their name (the form's first
// and last name until something is typed in it), searched with their company
// in LinkedIn's people search in a new tab. The recruiter copies the right
// profile's link back into the form (on a new contact, Fill in from LinkedIn
// then reads it).
import { useId, useState } from "react";

import { peopleSearch, peopleSearchUrl } from "./contactLinkedin";

/** fill: the form offers Fill in from LinkedIn (a new contact). */
export function ContactLinkedinSearch({ firstName, lastName, company, fill = false }: {
  firstName: string; lastName: string; company: string | null | undefined; fill?: boolean;
}) {
  const id = useId();
  const [typed, setTyped] = useState<string | null>(null);
  const query = typed ?? `${firstName} ${lastName}`.trim();
  const href = peopleSearch(query, company ?? "");
  const open = () => { if (href) window.open(href, "_blank", "noopener,noreferrer"); };
  return (
    <div className="field full company-linkedin-find contact-linkedin-search">
      <label htmlFor={id}>Search LinkedIn for the contact</label>
      <div className="row tight">
        <input id={id} type="search" className="grow" placeholder="Their name, e.g. Dana Lim" value={query} maxLength={200}
          onChange={(e) => { setTyped(e.target.value); }}
          // Enter searches; it never saves the contact form around it.
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); open(); } }} />
        {href
          ? <a className="button" href={href} target="_blank" rel="noopener noreferrer">Search</a>
          : <button type="button" disabled>Search</button>}
      </div>
      <span className="muted small">
        {!href ? "Type their name: LinkedIn's people search opens in a new tab, with their company."
          : fill ? "Then paste their profile's link in the LinkedIn profile box: the form fills in from it."
            : "Then paste their profile's link in the LinkedIn box and Save."}
      </span>
    </div>
  );
}

/** On a contact's card with no LinkedIn profile: the same search, as a link. */
export function ContactLinkedinSearchLink({ firstName, lastName, company }: { firstName: string; lastName: string; company: string }) {
  const href = peopleSearchUrl(firstName, lastName, company);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" title="LinkedIn's people search, in a new tab">Search LinkedIn</a> : <>—</>;
}

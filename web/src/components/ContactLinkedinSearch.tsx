// Search LinkedIn for a contact: LinkedIn's people search for their name and
// company, opened in a new tab. The recruiter copies the right profile's link
// back into the form (on a new contact, Fill in from LinkedIn then reads it).
import { peopleSearchUrl } from "./contactLinkedin";

/** fill: the form offers Fill in from LinkedIn (a new contact). */
export function ContactLinkedinSearch({ firstName, lastName, company, fill = false }: {
  firstName: string; lastName: string; company: string | null | undefined; fill?: boolean;
}) {
  const href = peopleSearchUrl(firstName, lastName, company ?? "");
  return (
    <div className="full row contact-linkedin-search">
      {href
        ? <a className="doc-btn" href={href} target="_blank" rel="noopener noreferrer">Search LinkedIn</a>
        : <button type="button" className="doc-btn" disabled>Search LinkedIn</button>}
      <span className="muted small">
        {!href ? "Type their name to search LinkedIn for them."
          : fill ? "Copy their profile's link into LinkedIn profile, then Fill in from LinkedIn."
            : "Copy their profile's link into LinkedIn, then Save."}
      </span>
    </div>
  );
}

/** On a contact's card with no LinkedIn profile: the same search, as a link. */
export function ContactLinkedinSearchLink({ firstName, lastName, company }: { firstName: string; lastName: string; company: string }) {
  const href = peopleSearchUrl(firstName, lastName, company);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" title="LinkedIn's people search, in a new tab">Search LinkedIn</a> : <>—</>;
}

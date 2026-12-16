// The Job ads panel's top row (1.209.0, "too many buttons"): Download and
// Edit for the open ad, then Links (the careers page and the job feeds) and
// New ad, each a short menu instead of a row of icons.
import { useState } from "react";

import type { Schemas } from "../api/client";
import { downloadFrom } from "../api/files";
import { careersUrl } from "../careersRoute";
import { ActionMenu, MenuChoice } from "./ActionMenu";
import { EditIcon } from "./ActionIcons";
import { exportName, EXPORT_TYPES, type Shown } from "./AdVersions";
import { ErrorMessage } from "./ErrorMessage";

type Ad = Schemas["JobAd"];
type Version = Schemas["JobAdVersion"];
const NAMES: Record<Version, string> = { blind: "Blind", original: "Original" };

/** Download and Edit, for the ad that is open (the one opened last, if several are). */
export function OpenAdTools({ ad, view, canEdit, onEdit }: { ad: Ad; view: Shown; canEdit: boolean; onEdit: () => void }) {
  const [error, setError] = useState<unknown>(null);
  // The version on screen; side by side, both (each named).
  const versions: Version[] = view === "both" ? ["blind", "original"] : [view];
  const get = (version: Version, format: keyof typeof EXPORT_TYPES) => {
    setError(null);
    downloadFrom(`/v1/job-ads/${ad.id}/export?version=${version}&format=${format}`,
      exportName(version === "blind" ? ad.blindTitle : ad.title, version, format), EXPORT_TYPES[format])
      .catch((e: unknown) => { setError(e); });
  };
  const menuOf = (close: () => void) => {
    const choices = (v: Version) => <>
      <MenuChoice onClick={() => { close(); get(v, "docx"); }}>Word (.docx)</MenuChoice>
      <MenuChoice onClick={() => { close(); get(v, "pdf"); }}>PDF</MenuChoice>
    </>;
    if (versions.length === 1) return choices(versions[0] ?? "blind");
    return versions.map((v) => (
      <div key={v} role="group" aria-label={NAMES[v]} className="action-menu-group">
        <span className="action-menu-head muted small" aria-hidden="true">{NAMES[v]}</span>
        {choices(v)}
      </div>
    ));
  };
  return (
    <>
      <ActionMenu label="Download" name={`Download ${ad.title}`} title={`Download ${ad.title}`} menuClass="download-menu">
        {(close) => <>
          {/* Which ad (with several open, the one opened last: 1.209.1); its name is the menu's name for screen readers. */}
          <span className="action-menu-head action-menu-ad muted small" aria-hidden="true">{ad.title}</span>
          {menuOf(close)}
        </>}
      </ActionMenu>
      {canEdit && <button type="button" className="btn-icon" title={`Edit ${ad.title}`} onClick={onEdit}><EditIcon /> Edit</button>}
      {error !== null && <ErrorMessage error={error} />}
    </>
  );
}

/** The careers page (and this job's ad on it, if one is shown), the job feed and LinkedIn's, each opening in a new tab. */
export function LinksMenu({ slug, shownAd }: { slug: string; shownAd?: Ad }) {
  const origin = window.location.origin;
  const link = (href: string, words: string, close: () => void, note?: string, mark?: boolean) => (
    <a role="menuitem" href={href} target="_blank" rel="noreferrer" onClick={close}>
      <span>
        <strong>{mark && <span className="linkedin-mark" aria-hidden="true">in</span>}{words} <span aria-hidden="true">↗</span></strong>
        {note && <span className="muted small">{note}</span>}
      </span>
    </a>
  );
  return (
    <ActionMenu label="Links" name="Links">
      {(close) => <>
        {shownAd && link(careersUrl(origin, slug, shownAd.id), "This ad on the careers page", close)}
        {link(careersUrl(origin, slug), "Careers page", close)}
        <div role="separator" className="action-menu-sep" />
        {link(`${origin}/v1/public/careers/${slug}/jobs.xml`, "Job feed", close)}
        {/* The address LinkedIn is given for job wrapping (1.134.0). */}
        {link(`${origin}/v1/public/careers/${slug}/linkedin.xml`, "LinkedIn job feed", close, "The address you give LinkedIn for job wrapping", true)}
      </>}
    </ActionMenu>
  );
}

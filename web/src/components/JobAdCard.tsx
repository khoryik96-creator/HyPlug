// One job ad on the job page: a card with its title, status and facts that
// opens to the ad as written and its blind version (both, or one at a time).
import { type ReactNode, useState } from "react";

import type { Schemas } from "../api/client";
import { careersUrl } from "../careersRoute";
import { CHANNEL, countryName } from "../labels";
import { ArchiveIcon, BlindIcon, EditIcon, IconButton, PageIcon, SendIcon, SideBySideIcon, UndoIcon } from "./ActionIcons";
import { AdVersions, Exports, type Shown } from "./AdVersions";
import { CopyButton } from "./CopyButton";
import { useFieldSettings } from "./useFieldSettings";
import { useAdFreshness } from "./adFresh";

type Ad = Schemas["JobAd"];
const STATUS: Record<Ad["status"], string> = { draft: "Draft", published: "Published", closed: "Closed" };
const VIEWS: [Shown, string, ReactNode][] = [["blind", "Blind", <BlindIcon key="b" />], ["original", "As written", <PageIcon key="o" />], ["both", "Side by side", <SideBySideIcon key="s" />]];

export function AdCard({ ad, startOpen, canEdit, busy, careersSlug, onEdit, onStatus }: {
  ad: Ad;
  startOpen: boolean;
  /** May change it now (not while another ad is being written). */
  canEdit: boolean;
  busy: boolean;
  careersSlug?: string;
  onEdit: () => void;
  onStatus: (status: Ad["status"]) => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [view, setView] = useState<Shown>(ad.publishBlind ? "blind" : "original"); // what candidates see on the careers page
  const { blinding, blindFresh, publishedFresh } = useAdFreshness(ad);
  const fs = useFieldSettings();
  const facts = [
    [ad.location, ad.country ? countryName(ad.country) : null].filter(Boolean).join(", "),
    ad.workArrangement && fs.label("work_arrangement", ad.workArrangement),
    ad.salaryText,
    ad.closesOn && `closes ${ad.closesOn}`,
  ].filter(Boolean).join(" · ");
  return (
    <article className={`posting-card${open ? " open" : ""}${blindFresh || publishedFresh ? " fresh" : ""}`} aria-label={ad.title}>
      <header className="posting-card-head">
        <div className="posting-card-name">
          <div className="row">
            <button type="button" className="fold-toggle posting-card-title" aria-expanded={open} onClick={() => { setOpen(!open); }}>
              {ad.title}
            </button>
            <span className={`badge ${ad.status}`}>{STATUS[ad.status]}</span>
            {blinding && <span className="badge posting-blinding" role="status">AI writing the blind ad…</span>}
            {blindFresh && <span className="badge posting-fresh" role="status">✓ Blind ad ready</span>}
            {publishedFresh && <span className="badge posting-fresh" role="status">✓ Just published</span>}
          </div>
          <span className="posting-card-facts muted small">
            {[facts, ad.status === "published" && `${ad.publishBlind ? "blind" : "as written"} on the careers page`].filter(Boolean).join(" · ")}
          </span>
        </div>
        <span className="row posting-card-actions">
          {/* The shown version's downloads, beside Publish (Side by side: each column has its own). */}
          {open && view !== "both" && <Exports ad={ad} version={view} title={view === "blind" ? ad.blindTitle : ad.title} />}
          {canEdit && <>
            <IconButton label="Edit" tip="Edit ad" icon={<EditIcon />} className="icon-outline" onClick={() => { setOpen(true); onEdit(); }} />
            {ad.status !== "published" && (
              <IconButton label="Publish" tip="Publish on the careers page" icon={<SendIcon />} className="icon-outline" disabled={busy} onClick={() => { onStatus("published"); }} />
            )}
            {ad.status === "published" && (
              <IconButton label="Unpublish" tip="Take off the careers page" icon={<UndoIcon />} className="icon-outline" disabled={busy} onClick={() => { onStatus("draft"); }} />
            )}
            {ad.status !== "closed" && (
              <IconButton label="Close ad" tip="Close the ad: off the careers page, kept here" icon={<ArchiveIcon />} className="icon-outline" disabled={busy} onClick={() => { onStatus("closed"); }} />
            )}
          </>}
        </span>
      </header>
      {open && (
        <div className="posting-card-body">
          <AdVersions ad={ad} canEdit={canEdit} show={view} tools={(
            // Which version to show, as icons beside Rewrite with AI at the top.
            <div className="segmented icon-views" role="group" aria-label="Show">
              {VIEWS.map(([v, label, icon]) => {
                const name = v === "blind" && blindFresh ? `✓ ${label}` : label;
                return (
                  <button key={v} type="button" aria-pressed={view === v} aria-label={name} title={name}
                    className={[view === v && "on", v === "blind" && blindFresh && "fresh", v === "blind" && blinding && "blinding"].filter(Boolean).join(" ") || undefined}
                    onClick={() => { setView(v); }}>{icon}</button>
                );
              })}
            </div>
          )} />
          {ad.status === "published" && careersSlug && <ShareLinks slug={careersSlug} adId={ad.id} />}
        </div>
      )}
    </article>
  );
}

const BOARDS = ["jobstreet", "linkedin", "indeed", "facebook"] as const;

/**
 * Links to this ad for each job board: post the ad there with its link, and
 * applicants who come through it are recorded as coming from that board.
 */
function ShareLinks({ slug, adId }: { slug: string; adId: string }) {
  return (
    <details className="share">
      <summary>Links for job boards</summary>
      <table>
        <tbody>
          {BOARDS.map((board) => {
            const url = careersUrl(window.location.origin, slug, adId, board);
            return (
              <tr key={board}>
                <td>{CHANNEL[board]}</td>
                <td><code>{url}</code></td>
                <td>
                  <CopyButton text={url} what={`the ${CHANNEL[board]} link`} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

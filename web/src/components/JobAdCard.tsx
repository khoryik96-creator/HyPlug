// One job ad on the job page: a card with its title, status and facts that
// opens to the ad as written and its blind version (both, or one at a time).
// Its status is a menu (1.209.0): Publish, Unpublish, Close ad; an ad not on
// the careers page has its Publish button in the open too (in the menu alone
// it was taken for gone). The panel's top row has its Download and Edit.
import type { Schemas } from "../api/client";
import { careersUrl } from "../careersRoute";
import { CHANNEL, countryName } from "../labels";
import { ActionMenu, MenuChoice } from "./ActionMenu";
import { AdVersions, type Shown } from "./AdVersions";
import { CopyButton } from "./CopyButton";
import { useFieldSettings } from "./useFieldSettings";
import { useAdFreshness } from "./adFresh";

type Ad = Schemas["JobAd"];
const STATUS: Record<Ad["status"], string> = { draft: "Draft", published: "Published", closed: "Closed" };
const VIEWS: [Shown, string, string][] = [
  ["blind", "Blind", "The blind ad: the client not named"], ["original", "Original", "The ad as written"], ["both", "Both", "Both, side by side"],
];

export function AdCard({ ad, open, view, canEdit, busy, careersSlug, onOpen, onView, onStatus }: {
  ad: Ad;
  open: boolean;
  /** Which version it shows. */
  view: Shown;
  /** May change it now (not while another ad is being written). */
  canEdit: boolean;
  busy: boolean;
  careersSlug?: string;
  onOpen: (open: boolean) => void;
  onView: (view: Shown) => void;
  onStatus: (status: Ad["status"]) => void;
}) {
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
            <button type="button" className="fold-toggle posting-card-title" aria-expanded={open} onClick={() => { onOpen(!open); }}>
              {ad.title}
            </button>
            {canEdit ? <StatusMenu ad={ad} busy={busy} onStatus={onStatus} /> : <span className={`badge ${ad.status}`}>{STATUS[ad.status]}</span>}
            {blinding && <span className="badge posting-blinding" role="status">AI writing the blind ad…</span>}
            {blindFresh && <span className="badge posting-fresh" role="status">✓ Blind ad ready</span>}
            {publishedFresh && <span className="badge posting-fresh" role="status">✓ Just published</span>}
          </div>
          <span className="posting-card-facts muted small">
            {[facts, ad.status === "published" && `${ad.publishBlind ? "blind" : "as written"} on the careers page`].filter(Boolean).join(" · ")}
          </span>
        </div>
        {canEdit && ad.status !== "published" && (
          <button type="button" className="posting-publish" disabled={busy} onClick={() => { onStatus("published"); }}
            title={`Puts the ${ad.publishBlind ? "blind ad (the client not named)" : "ad as written"} on your careers page. Edit chooses which.`}>
            Publish on careers page
          </button>
        )}
      </header>
      {open && (
        <div className="posting-card-body">
          <AdVersions ad={ad} canEdit={canEdit} show={view} tools={(
            // Which version to show, in words, at the top right (beside the AI's rewrite line).
            <div className="segmented posting-views" role="group" aria-label="Show">
              {VIEWS.map(([v, label, tip]) => (
                <button key={v} type="button" aria-pressed={view === v} title={tip}
                  className={[view === v && "on", v === "blind" && blindFresh && "fresh", v === "blind" && blinding && "blinding"].filter(Boolean).join(" ") || undefined}
                  onClick={() => { onView(v); }}>{v === "blind" && blindFresh ? `✓ ${label}` : label}</button>
              ))}
            </div>
          )} />
          {ad.status === "published" && careersSlug && <ShareLinks slug={careersSlug} adId={ad.id} />}
        </div>
      )}
    </article>
  );
}

/** The ad's status as a menu of the changes it allows (the same ones the card's buttons gave before 1.209.0). */
function StatusMenu({ ad, busy, onStatus }: { ad: Ad; busy: boolean; onStatus: (status: Ad["status"]) => void }) {
  const to = (status: Ad["status"], close: () => void) => () => { close(); onStatus(status); };
  return (
    <ActionMenu label={STATUS[ad.status]} name={`Status of ${ad.title}`} buttonClass={`badge ${ad.status} status-menu`}
      title="Change the ad's status" menuClass="status-menu-list">
      {(close) => <>
        {ad.status !== "published" && <MenuChoice disabled={busy} note="On the careers page" onClick={to("published", close)}>Publish</MenuChoice>}
        {ad.status === "published" && <MenuChoice disabled={busy} note="Off the careers page, back to a draft" onClick={to("draft", close)}>Unpublish</MenuChoice>}
        {ad.status !== "closed" && <MenuChoice disabled={busy} note="Off the careers page, kept here" onClick={to("closed", close)}>Close ad</MenuChoice>}
      </>}
    </ActionMenu>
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

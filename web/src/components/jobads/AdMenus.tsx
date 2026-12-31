// The menus of a job's ad (1.307.0): Publish (or, once live, what candidates
// see and taking it down), Edit, Share and the rest. Edit and Publish ask
// which version: the blind ad or the original one.
import { type ReactNode, useEffect, useState } from "react";

import { downloadFrom } from "../../api/files";
import { careersUrl } from "../../careersRoute";
import { CHANNEL, formatDay } from "../../labels";
import { EditIcon, GlobeIcon, LinkIcon, MaskIcon, MoreIcon, PageIcon, RefreshIcon, SendOutIcon, SideBySideIcon, SparkIcon } from "../ActionIcons";
import { ActionMenu, MenuChoice } from "../ActionMenu";
import { copyText } from "../CopyButton";
import type { Ad, adStage, Shown, Version } from "./adState";

/** What an ad may be changed to from its menu. */
export type AdChange = { status?: Ad["status"]; publishBlind?: boolean };

const BLIND = "Client not named";
const ORIGINAL = "As written, names the client";
const Dot = () => <i className="posting-dot" aria-hidden="true" />;

/** The last step: Publish and which version; once live, a green button to change that or take it down. */
export function PublishMenu({ ad, stage, busy, onChange, onEditDate }: {
  ad: Ad; stage: ReturnType<typeof adStage>; busy: boolean; onChange: (change: AdChange) => void; onEditDate: () => void;
}) {
  const up = ad.status === "published";
  const pick = (close: () => void, change: AdChange) => () => { close(); onChange(change); };
  const version = (close: () => void, publishBlind: boolean) => {
    const now = up && ad.publishBlind === publishBlind;
    const words = publishBlind ? "blind ad" : "original ad";
    return (
      <MenuChoice icon={publishBlind ? <MaskIcon /> : <PageIcon />} disabled={busy} className={now || (!up && publishBlind) ? "on" : undefined}
        note={`${publishBlind ? BLIND : ORIGINAL}${now && stage.live ? " · shown now" : ""}`}
        onClick={now ? close : pick(close, up ? { publishBlind } : { status: "published", publishBlind })}>
        {up ? `The ${words}` : `Publish the ${words}`}
      </MenuChoice>
    );
  };
  const [look, label]: [string, ReactNode] = stage.live
    ? ["posting-live", <><Dot />{stage.liveFresh ? "Now on your careers page" : "On your careers page"}</>]
    : up ? ["posting-past", "Closing date passed"]
      : stage.byItself ? ["posting-waits", "Goes live by itself"]
        : ["posting-publish primary", ad.status === "closed" ? "Publish again" : "Publish"];
  return (
    <ActionMenu label={label} name={up ? "What candidates see" : "Publish"} buttonClass={look} menuClass="posting-menu from-left">
      {(close) => <>
        {up && !stage.live && ad.closesOn && (
          <MenuChoice icon={<EditIcon />} className="on" note={`It closed on ${formatDay(ad.closesOn)}: off your careers page`}
            onClick={() => { close(); onEditDate(); }}>Change the closing date</MenuChoice>
        )}
        {stage.byItself && <span className="action-menu-head muted small">Without waiting for the AI</span>}
        {version(close, true)}
        {version(close, false)}
        {ad.status !== "closed" && <>
          <div role="separator" className="action-menu-sep" />
          {up && <MenuChoice disabled={busy} note="Back to a draft" onClick={pick(close, { status: "draft" })}>Take it down</MenuChoice>}
          <MenuChoice disabled={busy} note={up ? "Off your careers page, kept here" : "Not needed any more, kept here"} onClick={pick(close, { status: "closed" })}>Close the ad</MenuChoice>
        </>}
      </>}
    </ActionMenu>
  );
}

/** Edit: the blind ad or the original one. */
export function EditMenu({ ad, shown, writing, onEdit }: {
  ad: Ad; shown: Shown;
  /** The AI is writing the blind ad now, and would write over what is typed in it. */
  writing: boolean;
  onEdit: (version: Version) => void;
}) {
  return (
    <ActionMenu label={<><EditIcon /> Edit</>} name={`Edit ${ad.title}`} buttonClass="posting-tool" menuClass="posting-menu">
      {(close) => <>
        <MenuChoice icon={<MaskIcon />} className={shown === "original" ? undefined : "on"} disabled={writing}
          note={writing ? "Once the AI has written it" : "What candidates read, client not named"}
          onClick={() => { close(); onEdit("blind"); }}>Edit the blind ad</MenuChoice>
        <MenuChoice icon={<PageIcon />} className={shown === "original" ? "on" : undefined} note="As written, with pay, place and dates"
          onClick={() => { close(); onEdit("original"); }}>Edit the original ad</MenuChoice>
      </>}
    </ActionMenu>
  );
}

const BOARDS = ["jobstreet", "linkedin", "indeed", "facebook"] as const;

/** Share: this ad's link (one for each job board, so applicants are marked with where they came from), the careers page and its feeds. */
export function ShareMenu({ ad, live, slug, onFailed }: { ad: Ad; live: boolean; slug: string; onFailed: (url: string) => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => { setCopied(false); }, 2000);
    return () => { clearTimeout(t); };
  }, [copied]);
  const origin = window.location.origin;
  const copy = (url: string, close: () => void) => () => {
    close();
    void copyText(url).then((ok) => { if (ok) setCopied(true); else onFailed(url); });
  };
  const page = (href: string, words: string, close: () => void, icon?: ReactNode, note?: string) => (
    <a role="menuitem" href={href} target="_blank" rel="noreferrer" onClick={close}>
      {icon}<span><strong>{words} <span aria-hidden="true">↗</span></strong>{note && <span className="muted small">{note}</span>}</span>
    </a>
  );
  return (
    <>
      <ActionMenu label={copied ? "Link copied" : <><SendOutIcon /> Share</>} name={`Share ${ad.title}`} buttonClass={`posting-tool${copied ? " copied" : ""}`} menuClass="posting-menu">
        {(close) => <>
          {live ? <>
            <MenuChoice icon={<LinkIcon />} className="on" note="To this ad on your careers page" onClick={copy(careersUrl(origin, slug, ad.id), close)}>Copy the link</MenuChoice>
            {page(careersUrl(origin, slug, ad.id), "Open the ad", close, <GlobeIcon />)}
            <div role="group" aria-label="Copy the link for a job board" className="action-menu-group">
              <span className="action-menu-head muted small" aria-hidden="true">Copy the link for a job board</span>
              <div className="posting-boards">
                {BOARDS.map((board) => (
                  <button key={board} type="button" role="menuitem" title={`Applicants who come through it are marked as from ${CHANNEL[board]}`}
                    onClick={copy(careersUrl(origin, slug, ad.id, board), close)}>{CHANNEL[board]}</button>
                ))}
              </div>
            </div>
          </> : <span className="action-menu-head muted small">Publish the ad to share its link</span>}
          <div role="separator" className="action-menu-sep" />
          {page(careersUrl(origin, slug), "Your careers page", close)}
          {page(`${origin}/v1/public/careers/${slug}/jobs.xml`, "Job feed", close)}
          {/* The address LinkedIn is given for job wrapping (1.134.0). */}
          {page(`${origin}/v1/public/careers/${slug}/linkedin.xml`, "LinkedIn job feed", close, undefined, "The address you give LinkedIn for job wrapping")}
        </>}
      </ActionMenu>
      <span className="visually-hidden" role="status">{copied ? "Link copied" : ""}</span>
    </>
  );
}

const EXPORT_TYPES = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pdf: "application/pdf" } as const;
const NAMES: Record<Version, string> = { blind: "Download the blind ad", original: "Download the original ad" };

/** The file name the API also gives: "Finance Manager (blind).pdf". */
export function exportName(title: string, version: Version, format: keyof typeof EXPORT_TYPES): string {
  const name = title.replace(/[^\p{L}\p{N}]+/gu, " ").trim().slice(0, 80) || "Job ad";
  return `${name}${version === "blind" ? " (blind)" : ""}.${format}`;
}

/** The rest: both versions at once, the one on screen as Word or PDF (either, when both are), and writing the blind ad again. */
export function MoreMenu({ ad, shown, canEdit, busy, onShow, onRewrite, onRemake, onError }: {
  ad: Ad; shown: Shown; canEdit: boolean; busy: boolean;
  onShow: (shown: Shown) => void; onRewrite: () => void; onRemake: () => void; onError: (error: unknown) => void;
}) {
  const versions: Version[] = shown === "both" ? ["blind", "original"] : [shown];
  const get = (version: Version, format: keyof typeof EXPORT_TYPES) => {
    onError(null);
    downloadFrom(`/v1/job-ads/${ad.id}/export?version=${version}&format=${format}`,
      exportName(version === "blind" ? ad.blindTitle : ad.title, version, format), EXPORT_TYPES[format]).catch(onError);
  };
  return (
    <ActionMenu caret={false} label={<><MoreIcon /><span className="visually-hidden">More</span></>} title="Show both, download, write it again"
      name={`More for ${ad.title}`} buttonClass="posting-tool posting-more" menuClass="posting-menu">
      {(close) => <>
        {shown === "both"
          ? <MenuChoice icon={<PageIcon />} onClick={() => { close(); onShow(ad.publishBlind ? "blind" : "original"); }}>One at a time</MenuChoice>
          : <MenuChoice icon={<SideBySideIcon />} note="The blind ad and the original together" onClick={() => { close(); onShow("both"); }}>Show both</MenuChoice>}
        {canEdit && <>
          <MenuChoice icon={<SparkIcon />} disabled={busy} note="Choose the tone and what else to take out" onClick={() => { close(); onRewrite(); }}>
            Write the blind ad again with AI
          </MenuChoice>
          {ad.blindEdited && (
            <MenuChoice icon={<RefreshIcon />} disabled={busy} note="Without the AI: only the client&apos;s name and details go" onClick={() => { close(); onRemake(); }}>
              Make it again from the original
            </MenuChoice>
          )}
        </>}
        {versions.map((v) => (
          <div key={v} role="group" aria-label={NAMES[v]} className="action-menu-group posting-downloads">
            <span className="action-menu-head muted small" aria-hidden="true">{NAMES[v]}</span>
            <div className="posting-boards">
              <button type="button" role="menuitem" onClick={() => { close(); get(v, "docx"); }}>Word</button>
              <button type="button" role="menuitem" onClick={() => { close(); get(v, "pdf"); }}>PDF</button>
            </div>
          </div>
        ))}
      </>}
    </ActionMenu>
  );
}

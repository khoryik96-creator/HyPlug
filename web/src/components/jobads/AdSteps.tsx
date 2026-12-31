// The way of an ad to the careers page, on top of it (1.307.0): written,
// blinded by the AI (and what to check), live. The last step is the button
// that publishes it. Under them, what needs a word: why the AI wrote nothing,
// a blind ad out of date, why it is not up by itself.
import { type ReactNode, useId, useState } from "react";

import { onCareersPage } from "../JobFilePicker";
import { AdChecks } from "./AdChecks";
import { type AdChange, PublishMenu } from "./AdMenus";
import type { Ad, adStage, Rewrite } from "./adState";

const Tick = () => <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4.5 4.5L19 7" /></svg>;
type Mark = "done" | "busy" | "look" | "todo";
const Step = ({ mark, children, className = "" }: { mark: Mark; children: ReactNode; className?: string }) => (
  <li className={`posting-step ${mark} ${className}`.trim()}>
    <i className="posting-mark" aria-hidden="true">{mark === "done" ? <Tick /> : mark === "look" ? "!" : null}</i>{children}
  </li>
);

/** Where an ad stands, in plain words. */
export const stateOf = (ad: Ad) =>
  onCareersPage(ad) ? "On your careers page" : ad.status === "published" ? "Closing date passed" : ad.status === "closed" ? "Closed" : "Not published yet";

export function AdSteps({ ad, latest, read, stage, canEdit, busy, onChange, onEdit, onRewrite, onRemake, children }: {
  ad: Ad;
  /** Its latest rewrite by the AI, if any. */
  latest: Rewrite | undefined;
  /** Whether its rewrites are read: until then nothing says who blinded it. */
  read: boolean;
  stage: ReturnType<typeof adStage>;
  /** May change it now (not while something of it is being written). */
  canEdit: boolean;
  busy: boolean;
  onChange: (change: AdChange) => void;
  /** Opens the original ad to edit. */
  onEdit: () => void;
  onRewrite: () => void;
  onRemake: () => void;
  /** At the right end: New ad. */
  children?: ReactNode;
}) {
  const [checking, setChecking] = useState(false);
  const checks = useId();
  const byAI = latest?.status === "done" && ad.blindEdited; // not once it was made again from the original
  const things = byAI ? latest.warnings : [];
  const failed = stage.failed;
  const [mark, words]: [Mark, string] = !ad.description ? ["todo", "Blind ad"]
    : stage.blinding ? ["busy", "AI writing the blind ad…"]
    : failed ? ["look", ad.blindEdited ? "The AI did not write it again" : "The AI wrote no blind ad"]
      : ad.blindOutdated ? ["look", "Blind ad out of date"]
        : ["done", byAI ? `Blinded by the AI${stage.blindFresh ? ", just now" : ""}` : read && !latest && ad.blindEdited ? "Blinded by hand" : "Blinded"];
  return (
    <>
      <div className="posting-steps">
        <ol aria-label="From written to live">
          {ad.description
            ? <Step mark="done" className="posting-written"><span>Written</span></Step>
            : <Step mark="todo">{canEdit ? <button type="button" className="link" onClick={onEdit}>Write its text</button> : "No text yet"}</Step>}
          <Step mark={mark}>
            <span role="status">{words}</span>
            {things.length > 0 && !stage.blinding && (
              <button type="button" className="posting-check" aria-expanded={checking} aria-controls={checks} onClick={() => { setChecking(!checking); }}>
                {things.length} to check
              </button>
            )}
          </Step>
          <li className="posting-step posting-last">
            {canEdit
              ? <PublishMenu ad={ad} stage={stage} busy={busy} onChange={onChange} onEditDate={onEdit} />
              : <span className={stage.live ? "posting-live" : "posting-off"}>{stage.live && <i className="posting-dot" aria-hidden="true" />}{stateOf(ad)}</span>}
          </li>
        </ol>
        {children}
      </div>
      <AdChecks id={checks} open={checking} things={things} onRewrite={canEdit ? onRewrite : undefined} />
      {failed && (
        <div className="posting-note" role="alert"><p>{latest?.error}</p>
          {canEdit && <button type="button" className="link" onClick={onRewrite}>Write it again with AI</button>}</div>
      )}
      {stage.keptOff && <p className="posting-note" role="status">Not on your careers page yet. {stage.keptOff}</p>}
      {ad.blindOutdated && !stage.blinding && (
        <div className="posting-note"><p>The original ad changed after the blind ad was written.</p>
          {canEdit && <>
            {!failed && <button type="button" className="link" onClick={onRewrite}>Write it again with AI</button>}
            {ad.blindEdited && <button type="button" className="link" disabled={busy} onClick={onRemake}>Make it again without the AI</button>}
          </>}
        </div>
      )}
    </>
  );
}

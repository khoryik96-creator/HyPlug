// In the import box: a LinkedIn profile's link becomes LinkedIn's own PDF of
// it (More › Save to PDF), saved by the LinkedIn companion in this browser
// with the recruiter's LinkedIn sign-in, and added to the files to import as
// a LinkedIn PDF. HyPlug's server never reads LinkedIn. A candidate already
// in HyPlug with that profile is shown instead (a LinkedIn PDF rarely has an
// email to join them by). The link goes with the file (1.150.0): the new
// candidate keeps it, and the server skips a profile already in HyPlug,
// whoever may see them; Import anyway sends the file without it. When LinkedIn
// cannot give the PDF, takes long, or there is no companion, the way on is
// adding them by hand, their link kept (LinkedinByHand, byhand/).
import { useRef, useState } from "react";

import { api, type Candidate, unwrap } from "../api/client";
import { companionAtLeast, useCompanion } from "../companion";
import { CandidateByHandDialog } from "./byhand/CandidateByHand";
import { profilePage } from "./contactLinkedin";
import { companionLacks, type LinkedinWhy } from "./linkedin/byHandWords";
import { GIVE_UP_MS, useLinkedinAsk } from "./linkedin/linkedinAsk";
import { LinkedinByHand } from "./linkedin/LinkedinByHand";
import { errorText, notAllowed } from "./refused";
import { useCan } from "./useCan";
import "./linkedinLinkRow.css";

/** The companion that saves a profile's PDF. */
export const PDF_COMPANION = "1.8.0";
/** The companion whose side panel adds the LinkedIn profile in front with one click. */
export const PANEL_IMPORT_COMPANION = "1.15.0";

interface ProfilePdf { url: string; name: string; file_name: string; pdf: string }

/** The PDF the companion sent (base64) as a file to import. */
export function pdfFile(r: ProfilePdf): File {
  const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
  return new File([bytes], r.file_name, { type: "application/pdf" });
}

/**
 * onFile: the PDF, and the profile it was saved from (none after Import anyway: not checked again).
 * stay: files wait in the import box, so someone added by hand does not take the page away from them.
 */
export function LinkedInImport({ disabled, onFile, stay = false }: { disabled: boolean; onFile: (file: File, linkedinUrl?: string) => void; stay?: boolean }) {
  const companion = useCompanion();
  const canAdd = useCan("candidates:create");
  const [link, setLink] = useState("");
  const asked = useLinkedinAsk(GIVE_UP_MS.pdf);
  const [running, setRunning] = useState(false); // the companion saves the PDF
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState(""); // of the link, or of HyPlug's own check
  const [failed, setFailed] = useState<Error | null>(null); // LinkedIn could not give the PDF
  const [already, setAlready] = useState<{ id: string; name: string } | null>(null);
  const [added, setAdded] = useState("");
  const [adding, setAdding] = useState(false); // the by-hand form is open
  const [person, setPerson] = useState<Candidate | null>(null); // added by hand, their page not opened
  const anywayNow = useRef(false); // what Try again repeats
  const page = profilePage(link);
  const lacks = companionLacks(companion, PDF_COMPANION);
  const ready = companion.ready === true && !lacks;
  const busy = checking || running;
  const clear = () => { setError(""); setFailed(null); setAlready(null); setAdded(""); setPerson(null); };

  const get = async (anyway = false) => {
    if (!page) { setError("Paste a LinkedIn profile link (linkedin.com/in/…)."); return; }
    clear();
    anywayNow.current = anyway;
    if (!anyway) {
      setChecking(true);
      try {
        const found = unwrap(await api.GET("/v1/candidates", { params: { query: { linkedin: page, limit: 1 } } })).items[0];
        if (found) { setAlready({ id: found.id, name: found.fullName }); return; }
      } catch (e) {
        setError(errorText(e));
        return;
      } finally {
        setChecking(false);
      }
    }
    setRunning(true);
    try {
      const r = await asked.ask<ProfilePdf>("profilePdf", { url: page });
      if (!r) return; // stopped
      const file = pdfFile(r);
      onFile(file, anyway ? undefined : page);
      setAdded(file.name);
      setLink("");
    } catch (e) {
      setFailed(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setRunning(false);
    }
  };
  // The field is free at once; whatever the companion sends later is left unused.
  const stop = () => { asked.stop(); setRunning(false); };
  // Nothing to say before there is a profile's link: a box with none keeps its one quiet line below.
  const why: LinkedinWhy | null = !page || already || adding ? null : lacks ?? (asked.slow ? "slow" : failed ? "failed" : null);
  // A role with Import CVs and not Add candidates imports the PDF all the same: only typing someone in is closed to it.
  const way = why === "slow" ? `You can wait, or ${canAdd ? "add them by hand: their link is kept" : "stop it"}.`
    : canAdd ? "You can add them by hand: their link is kept." : notAllowed("candidates:create", "add candidates by hand");
  const saved = (candidate: Candidate) => {
    setAdding(false);
    clear();
    setLink("");
    if (stay || disabled) setPerson(candidate); else window.location.hash = `#/candidates/${candidate.id}`;
  };

  return (
    <div className="linkedin-import" aria-label="Import from a LinkedIn link">
      <form className="linkedin-import-row" onSubmit={(e) => { e.preventDefault(); if (ready && !busy && !disabled) void get(); }}>
        <span className="linkedin-import-logo" aria-hidden="true">in</span>
        {/* Text, not type="url": the browser would refuse a link pasted without https://. */}
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} value={link} disabled={busy || disabled} aria-label="LinkedIn profile link"
          placeholder="Paste a LinkedIn profile link"
          onChange={(e) => { setLink(e.target.value); clear(); }} />
        <button type="submit" className="pill-btn" disabled={!ready || !page || busy || disabled}
          title={ready ? "Your browser saves their profile as LinkedIn's PDF" : "Needs the LinkedIn companion"}>
          <span aria-hidden="true">{busy ? "⏳" : "⤓"}</span> {running ? "Saving PDF…" : "Get PDF"}
        </button>
      </form>
      <div className="linkedin-import-status" role="status">
        {running && !why && <span className="muted small">LinkedIn is saving their profile as a PDF in a background tab… <button type="button" className="link small" onClick={stop}>Stop</button></span>}
        {added && <span className="small ok">✓ {added} is ready to import below.</span>}
        {person && <span className="small ok">✓ {person.fullName} is added. <a href={`#/candidates/${person.id}`}>Open their page</a></span>}
        {already && (
          <span className="small linkedin-import-already">
            Already in HyPlug: <a href={`#/candidates/${already.id}`}>{already.name}</a>{" "}
            <button type="button" className="pill-btn small" disabled={!ready || busy} onClick={() => { void get(true); }}>Import anyway</button>
          </span>
        )}
        {error && <span className="warning small" role="alert">{error}</span>}
        {companion.ready === false && !why && (
          <span className="muted small">Needs the LinkedIn companion in this browser: <a href="#/companion">set it up</a>.</span>
        )}
        {ready && !busy && !error && !failed && !already && !added && !person && (
          <span className="muted small">
            {companionAtLeast(companion.version, PANEL_IMPORT_COMPANION)
              ? "Or, on a LinkedIn profile, click Add to HyPlug in the companion's side panel."
              : <>To add a profile from LinkedIn itself with one click, update the companion (<a href="#/companion">LinkedIn companion</a>).</>}
          </span>
        )}
        {companion.ready === true && !ready && !why && (
          <span className="muted small">
            Load the LinkedIn companion {PDF_COMPANION} (<a href="#/companion">download it again</a>: it now saves LinkedIn&apos;s PDF, which needs your browser&apos;s OK once).
          </span>
        )}
      </div>
      <LinkedinByHand what="candidate" why={why} error={failed} button="Add them by hand" canHand={canAdd} way={way}
        onHand={() => { stop(); setAdding(true); }} onStop={stop} onRetry={() => { void get(anywayNow.current); }} />
      {adding && <CandidateByHandDialog linkedin={page} onClose={() => { setAdding(false); }} onAdded={saved} />}
    </div>
  );
}

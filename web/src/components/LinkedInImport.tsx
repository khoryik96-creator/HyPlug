// In the import box: a LinkedIn profile's link becomes LinkedIn's own PDF of
// it (More › Save to PDF), saved by the LinkedIn companion in this browser
// with the recruiter's LinkedIn sign-in, and added to the files to import as
// a LinkedIn PDF. HyPlug's server never reads LinkedIn. A candidate already
// in HyPlug with that profile is shown instead (a LinkedIn PDF rarely has an
// email to join them by). The link goes with the file (1.150.0): the new
// candidate keeps it, and the server skips a profile already in HyPlug,
// whoever may see them; Import anyway sends the file without it.
import { useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { companionAtLeast, companionCall, operationId, useCompanion } from "../companion";
import { profilePage } from "./contactLinkedin";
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

/** onFile: the PDF, and the profile it was saved from (none after Import anyway: not checked again). */
export function LinkedInImport({ disabled, onFile }: { disabled: boolean; onFile: (file: File, linkedinUrl?: string) => void }) {
  const companion = useCompanion();
  const [link, setLink] = useState("");
  const [running, setRunning] = useState<string | null>(null); // the companion's operation, while it saves the PDF
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [already, setAlready] = useState<{ id: string; name: string } | null>(null);
  const [added, setAdded] = useState("");
  // The companion's operation this field waits for: Stop (or a newer Get PDF)
  // replaces it, and a late answer to an older one is left unused.
  const current = useRef<string | null>(null);
  const isCurrent = (op: string) => current.current === op;
  const page = profilePage(link);
  const ready = companion.ready === true && companionAtLeast(companion.version, PDF_COMPANION);
  const busy = checking || running !== null;

  const get = async (anyway = false) => {
    if (!page) { setError("Paste a LinkedIn profile link (linkedin.com/in/…)."); return; }
    setError(""); setAdded(""); setAlready(null);
    const op = operationId();
    current.current = op;
    try {
      if (!anyway) {
        setChecking(true);
        const found = unwrap(await api.GET("/v1/candidates", { params: { query: { linkedin: page, limit: 1 } } })).items[0];
        setChecking(false);
        if (found) { setAlready({ id: found.id, name: found.fullName }); return; }
      }
      setRunning(op);
      const r = await companionCall<ProfilePdf>("profilePdf", { operation_id: op, url: page }, 180_000);
      if (!isCurrent(op)) return; // stopped meanwhile
      const file = pdfFile(r);
      onFile(file, anyway ? undefined : page);
      setAdded(file.name);
      setLink("");
    } catch (e) {
      if (isCurrent(op)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (isCurrent(op)) {
        current.current = null;
        setChecking(false);
        setRunning(null);
      }
    }
  };
  // Stop frees the field at once: the companion is told to stop, and whatever it sends later is left unused.
  const stop = () => {
    if (!running) return;
    current.current = null;
    setRunning(null);
    void companionCall("cancel", { operation_id: running }, 10_000).catch(() => undefined);
  };

  return (
    <div className="linkedin-import" aria-label="Import from a LinkedIn link">
      <form className="linkedin-import-row" onSubmit={(e) => { e.preventDefault(); if (ready && !busy && !disabled) void get(); }}>
        <span className="linkedin-import-logo" aria-hidden="true">in</span>
        {/* Text, not type="url": the browser would refuse a link pasted without https://. */}
        <input type="text" inputMode="url" autoComplete="off" spellCheck={false} value={link} disabled={busy || disabled} aria-label="LinkedIn profile link"
          placeholder="Paste a LinkedIn profile link"
          onChange={(e) => { setLink(e.target.value); setError(""); setAlready(null); setAdded(""); }} />
        <button type="submit" className="pill-btn" disabled={!ready || !page || busy || disabled}
          title={ready ? "Your browser saves their profile as LinkedIn's PDF" : "Needs the LinkedIn companion"}>
          <span aria-hidden="true">{busy ? "⏳" : "⤓"}</span> {running ? "Saving PDF…" : "Get PDF"}
        </button>
      </form>
      <div className="linkedin-import-status" role="status">
        {running && <span className="muted small">LinkedIn is saving their profile as a PDF in a background tab… <button type="button" className="link small" onClick={stop}>Stop</button></span>}
        {added && <span className="small ok">✓ {added} is ready to import below.</span>}
        {already && (
          <span className="small linkedin-import-already">
            Already in HyPlug: <a href={`#/candidates/${already.id}`}>{already.name}</a>{" "}
            <button type="button" className="pill-btn small" disabled={!ready || busy} onClick={() => { void get(true); }}>Import anyway</button>
          </span>
        )}
        {error && <span className="warning small" role="alert">{error}</span>}
        {companion.ready === false && (
          <span className="muted small">Needs the LinkedIn companion in this browser: <a href="#/companion">set it up</a>.</span>
        )}
        {ready && !busy && !error && !already && !added && (
          <span className="muted small">
            {companionAtLeast(companion.version, PANEL_IMPORT_COMPANION)
              ? "Or, on a LinkedIn profile, click Add to HyPlug in the companion's side panel."
              : <>To add a profile from LinkedIn itself with one click, update the companion (<a href="#/companion">LinkedIn companion</a>).</>}
          </span>
        )}
        {companion.ready === true && !ready && (
          <span className="muted small">
            Load the LinkedIn companion {PDF_COMPANION} (<a href="#/companion">download it again</a>: it now saves LinkedIn&apos;s PDF, which needs your browser&apos;s OK once).
          </span>
        )}
      </div>
    </div>
  );
}

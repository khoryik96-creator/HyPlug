// Which of a candidate's CVs the client gets, on a new client link: any of
// theirs, with what it shows said at once beside it, a look at it first, and
// whether their name goes with it.
import { useState } from "react";

import { downloadDocument, previewOf } from "../../api/files";
import { notShown } from "../../fileShown";
import { ErrorMessage } from "../ErrorMessage";
import { FileViewer } from "../FileViewer";
import { type ClientCv, cvGroups, cvOption, cvWarnings } from "./clientCvs";

export function ClientCvChoice({ name, reference, cvs, cv, hidden, onChoose, onHide }: {
  name: string; reference: string; cvs: ClientCv[]; cv: ClientCv; hidden: boolean;
  onChoose: (documentId: string) => void; onHide: (hide: boolean) => void;
}) {
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const shown = previewOf(cv.documentId, cv.contentType, cv.pdfStatus);
  const save = () => { setError(null); downloadDocument({ id: cv.documentId, contentType: cv.contentType, fileName: cv.fileName }).catch(setError); };
  const warnings = cvWarnings(cv, hidden);
  return (
    <div className="client-cv">
      <div className="client-cv-pick">
        <select aria-label={`CV for ${name}`} title={cv.fileName} value={cv.documentId} onChange={(e) => { setError(null); onChoose(e.target.value); }}>
          {cvGroups(cvs).map((g) => (
            <optgroup key={g.label} label={g.label}>{g.cvs.map((c) => <option key={c.documentId} value={c.documentId}>{cvOption(c, cvs)}</option>)}</optgroup>
          ))}
        </select>
        <button type="button" className="link" aria-label={`Look at the CV for ${name}`} title={shown ? "Open it as the client will see it" : cv.contentType.startsWith("image/") ? notShown(cv.contentType) : "Download it to look at it"}
          onClick={() => { if (shown) setLooking(true); else save(); }}>{shown ? "Look at it" : "Download"}</button>
      </div>
      {warnings.length > 0 && <ul className="client-cv-warnings">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      {cv.kind === "blind" ? <span className="muted small">The client sees {reference}, not their name.</span> : (
        <label className="client-cv-hide small">
          <input type="checkbox" checked={hidden} onChange={(e) => { onHide(e.target.checked); }} />
          <span>Hide their name{hidden && <span className="muted"> (the client sees {reference})</span>}</span>
        </label>
      )}
      <ErrorMessage error={error} />
      {looking && shown && (
        <FileViewer title={cv.fileName} path={shown.path} type={shown.type} onClose={() => { setLooking(false); }}
          actions={<button type="button" onClick={save}>Download</button>} />
      )}
    </div>
  );
}

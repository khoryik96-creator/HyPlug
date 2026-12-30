// Editing a CV Studio formatted CV on its page (1.76.0, option B): type
// straight onto it; Save sends what it says, in CV Studio's structure, to be
// laid out again by CV Studio's renderer (the Hyppies layout stays exact) and
// saved in place of this CV, the old one to the Bin. A blind CV is checked for
// the candidate first; a refusal keeps what was typed, with why.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ClipboardEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { CheckIcon, CloseIcon, IconButton, IndentIcon, OutdentIcon, UndoIcon } from "../ActionIcons";
import { exec } from "../clientEmail/richText";
import { ErrorMessage } from "../ErrorMessage";
import { CvName } from "./CvName";
import { CvPage } from "./CvPage";
import { type Cv, flatGroups, type Level, levelsByKey, readPage } from "./pageText";
import { uprightLevels } from "./upright";
import "./editor.css";
import { CallNotesAside, CallNotesToggle, useCallNotesShown } from "./CallNotesAside";

type Content = Schemas["StudioCvContent"];
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]) : []);
export const studioContentKey = (id: string) => ["studio-cv-content", id] as const;

/** The line (bullet) the caret is in, if it is on this page. */
function lineAtCaret(root: HTMLElement | null): HTMLElement | null {
  const node = window.getSelection()?.anchorNode ?? null;
  const el = node instanceof HTMLElement ? node : node?.parentElement ?? null;
  const li = el?.closest("li") ?? null;
  return li && root?.contains(li) ? li : null;
}

function indent(root: HTMLElement | null, by: number) {
  const li = lineAtCaret(root);
  if (!li) return;
  const level = Math.max(0, Math.min(8, Number(li.dataset.level ?? 0) + by));
  li.dataset.level = String(level);
  li.className = `lvl-${String(level)}`;
}

/**
 * A toolbar button that acts on the page without taking the caret from it
 * (on mouse down), and from the keyboard as usual.
 */
function Tool({ label, disabled, onUse, children }: { label: string; disabled: boolean; onUse: () => void; children: ReactNode }) {
  return <button type="button" className="cv-tool" aria-label={label} data-tip={label} disabled={disabled}
    onMouseDown={(e) => { e.preventDefault(); onUse(); }} onClick={(e) => { if (e.detail === 0) onUse(); }}>{children}</button>;
}

export function CvEditor({ studioCvId, onClose, onSaved }: { studioCvId: string; onClose: () => void; onSaved: (documentId: string) => void }) {
  const [notesShown, setNotesShown, canReadNotes] = useCallNotesShown();
  const queryClient = useQueryClient();
  const page = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => { dialog.current?.focus(); }, []);
  const [base, setBase] = useState<{ cv: Cv; levels: Level[]; version: number } | null>(null);
  const [rev, setRev] = useState(0); // redraws the page (after adding or removing a whole part)
  const [sent, setSent] = useState<number | null>(null); // the version a save was made from, while it is laid out
  const [dirty, setDirty] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const content = useQuery({
    queryKey: studioContentKey(studioCvId),
    queryFn: async () => unwrap(await api.GET("/v1/studio-cvs/{studioCvId}/content", { params: { path: { studioCvId } } })),
    refetchOnMount: "always",
    refetchInterval: (q) => (q.state.data?.saving ? 1500 : false),
  });
  const data: Content | undefined = content.data;
  // Typed on only once read afresh (never what was kept from an earlier visit).
  if (data && !base && content.isFetchedAfterMount) {
    const cv = flatGroups(data.cv); // projects under a label shown, and kept
    setBase({ cv, levels: uprightLevels(cv, data.bulletLevels), version: data.version });
    if (data.saving) setSent(data.version); // a save made earlier is being laid out: wait for it here too
  }

  // A save laid out: the new CV is saved in this one's place. One refused
  // (data.error) leaves the page as typed, to fix and save again.
  useEffect(() => {
    if (sent !== null && data && !data.saving && data.version > sent) onSaved(data.documentId);
  }, [data, sent, onSaved]);

  const read = () => (page.current && base ? readPage(page.current, base.cv) : null);
  const redraw = (change: (cv: Cv) => void) => {
    const now = read();
    if (!now || !base) return;
    change(now.cv);
    setBase({ ...base, cv: now.cv, levels: now.levels });
    setRev((r) => r + 1);
    setDirty(true);
  };
  const save = async () => {
    const now = read();
    if (!now || !base) return;
    setProblem(null);
    try {
      const saved = unwrap(await api.PUT("/v1/studio-cvs/{studioCvId}/content", {
        params: { path: { studioCvId } }, body: { version: base.version, cv: now.cv, bulletLevels: now.levels },
      }));
      setBase({ ...base, cv: now.cv, levels: now.levels });
      setSent(base.version);
      queryClient.setQueryData(studioContentKey(studioCvId), saved);
    } catch (e) { setProblem(e); }
  };
  const close = () => {
    if (dirty && !window.confirm("Leave without saving your changes?")) return;
    onClose();
  };
  const plainPaste = (e: ClipboardEvent) => {
    e.preventDefault();
    exec("insertText", e.clipboardData.getData("text/plain").replace(/\s*\n\s*/g, " "));
  };
  const saving = sent !== null && data?.saving === true;
  const refused = !saving && data?.error ? data.error : null;

  return (
    <div className="dialog-backdrop cv-editor-backdrop" role="presentation">
      <section ref={dialog} tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") { if (saving) onClose(); else close(); } }} className={`cv-editor${notesShown ? " with-calls" : ""}`} role="dialog" aria-modal="true" aria-label={`Edit ${data?.fileName ?? "the formatted CV"}`}>
        <header className="cv-editor-bar">
          <div className="cv-editor-tools" role="toolbar" aria-label="Formatting">
            <Tool label="Bold" disabled={saving} onUse={() => { exec("bold"); setDirty(true); }}><b>B</b></Tool>
            <Tool label="Indent the bullet" disabled={saving} onUse={() => { indent(page.current, 1); setDirty(true); }}><IndentIcon /></Tool>
            <Tool label="Outdent the bullet" disabled={saving} onUse={() => { indent(page.current, -1); setDirty(true); }}><OutdentIcon /></Tool>
            <Tool label="Undo" disabled={saving} onUse={() => { exec("undo"); }}><UndoIcon /></Tool>
          </div>
          {data && <CvName documentId={data.documentId} candidateId={data.candidateId} name={data.fileName} blind={data.blind}
            onRenamed={(fileName) => { queryClient.setQueryData<typeof data>(studioContentKey(studioCvId), (c) => (c ? { ...c, fileName } : c)); }} />}
          <div className="cv-editor-actions">
            {saving && <span className="cv-editor-status" role="status"><span className="spinner" aria-hidden="true" /> Laying it out…</span>}
            {canReadNotes && <CallNotesToggle shown={notesShown} onToggle={setNotesShown} />}
            <IconButton label={saving ? "Close (it goes on being saved)" : "Cancel"} icon={<CloseIcon />} onClick={saving ? onClose : close} />
            <button type="button" className="doc-btn primary" disabled={saving || !base} onClick={() => { void save(); }}><CheckIcon /> Save</button>
          </div>
        </header>
        <ErrorMessage error={content.error ?? problem} />
        {refused && <p className="warning cv-editor-refused" role="alert">Not saved: {refused}</p>}
        {data?.blind && <p className="muted small cv-editor-note">A blind CV: it is checked for the candidate's name, email and phone before it is saved.</p>}
        <div className="cv-editor-body">
        {base && (
          <div ref={page} key={rev} className="cv-editor-page" onInput={() => { setDirty(true); }} onPaste={plainPaste} aria-busy={saving} inert={saving}>
            <CvPage cv={base.cv} levels={levelsByKey(base.levels)} actions={{
              addJob: () => { redraw((cv) => { cv.work_experiences = [...listOf(cv.work_experiences), { date_range: "", company: "", roles: [{ title: "", bullets: [] }] }]; }); },
              removeJob: (i) => { redraw((cv) => { cv.work_experiences = listOf(cv.work_experiences).filter((_, at) => at !== i); }); },
              addSchool: () => { redraw((cv) => { cv.education = [...listOf(cv.education), { date_range: "", institution: "", degree: "" }]; }); },
              removeSchool: (i) => { redraw((cv) => { cv.education = listOf(cv.education).filter((_, at) => at !== i); }); },
            }} />
          </div>
        )}
        {data && notesShown && <CallNotesAside candidateId={data.candidateId} cvId={data.documentId} />}
        </div>
      </section>
    </div>
  );
}

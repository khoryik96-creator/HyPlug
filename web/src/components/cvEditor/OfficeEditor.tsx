// Editing a formatted CV in the Word-like editor (ONLYOFFICE Docs, 1.78.0; on
// when the server has it): the real Word file, opened in the editor on this
// site's own address. Closing it sends it back: the server saves it in this
// one's place (a blind CV only when it does not show the candidate) and says
// how it went; this shows that, and offers to open it again when it was not
// saved (HyPlug keeps that edit, and it is what opens next). A formatted CV
// the agency uploaded opens too (1.238.0): it stays as it was, and the edit
// is saved beside it as a new formatted CV, as the editor says. Changes kept
// from an earlier edit (not saved) open in its place: the editor says so, and
// whose they are (1.240.1).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Document, type Schemas, unwrap } from "../../api/client";
import { CloseIcon, IconButton } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import { stillWorking } from "../SessionKeeper";
import { CvName } from "./CvName";
import "./editor.css";
import { CallNotesAside, CallNotesToggle, useCallNotesShown } from "./CallNotesAside";

type OfficeEditor = Schemas["OfficeEditor"];
interface DocEditor { destroyEditor: () => void }
interface DocsAPI { DocEditor: new (id: string, config: Record<string, unknown>) => DocEditor }
declare global { interface Window { DocsAPI?: DocsAPI } }

export const officeEditingKey = ["office-editing"] as const;
/** How one edit of a CV went (its key: the CV can be opened again before this one learns its outcome). */
export const officeEditKey = (documentId: string, key: string) => ["office-edit", documentId, key] as const;

/** Whether formatted CVs open in the Word-like editor on this server. */
export function useOfficeEditing(enabled: boolean) {
  return useQuery({
    queryKey: officeEditingKey, enabled, staleTime: Infinity,
    queryFn: async () => unwrap(await api.GET("/v1/formatted-cvs/office-editing")).enabled,
  });
}

let loading: Promise<DocsAPI> | null = null;
const LOAD_MS = 60_000;
/** The editor's script, from the server (loaded once; tried again after a failure). */
export function loadOffice(scriptUrl: string, waitMs = LOAD_MS): Promise<DocsAPI> {
  if (window.DocsAPI) return Promise.resolve(window.DocsAPI);
  loading ??= new Promise<DocsAPI>((resolve, reject) => {
    const script = document.createElement("script");
    const failed = (message: string) => {
      window.clearTimeout(timer);
      loading = null;
      script.remove();
      reject(new Error(message));
    };
    const timer = window.setTimeout(() => { failed("The Word editor did not answer: is it running on the server?"); }, waitMs);
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.DocsAPI) resolve(window.DocsAPI);
      else failed("The Word editor did not load.");
    };
    script.onerror = () => { failed("The Word editor could not be reached: is it running on the server?"); };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * The editor, over the page; ✕ (or Escape) closes it, and the server then
 * saves it. onClose says whether the editor had opened the file (only then is
 * there anything to save).
 */
export function OfficeEditor({ doc, onClose }: { doc: Document; onClose: (opened: boolean, doc: Document, key: string) => void }) {
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const editor = useRef<DocEditor | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [blind, setBlind] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [kept, setKept] = useState<Pick<Schemas["OfficeEdit"], "kept" | "keptBy" | "keptByYou"> | null>(null);
  const [editKey, setEditKey] = useState(""); // which edit this is: its outcome is asked by it
  const [name, setName] = useState(doc.fileName); // renamed here: what it is saved and downloaded as
  const id = `office-${doc.id}`;

  useEffect(() => {
    const life = { gone: false };
    void (async () => {
      try {
        const opened = unwrap(await api.POST("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId: doc.id } } }));
        const given: OfficeEditor | null = opened.editor;
        if (!given) throw new Error("The editor was not given.");
        // This edit, from now: never how an earlier one went.
        queryClient.setQueryData(officeEditKey(doc.id, opened.key), { ...opened, editor: null });
        if (!life.gone) { setBlind(opened.blind); setUploaded(opened.uploaded); setEditKey(opened.key); setKept(opened.kept ? opened : null); }
        const docs = await loadOffice(given.scriptUrl);
        if (life.gone || !frame.current) return;
        editor.current = new docs.DocEditor(id, {
          ...given.config, type: "desktop", width: "100%", height: "100%",
          events: {
            onAppReady: () => { setReady(true); },
            // Typing in the editor's frame is not seen by this window: it is still work.
            onDocumentStateChange: () => { stillWorking(); },
            onError: (e: { data?: { errorDescription?: string } }) => { setProblem(new Error(e.data?.errorDescription ?? "The editor stopped.")); },
          },
        });
      } catch (e) { if (!life.gone) setProblem(e); }
    })();
    return () => {
      life.gone = true;
      editor.current?.destroyEditor();
      editor.current = null;
    };
  }, [doc.id, id, queryClient]);

  const [notesShown, setNotesShown, canReadNotes] = useCallNotesShown();
  useEffect(() => { dialog.current?.focus(); }, []);
  const close = () => { onClose(ready && editKey !== "", { ...doc, fileName: name }, editKey); }; // under the name it has now

  return (
    <div className="dialog-backdrop cv-editor-backdrop" role="presentation">
      <section ref={dialog} tabIndex={-1} className={`cv-editor office-editor${notesShown ? " with-calls" : ""}`} role="dialog" aria-modal="true" aria-label={`Edit ${name}`}
        onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
        <header className="cv-editor-bar">
          <CvName documentId={doc.id} candidateId={doc.candidateId} name={name} blind={blind} onRenamed={setName} />
          <div className="cv-editor-actions">
            {!ready && !problem && <span className="cv-editor-status" role="status"><span className="spinner" aria-hidden="true" /> Opening…</span>}
            {canReadNotes && <CallNotesToggle shown={notesShown} onToggle={setNotesShown} />}
            <IconButton label={ready ? "Close and save" : "Close"} icon={<CloseIcon />} onClick={close} />
          </div>
        </header>
        <ErrorMessage error={problem} />
        {blind && <p className="muted small cv-editor-note">A blind CV: it is checked for the candidate's name, email and phone before it is saved.</p>}
        {kept && <p className="small cv-editor-note office-kept-note" role="note">{keptNote(kept)}</p>}
        {uploaded && <p className="muted small cv-editor-note">An uploaded CV: it stays as it was, and your changes are saved beside it as a new formatted CV, named as it is with “(edited)”.</p>}
        <div className="cv-editor-body">
          <div className="office-frame"><div id={id} ref={frame} /></div>
          {notesShown && <CallNotesAside candidateId={doc.candidateId} />}
        </div>
      </section>
    </div>
  );
}

/** What the person opening a CV is told of changes kept from an earlier edit (not saved), opened in its place. */
export function keptNote({ keptBy, keptByYou }: { keptBy: string | null; keptByYou: boolean }): string {
  if (keptByYou) return "This file holds your changes from an earlier edit, which were not saved: check them and close it to save them.";
  const who = keptBy ? `${keptBy}’s changes` : "changes";
  return `This file holds ${who} from an earlier edit, which were not saved yet. Closing it without a change leaves them unsaved; ` +
    "if you change anything, they are saved with your changes.";
}

const SLOW_MS = 3 * 60_000;
const GIVE_UP_MS = 15 * 60_000;

/**
 * How an edit went, after the editor is closed: saving, then gone when it
 * is saved (onSaved) or closed unchanged; why, when it was not saved.
 */
export function OfficeSaving({ documentId, editKey, candidateId, onSaved, onOpenAgain, onDone }: {
  documentId: string; editKey: string; candidateId: string; onSaved: (documentId: string) => void; onOpenAgain: () => void; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  // The editor still has it after a few minutes (others editing it too), or
  // long after: then it is no longer asked (it shows in the list once saved).
  const [slow, setSlow] = useState(false);
  const [givenUp, setGivenUp] = useState(false);
  useEffect(() => {
    const timers = [window.setTimeout(() => { setSlow(true); }, SLOW_MS), window.setTimeout(() => { setGivenUp(true); }, GIVE_UP_MS)];
    return () => { timers.forEach((t) => { window.clearTimeout(t); }); };
  }, []);
  // This edit's own outcome, asked by its key: someone may open the CV again
  // (an uploaded one stays in place) before this one learns how it went.
  const edit = useQuery({
    queryKey: officeEditKey(documentId, editKey),
    queryFn: async () => unwrap(await api.GET("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId }, query: { key: editKey } } })),
    refetchOnMount: "always",
    refetchInterval: (q) => (givenUp || (q.state.data && q.state.data.key !== editKey) ? false
      : q.state.data?.state === "open" || !q.state.data ? (slow ? 10_000 : 1500) : false),
  });
  const other = edit.data !== undefined && edit.data.key !== editKey; // an answer about another edit: this one ended, how is not known
  const state = other ? undefined : edit.data?.state;
  const saved = other ? null : edit.data?.savedDocumentId ?? null;
  useEffect(() => {
    if (other) void queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
  }, [other, candidateId, queryClient]);
  useEffect(() => {
    if (state === "saved" && saved) {
      void queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      onSaved(saved);
      onDone();
    }
    if (state === "unchanged") onDone();
  }, [state, saved, candidateId, queryClient, onSaved, onDone]);

  if (edit.error) return <div className="edit-hint" role="alert"><ErrorMessage error={edit.error} /><IconButton label="Close" icon={<CloseIcon />} onClick={onDone} /></div>;
  if (other) {
    return <div className="edit-hint" role="status">
      <span>Your edit has ended and the CV was opened again since: if your changes were saved, they show in the list.</span>
      <IconButton label="Close" icon={<CloseIcon />} onClick={onDone} />
    </div>;
  }
  if (state === "refused" || state === "failed") {
    return <div className="edit-hint office-not-saved" role="alert">
      <span>Not saved: {edit.data?.message}</span>
      <button type="button" className="doc-btn" onClick={onOpenAgain}>Open again</button>
      <IconButton label="Close" icon={<CloseIcon />} onClick={onDone} />
    </div>;
  }
  if (state === "saved" || state === "unchanged") return null;
  return <div className="edit-hint" role="status">
    <span className="cv-editor-status">{!givenUp && <span className="spinner" aria-hidden="true" />} {givenUp
      ? "The editor has not saved it yet (someone may still be editing it): it shows in the list once it does."
      : slow ? "Still being saved by the editor: it shows here once it is." : "Saving your changes…"}</span>
    <IconButton label="Close" icon={<CloseIcon />} onClick={onDone} />
  </div>;
}

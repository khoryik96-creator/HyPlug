// Editing a formatted CV in the Word-like editor (ONLYOFFICE Docs, 1.78.0; on
// when the server has it): the real Word file, opened in the editor on this
// site's own address. Closing it sends it back: the server saves it in this
// one's place (a blind CV only when it does not show the candidate) and says
// how it went; this shows that, and offers to open it again when it was not
// saved (the edit is kept in the editor).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, type Document, type Schemas, unwrap } from "../../api/client";
import { CloseIcon, IconButton } from "../ActionIcons";
import { ErrorMessage } from "../ErrorMessage";
import "./editor.css";

type OfficeEditor = Schemas["OfficeEditor"];
interface DocEditor { destroyEditor: () => void }
interface DocsAPI { DocEditor: new (id: string, config: Record<string, unknown>) => DocEditor }
declare global { interface Window { DocsAPI?: DocsAPI } }

export const officeEditingKey = ["office-editing"] as const;
export const officeEditKey = (documentId: string) => ["office-edit", documentId] as const;

/** Whether formatted CVs open in the Word-like editor on this server. */
export function useOfficeEditing(enabled: boolean) {
  return useQuery({
    queryKey: officeEditingKey, enabled, staleTime: Infinity,
    queryFn: async () => unwrap(await api.GET("/v1/formatted-cvs/office-editing")).enabled,
  });
}

let loading: Promise<DocsAPI> | null = null;
/** The editor's script, from the server (loaded once). */
export function loadOffice(scriptUrl: string): Promise<DocsAPI> {
  if (window.DocsAPI) return Promise.resolve(window.DocsAPI);
  loading ??= new Promise<DocsAPI>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => { if (window.DocsAPI) resolve(window.DocsAPI); else reject(new Error("The editor did not load.")); };
    script.onerror = () => { loading = null; script.remove(); reject(new Error("The Word editor could not be reached: is it running on the server?")); };
    document.head.appendChild(script);
  });
  return loading;
}

/** The editor, over the page; ✕ closes it (the server then saves it). */
export function OfficeEditor({ doc, onClose }: { doc: Document; onClose: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const editor = useRef<DocEditor | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [blind, setBlind] = useState(false);
  const id = `office-${doc.id}`;

  useEffect(() => {
    const life = { gone: false };
    void (async () => {
      try {
        const opened = unwrap(await api.POST("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId: doc.id } } }));
        const given: OfficeEditor | null = opened.editor;
        if (!given) throw new Error("The editor was not given.");
        if (!life.gone) setBlind(opened.blind);
        const docs = await loadOffice(given.scriptUrl);
        if (life.gone || !frame.current) return;
        editor.current = new docs.DocEditor(id, {
          ...given.config, type: "desktop", width: "100%", height: "100%",
          events: {
            onAppReady: () => { setReady(true); },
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
  }, [doc.id, id]);

  return (
    <div className="dialog-backdrop cv-editor-backdrop" role="presentation">
      <section className="cv-editor office-editor" role="dialog" aria-modal="true" aria-label={`Edit ${doc.fileName}`}>
        <header className="cv-editor-bar">
          <div className="cv-editor-name"><strong>{doc.fileName}</strong>{blind && <span className="chip cv-blind">Blind</span>}</div>
          <div className="cv-editor-actions">
            {!ready && !problem && <span className="cv-editor-status" role="status"><span className="spinner" aria-hidden="true" /> Opening…</span>}
            <IconButton label="Close and save" icon={<CloseIcon />} onClick={onClose} />
          </div>
        </header>
        <ErrorMessage error={problem} />
        {blind && <p className="muted small cv-editor-note">A blind CV: it is checked for the candidate's name, email and phone before it is saved.</p>}
        <div className="office-frame"><div id={id} ref={frame} /></div>
      </section>
    </div>
  );
}

const SLOW_MS = 3 * 60_000;

/**
 * How an edit went, after the editor is closed: saving, then gone when it
 * is saved (onSaved) or closed unchanged; why, when it was not saved.
 */
export function OfficeSaving({ documentId, candidateId, onSaved, onOpenAgain, onDone }: {
  documentId: string; candidateId: string; onSaved: (documentId: string) => void; onOpenAgain: () => void; onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [slow, setSlow] = useState(false); // the editor still has it after a few minutes (others editing it too)
  useEffect(() => {
    const timer = window.setTimeout(() => { setSlow(true); }, SLOW_MS);
    return () => { window.clearTimeout(timer); };
  }, []);
  const edit = useQuery({
    queryKey: officeEditKey(documentId),
    queryFn: async () => unwrap(await api.GET("/v1/formatted-cvs/{documentId}/office-edit", { params: { path: { documentId } } })),
    refetchInterval: (q) => (q.state.data?.state === "open" || !q.state.data ? (slow ? 10_000 : 1500) : false),
  });
  const state = edit.data?.state;
  const saved = edit.data?.savedDocumentId ?? null;
  useEffect(() => {
    if (state === "saved" && saved) {
      void queryClient.invalidateQueries({ queryKey: ["documents", candidateId] });
      onSaved(saved);
      onDone();
    }
    if (state === "unchanged") onDone();
  }, [state, saved, candidateId, queryClient, onSaved, onDone]);

  if (edit.error) return <div className="edit-hint" role="alert"><ErrorMessage error={edit.error} /><IconButton label="Close" icon={<CloseIcon />} onClick={onDone} /></div>;
  if (state === "refused" || state === "failed") {
    return <div className="edit-hint office-not-saved" role="alert">
      <span>Not saved: {edit.data?.message}</span>
      <button type="button" className="doc-btn" onClick={onOpenAgain}>Open again</button>
      <IconButton label="Close" icon={<CloseIcon />} onClick={onDone} />
    </div>;
  }
  if (state === "saved" || state === "unchanged") return null;
  return <div className="edit-hint" role="status">
    <span className="cv-editor-status"><span className="spinner" aria-hidden="true" /> {slow ? "Still being saved by the editor: it shows here once it is." : "Saving your changes…"}</span>
  </div>;
}

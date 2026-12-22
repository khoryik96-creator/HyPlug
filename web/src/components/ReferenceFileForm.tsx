// A reference check recorded from the file the referee sent (1.158.0): the
// file (a reference form, letter or email saved as a PDF, Word file or
// picture), who gave it and a short note, all but the file optional. Saved as
// one: the file on the candidate's CV and files (as a reference, never read as
// their CV) and a sensitive reference check note showing it, counted as a call
// like a typed one. If saving fails, nothing is kept.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { recordReferenceFile } from "../api/files";
import { activityKey, notesKey } from "../api/keys";
import { CloseIcon, FileIcon, IconButton } from "./ActionIcons";
import { CV_TYPES, DropZone } from "./DropZone";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
import { useHoldPage } from "./keptPages";
import { newSaveKey } from "./saveKey";
import { type Beside, useCallSave } from "./useCallSave";
import "./reference-files.css";

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${String(Math.max(1, Math.round(bytes / 1024)))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** beside: writing it up instead, on the same page. */
export function ReferenceFileForm({ candidateId, beside }: { candidateId: string; beside?: Beside }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const letGoFile = useHoldPage(file ? "A referee's file is not saved yet" : null); // going elsewhere keeps the page, the file in it
  const sending = useRef<{ file: File; saveKey: string } | null>(null); // the file last chosen, and its name for every try at saving it
  const [refereeName, setRefereeName] = useState("");
  const [refereeRole, setRefereeRole] = useState("");
  const [note, setNote] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const save = useCallSave({
    form,
    beside,
    holds: file !== null || [refereeName, refereeRole, note].some((t) => t.trim() !== ""),
    draft: () => file && sending.current && { ...sending.current, who: { refereeName, refereeRole, note } },
    send: ({ file, saveKey, who }) => recordReferenceFile(candidateId, file, who, saveKey),
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidateId) });
      void queryClient.invalidateQueries({ queryKey: activityKey("candidate", candidateId) });
      void queryClient.invalidateQueries({ queryKey: ["documents", candidateId] }); // CV and files has it now
      void queryClient.invalidateQueries({ queryKey: ["reports"] }); // a call on the dashboard
    },
    saved: () => {
      letGoFile();
      return { record: `#/candidates/${candidateId}`, line: "Reference check saved, with the referee's file. It is under Activity." };
    },
  });
  // The server's word on each field, beside it (a note too long with the referee's line says by how much).
  const errs = fieldErrors(save.error);
  return (
    <form ref={form} className="panel form-grid" aria-label="Reference check from a file" onSubmit={(e) => { e.preventDefault(); save.press(); }}>
      <p className="muted small full">
        The reference form, letter or email the referee sent. It is kept on the candidate&apos;s CV and files as a reference
        (never read as their CV), and saved as a sensitive reference check.
      </p>
      <div className="full">
        {file
          ? <div className="reference-file-chosen">
            <FileIcon />
            <span><strong>{file.name}</strong> <span className="muted small">{size(file.size)}</span></span>
            <IconButton label="Choose another file" icon={<CloseIcon />} disabled={save.off} onClick={() => { setFile(null); save.clearError(); }} />
          </div>
          : <DropZone accept={CV_TYPES} label="Drop the referee's file here" hint="PDF, Word, text, or a photo or scan of the form"
            onFiles={([chosen]) => {
              if (!chosen) return;
              const last = sending.current; // chosen again after its answer was lost: still that check
              sending.current = { file: chosen, saveKey: last && sameFile(last.file, chosen) ? last.saveKey : newSaveKey() };
              setFile(chosen);
              save.clearError();
            }} />}
      </div>
      <div className="full reference-who">
        <Field label="Referee's name (optional)" error={errs.refereeName}>
          <input value={refereeName} maxLength={200} autoComplete="off" onChange={(e) => { setRefereeName(e.target.value); }} />
        </Field>
        <Field label="Their role (optional)" error={errs.refereeRole}>
          <input value={refereeRole} maxLength={200} autoComplete="off" placeholder="e.g. Former manager at Contoh Berhad"
            onChange={(e) => { setRefereeRole(e.target.value); }} />
        </Field>
      </div>
      <div className="full">
        <Field label="Note (optional)" error={errs.note}>
          <textarea rows={3} value={note} maxLength={10000} onChange={(e) => { setNote(e.target.value); }} />
        </Field>
      </div>
      <div className="row full">
        <button type="submit" disabled={!file || save.off}>{save.doing ?? "Save the reference check"}</button>
        {!file && save.step === null && <span className="muted small">Choose the file first.</span>}
      </div>
      <div className="full"><ErrorMessage error={save.error} fields={Object.keys(errs).some((f) => !["refereeName", "refereeRole", "note"].includes(f))} /></div>
    </form>
  );
}

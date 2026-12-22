// A reference check written up, or recorded from the file the referee sent
// instead (1.158.0). Each way stays open underneath (hidden) once opened, so
// going to the other and back keeps what was typed, recorded or chosen, and
// a save still going on there goes on. One saved while the other holds work
// not saved leaves the page to that one, itself starting afresh (1.253.18).
import { Fragment, type ReactNode, useState } from "react";

import type { Permission } from "../api/client";
import { ReferenceFileForm } from "./ReferenceFileForm";
import { mayRecordReferenceFile } from "./referenceFiles";
import type { Beside } from "./useCallSave";

type Way = "write" | "file";
const LABEL: Record<Way, string> = { write: "Write it up", file: "Upload a file instead" };
const WHAT: Record<Way, string> = { write: "What you wrote up", file: "The referee's file" };

/** form: the write-up, told what is beside it. */
export function ReferenceWay({ candidateId, permissions, form }: { candidateId: string; permissions: Permission[]; form: (beside?: Beside) => ReactNode }) {
  const [way, setWay] = useState<Way>("write");
  const [fileOpened, setFileOpened] = useState(false);
  const [writeUp, setWriteUp] = useState(0); // one saved, and another begun in its place
  const [saving, setSaving] = useState<Record<Way, "saving" | "refused" | null>>({ write: null, file: null });
  if (!mayRecordReferenceFile(permissions)) return form(); // the file is a sensitive note: only for roles that read them
  const choice = (to: Way) => (
    <button type="button" aria-pressed={way === to} className={way === to ? "on" : undefined}
      onClick={() => { setWay(to); if (to === "file") setFileOpened(true); }}>{LABEL[to]}</button>
  );
  const besideOf = (me: Way, startAfresh: () => void): Beside => {
    const onSaving: Beside["onSaving"] = (how) => { setSaving((s) => ({ ...s, [me]: how })); };
    return { onSaving, startAfresh: () => { startAfresh(); onSaving(null); setWay(me === "write" ? "file" : "write"); } };
  };
  const other: Way = way === "write" ? "file" : "write"; // out of sight: how its save goes is said here
  return (
    <>
      <div className="segmented reference-way" role="group" aria-label="How to record the reference check">
        {choice("write")}
        {choice("file")}
      </div>
      {saving[other] === "saving" && <p className="muted small" role="status">{WHAT[other]} is still being saved.</p>}
      {saving[other] === "refused" && <p className="warning small" role="status">{WHAT[other]} may not be saved: see why under {LABEL[other]}.</p>}
      {fileOpened && <div hidden={way !== "file"}><ReferenceFileForm candidateId={candidateId} beside={besideOf("file", () => { setFileOpened(false); })} /></div>}
      <div hidden={way !== "write"}><Fragment key={writeUp}>{form(besideOf("write", () => { setWriteUp((n) => n + 1); }))}</Fragment></div>
    </>
  );
}

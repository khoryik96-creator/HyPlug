import type { Document } from "../../api/client";
import { isReferenceFile } from "../referenceFiles";
import { type Dropped, dragRecord, KIND_WORD } from "./bolaDrop";
import { BolaFace } from "./look/BolaFace";
import "./bolaLook.css";

const HREF: Record<Dropped["kind"], (r: Dropped) => string> = {
  candidate: (r) => `#/candidates/${r.id}`,
  document: (r) => `#/candidates/${r.candidateId ?? ""}`, // anywhere else a CV acts as its candidate
  job: (r) => `#/jobs/${r.id}`,
  company: (r) => `#/companies/${r.id}`,
  contact: (r) => `#/contacts/${r.id}`,
};

/**
 * A small orb beside a record's name (1.225.0), to drag onto Bola: "summarise
 * and match this candidate", "find candidates for this job". It sits beside
 * the name, so the name stays selectable for copying. The label (the name)
 * stays in this browser, for the chat's "Dropped:" chip. Only for those who
 * may use the AI assistant (canAsk).
 */
export function RecordGrip({ record, canAsk }: { record: Dropped; canAsk: boolean }) {
  if (!canAsk) return null;
  return (
    <span className="record-grip" aria-hidden="true" title={`Drag onto Bola to ask about this ${KIND_WORD[record.kind]}`}
      {...dragRecord(record, HREF[record.kind](record))}>
      <span className="bola-orb"><BolaFace still /></span>
    </span>
  );
}

/**
 * The grip beside a CV in the candidate's list of files (1.225.0): a span, as
 * Firefox drags no buttons. Never on a referee's file or a CV HyPlug formatted.
 */
export function CvGrip({ doc, canAsk }: { doc: Document; canAsk: boolean }) {
  if (doc.source === "formatted" || isReferenceFile(doc)) return null;
  return <RecordGrip record={{ kind: "document", id: doc.id, candidateId: doc.candidateId, label: doc.fileName }} canAsk={canAsk} />;
}

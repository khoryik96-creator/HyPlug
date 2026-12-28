import type { Permission, Schemas } from "../../../api/client";
import { NoteForm } from "../../NoteForm";
import { pageOf } from "./pageOf";

/** Notes typed and not saved: whose, by id, with their name. */
export type Drafts = ReadonlyMap<string, string>;

/**
 * The box to write a note on the one open, at the foot of what is beside the
 * list. What was typed for another and not saved stays with that one: back on
 * it, it is there. When a new search no longer lists it, its box is shown
 * here, with its name.
 */
export function NoteBoxes({ kind, open, drafts, listed, onDraft, permissions }: {
  kind: Schemas["NoteSubjectType"];
  /** The one open. */
  open: { id: string; name: string } | undefined;
  drafts: Drafts;
  /** Whether it can be opened from the list. */
  listed: (id: string) => boolean;
  onDraft: (id: string, name: string, typed: boolean) => void;
  permissions: readonly Permission[];
}) {
  if (!permissions.includes("notes:create")) return null;
  // In one order always: a box never moves while it is written in.
  const whose = [...new Map([...drafts, ...(open ? [[open.id, open.name] as const] : [])])].sort(([a], [b]) => a.localeCompare(b));
  if (whose.length === 0) return null;
  return (
    <div className="cvs-note-boxes">
      {whose.map(([id, name]) => {
        const lost = id !== open?.id && !listed(id);
        return (
          <div key={id} hidden={id !== open?.id && !lost}>
            {lost && <p className="cvs-more">Not saved yet, for <a href={pageOf(kind, id)}>{name}</a>:</p>}
            <NoteForm subjectType={kind} subjectId={id} name={name} compact canSensitive={permissions.includes("notes.sensitive:read")} canSpeak={permissions.includes("dictations:create")}
              onDraft={(typed) => { onDraft(id, name, typed); }} />
          </div>
        );
      })}
    </div>
  );
}

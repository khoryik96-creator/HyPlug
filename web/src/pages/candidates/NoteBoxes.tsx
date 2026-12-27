import type { Permission } from "../../api/client";
import { NoteForm } from "../../components/NoteForm";

/** Notes typed and not saved: whose, by id, with their name. */
export type Drafts = ReadonlyMap<string, string>;

/**
 * The box to write a note on the person open, at the foot of what is beside
 * their CV. What was typed for someone else and not saved stays with them:
 * back on them it is there. When a new search no longer lists them, their box
 * is shown here, with their name.
 */
export function NoteBoxes({ open, drafts, listed, onDraft, permissions }: {
  /** The person open. */
  open: { id: string; name: string } | undefined;
  drafts: Drafts;
  /** Whether someone can be opened from the list. */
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
            {lost && <p className="cvs-more">Not saved yet, for <a href={`#/candidates/${id}`}>{name}</a>:</p>}
            <NoteForm subjectType="candidate" subjectId={id} compact canSensitive={permissions.includes("notes.sensitive:read")} canSpeak={permissions.includes("dictations:create")}
              onDraft={(typed) => { onDraft(id, name, typed); }} />
          </div>
        );
      })}
    </div>
  );
}

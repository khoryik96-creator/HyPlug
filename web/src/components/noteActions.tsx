// Edit and Delete on a note being read: in Notes and activity, and among the
// notes beside a CV.
import type { ReactNode } from "react";

import type { Permission, Schemas } from "../api/client";
import { EditIcon, IconButton, TrashIcon } from "./ActionIcons";
import { DeleteNote } from "./DeleteNote";
import { mayDelete, mayEdit, refusedTip } from "./noteEditing";

type Note = Schemas["Note"];

/**
 * The open note's Edit and Delete: each offered when the role may (its own permission, noteEditing.lacks);
 * on a note that would be theirs to change but for Edit notes or Delete notes, shown greyed with a tip
 * naming it in Roles & access; otherwise none. Undefined when there is nothing to show.
 */
export function noteActions({ note, me, permissions, editing, onEdit, onDeleted }: {
  note: Note; me: string | null; permissions: readonly Permission[]; editing: boolean; onEdit: () => void; onDeleted: () => void;
}): ReactNode {
  const noEdit = refusedTip("edit", note, me, permissions);
  const noDelete = refusedTip("delete", note, me, permissions);
  const edit = mayEdit(note, me, permissions)
    ? !editing && <IconButton label="Edit" tip="Edit what was written" icon={<EditIcon />} onClick={onEdit} />
    : noEdit && <IconButton label="Edit" tip={noEdit} icon={<EditIcon />} disabled onClick={() => undefined} />;
  const remove = mayDelete(note, me, permissions) ? <DeleteNote key={note.id} note={note} onDeleted={onDeleted} />
    : noDelete && <IconButton label="Delete note" tip={noDelete} icon={<TrashIcon />} danger disabled onClick={() => undefined} />;
  return edit || remove ? <>{edit}{remove}</> : undefined;
}

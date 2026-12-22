import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey, screeningCallsKey } from "../api/keys";
import { actorOf, describe } from "./activityText";
import { JOINABLE, myUserId } from "./AttendeePicker";
import { EditIcon, IconButton, TrashIcon } from "./ActionIcons";
import { DeleteNote } from "./DeleteNote";
import { ErrorMessage } from "./ErrorMessage";
import { ScreeningCalls } from "./ScreeningCalls";
import { callsShowSalary } from "../api/salaryShown";
import { hashParam } from "../hashQuery";
import { NoteAttendees } from "./NoteAttendees";
import { NoteEdit } from "./NoteEdit";
import { lacks, mayDelete, mayEdit, refusedTip } from "./noteEditing";
import { NoteForm } from "./NoteForm";
import { ChangeRow, isCall, NoteReader, NoteRow } from "./TimelineParts";
import { mergeAction, useUndoableMerges } from "./UndoMerge";
import "./activity.css";

type Subject = Schemas["NoteSubjectType"];

export { SCREENING_TEMPLATE } from "./NoteForm";

type Note = Schemas["Note"];
type Filter = "all" | "calls" | "references" | "notes" | "changes";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" }, { key: "calls", label: "Calls" }, { key: "references", label: "Reference checks" },
  { key: "notes", label: "Notes" }, { key: "changes", label: "Changes" },
];
/**
 * Whether the list and reader are stacked, as laid out: the reader starts left of the list's right edge, so under it.
 * The section's own width decides that (a phone, a narrow window, or a mail or calendar pane docked beside it), not the window's.
 */
const stacked = (list: HTMLElement | null, reader: HTMLElement | null) =>
  !!list && !!reader && reader.getBoundingClientRect().left < list.getBoundingClientRect().right;

// A kept full call (transcript) is one of the calls, but never the one the reader opens on.
const filterOf = (n: Note): Filter => (isCall(n) || n.kind === "transcript" ? "calls" : n.kind === "reference" ? "references" : "notes");


/**
 * Notes on a record and what changed on it (1.116.0): a list, newest first,
 * filtered by kind and searchable, beside a reader showing the chosen note in
 * full (the latest call to start with). Changes are grey lines in the list.
 * A candidate's screening calls stay on top, the latest open with its salary.
 */
export function Timeline({ subjectType, subjectId, permissions }: { subjectType: Subject; subjectId: string; permissions: Permission[] }) {
  const canWrite = permissions.includes("notes:create");
  const canSensitive = permissions.includes("notes.sensitive:read");
  const canSpeak = permissions.includes("dictations:create");
  // Edit and Delete each follow their own permission (noteEditing.lacks): your own notes with Edit notes and
  // Delete notes, anyone's with Edit anyone's notes and Delete anyone's notes too (owners and admins by default).
  const [meId] = useState(myUserId);
  // Who joined a meeting or interview is an edit of it (1.155.0).
  const mayChangeJoined = (n: Note) => JOINABLE.has(n.kind) && lacks("edit", n, meId, permissions) === null;
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  // A note a link opens (the bell's "mentioned you"): shown unfolded, brought into view and marked.
  const [linked] = useState(() => hashParam("note"));
  const [chosenId, setChosenId] = useState(linked);
  // The note being edited in the reader (1.156.0): its writer, or an owner or admin.
  const [editing, setEditing] = useState<string | null>(null);
  const reader = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Save or Cancel closed the editor: focus goes back to the note's Edit button, not to the page.
  const backToEdit = useRef(false);
  useEffect(() => {
    if (editing !== null || !backToEdit.current) return;
    backToEdit.current = false;
    reader.current?.querySelector<HTMLButtonElement>("button[aria-label='Edit']")?.focus();
  }, [editing]);
  const doneEditing = () => { backToEdit.current = true; setEditing(null); };
  const notes = useQuery({
    queryKey: notesKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/notes", { params: { query: { subjectType, subjectId } } })),
    enabled: permissions.includes("notes:read"),
  });
  const activity = useQuery({
    queryKey: activityKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/activity", { params: { query: { entityType: subjectType, entityId: subjectId } } })),
    enabled: permissions.includes("notes.activity:read"),
  });
  // A candidate's calls say when each was and who made it (logged later, or by someone else).
  const calls = useQuery({
    queryKey: screeningCallsKey(subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/screening-calls", { params: { path: { candidateId: subjectId } } })).items,
    enabled: subjectType === "candidate",
    refetchOnWindowFocus: (q) => !callsShowSalary(q.state.data),
  });
  // A merge into this candidate can be undone for 30 days (1.192.0), from its line here.
  const merges = useUndoableMerges(subjectId, subjectType === "candidate" && permissions.includes("candidates:merge"));

  const allNotes = notes.data?.items ?? [];
  const linkedThere = linked !== "" && allNotes.some((n) => n.id === linked);
  // A linked note is read at once: with the reader beside the list its row is brought into view;
  // with the reader under the list, the reader is.
  useEffect(() => {
    if (!linkedThere) return;
    const under = stacked(list.current, reader.current);
    const el = under ? reader.current : document.getElementById(`note-${linked}`);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: under ? "start" : "center" });
  }, [linked, linkedThere]);
  const hasCalls = (calls.data?.length ?? 0) > 0;

  const items = [
    ...allNotes.map((n) => ({ key: n.id, at: n.createdAt, note: n, text: null as string | null, who: n.authorName, kind: filterOf(n), action: null as ReactNode })),
    ...(activity.data?.items ?? []).flatMap((a) => {
      const text = describe(a);
      return text ? [{ key: a.id, at: a.at, note: null, text, who: actorOf(a), kind: "changes", action: mergeAction(a, merges.data) }] : [];
    }),
  ].sort((x, y) => y.at.localeCompare(x.at));
  const counts = Object.fromEntries(FILTERS.map((f) => [f.key, f.key === "all" ? items.length : items.filter((i) => i.kind === f.key).length])) as Record<Filter, number>;
  const q = search.trim().toLowerCase();
  const shown = items.filter((i) => {
    if (filter !== "all" && i.kind !== filter) return false;
    if (!q) return true;
    return `${i.note?.body ?? i.text ?? ""} ${i.who}`.toLowerCase().includes(q);
  });
  const shownNotes = shown.flatMap((i) => (i.note ? [i.note] : []));
  // The note read: the one chosen (or linked) while it is in the list; else the latest call, but not the
  // screening call already open on top (a candidate's), else the newest note.
  const onTop = calls.data?.[0]?.noteId;
  const chosen = shownNotes.find((n) => n.id === chosenId)
    ?? (hasCalls ? shownNotes.find((n) => n.id !== onTop) : shownNotes.find(isCall))
    ?? shownNotes[0];
  const choose = (id: string) => {
    setChosenId(id);
    if (id !== editing) setEditing(null);
    // Stacked (a narrow section): bring the note into view under the list.
    const el = reader.current;
    if (stacked(list.current, el) && el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
  };

  return (
    <section className="panel activity" aria-label="Notes and activity">
      <h3>Notes and activity</h3>
      {/* Always open, never folded behind "Add a note" (1.175.3). */}
      {canWrite && <NoteForm subjectType={subjectType} subjectId={subjectId} canSensitive={canSensitive} canSpeak={canSpeak} />}
      <ErrorMessage error={notes.error ?? activity.error} />
      {notes.data && notes.data.hiddenSensitive > 0 && (
        <p className="muted">🔒 {String(notes.data.hiddenSensitive)} sensitive note{notes.data.hiddenSensitive === 1 ? " is" : "s are"} hidden for your role.</p>
      )}
      {hasCalls && <ScreeningCalls candidateId={subjectId} permissions={permissions}
        onEdit={(n) => {
          setFilter("all"); setSearch(""); setChosenId(n.id); setEditing(n.id);
          const el = reader.current; // the form opens in the reader below: brought into view
          if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
        }} />}
      {items.length > 0 && (
        <div className="timeline-tools">
          <div className="activity-filters" role="group" aria-label="Show">
            {FILTERS.filter((f) => f.key === "all" || counts[f.key] > 0).map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); }}>
                {f.label}<span className="n">{counts[f.key]}</span>
              </button>
            ))}
          </div>
          <input type="search" className="timeline-search" aria-label="Search notes" placeholder="Search notes, e.g. SAP or relocate"
            value={search} onChange={(e) => { setSearch(e.target.value); }} />
        </div>
      )}
      {items.length === 0 ? <p className="muted">Nothing yet.</p> : (
        <div className={`activity-split${shownNotes.length === 0 ? " no-reader" : ""}`}>
          <ul ref={list} className="activity-list" aria-label="Notes and changes">
            {shown.map((i) => i.note
              ? <NoteRow key={i.key} note={i.note} chosen={i.note.id === chosen?.id} linked={i.key === linked} onChoose={() => { choose(i.key); }} />
              : <ChangeRow key={i.key} who={i.who} text={i.text} at={i.at} action={i.action} />)}
            {shown.length === 0 && <li className="activity-empty muted">Nothing matches{q ? ` “${search.trim()}”` : ""}.</li>}
          </ul>
          {shownNotes.length > 0 && <div ref={reader} className="activity-reader-wrap"><NoteReader note={chosen} filesOpen={permissions.includes("documents:read")} found={q} permissions={permissions}
            joined={chosen && mayChangeJoined(chosen) ? <NoteAttendees key={chosen.id} note={chosen} /> : undefined}
            editor={chosen && editing === chosen.id ? <NoteEdit key={chosen.id} note={chosen} onDone={doneEditing} permissions={permissions} /> : undefined}
            actions={chosen && noteActions({ note: chosen, me: meId, permissions, editing: editing === chosen.id,
              onEdit: () => { setEditing(chosen.id); }, onDeleted: () => { setChosenId(""); setEditing(null); } })} /></div>}
        </div>
      )}
    </section>
  );
}

/**
 * The open note's Edit and Delete: each offered when the role may (its own permission, noteEditing.lacks);
 * on a note that would be theirs to change but for Edit notes or Delete notes, shown greyed with a tip
 * naming it in Roles & access; otherwise none. Undefined when there is nothing to show.
 */
function noteActions({ note, me, permissions, editing, onEdit, onDeleted }: {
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

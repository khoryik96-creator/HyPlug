// Replies under a note (1.305.0), on every record: what colleagues say to each
// other about it, oldest first, and one line to write the next. Who is in the
// note's conversation is told in their bell; that is the server's to settle.
// Your own can be edited and deleted as your own notes can (noteEditing.lacks).
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, notesKey } from "../api/keys";
import { EditIcon, IconButton, TrashIcon } from "./ActionIcons";
import { myUserId } from "./AttendeePicker";
import { ErrorMessage } from "./ErrorMessage";
import { NoteText, useMentionPicker } from "./MentionPicker";
import { sameTags, tagsAfterEdit } from "./mentions";
import { editedLine, lacks } from "./noteEditing";
import { notificationsKey } from "./Notifications";
import { fullWhen, shortWhen } from "./when";
import "./activity.css";

type Note = Schemas["Note"];
type Reply = Schemas["NoteReply"];
/** A reply with the note it answers. */
type Under = { note: Note; reply: Reply };

/** What was replied under a note, oldest first; what was replied to the full call kept under it (a tab) among them. */
export function repliesUnder(note: Note, full?: Note): Under[] {
  return [note, ...(full ? [full] : [])].flatMap((n) => (n.replies ?? []).map((reply) => ({ note: n, reply })))
    .sort((a, b) => a.reply.createdAt.localeCompare(b.reply.createdAt));
}

/** "1 reply", "3 replies". */
export const replyCount = (n: number) => `${String(n)} ${n === 1 ? "reply" : "replies"}`;

/** Reads the notes, what happened on the record and the bell again: answered, a note that tagged you is off it. */
function useReadAgain({ subjectType, subjectId }: Note) {
  const client = useQueryClient();
  return () => Promise.all([notesKey(subjectType, subjectId), activityKey(subjectType, subjectId), notificationsKey]
    .map((queryKey) => client.invalidateQueries({ queryKey })));
}

/** The replies as read, one under the other; beside each what `actions` gives for it, and in a reply's place what `editor` does. */
export function ReplyLines({ replies, linked = "", actions, editor }: {
  replies: readonly Under[];
  /** The reply a link opened (the bell): marked. */
  linked?: string;
  actions?: (r: Under) => ReactNode; editor?: (r: Under) => ReactNode;
}) {
  return (
    <ul className="reply-lines" aria-label="Replies">
      {replies.map((r) => {
        const { reply } = r, edited = editedLine(reply);
        return (
          <li key={reply.id} id={`reply-${reply.id}`} className={reply.id === linked ? "reply linked" : "reply"}>
            <div className="reply-head">
              <strong>{reply.authorName}</strong>
              <time className="muted" dateTime={reply.createdAt} title={fullWhen(reply.createdAt)}>{shortWhen(reply.createdAt)}</time>
              {edited && <span className="muted activity-edited" title={reply.editedAt && fullWhen(reply.editedAt)}>{edited}</span>}
              {actions?.(r)}
            </div>
            {editor?.(r) || <p className="pre reply-body"><NoteText body={reply.body} mentions={reply.mentions} /></p>}
          </li>
        );
      })}
    </ul>
  );
}

/** The replies under the note open, and the line to write the next one. */
export function NoteReplies({ note, full, permissions, canReply, linked, draft, onDraft, box }: {
  note: Note;
  /** The full call kept under it: a reply to it is listed here too. */
  full?: Note;
  permissions: readonly Permission[]; canReply: boolean; linked?: string;
  /** The reply being written: kept by the page, so another note read meanwhile takes nothing away. */
  draft: string; onDraft: (text: string) => void;
  /** The line's box, for Reply at the top of the note. */
  box: RefObject<HTMLTextAreaElement | null>;
}) {
  const [me] = useState(myUserId);
  const [editing, setEditing] = useState("");
  const replies = repliesUnder(note, full);
  if (replies.length === 0 && !canReply) return null;
  return (
    <section className="note-replies" aria-label="Replies to this note">
      {replies.length > 0 && <ReplyLines replies={replies} linked={linked}
        actions={(r) => r.reply.id !== editing && (
          <span className="reply-actions">
            {lacks("edit", r.reply, me, permissions) === null && <IconButton label="Edit reply" icon={<EditIcon />} onClick={() => { setEditing(r.reply.id); }} />}
            {lacks("delete", r.reply, me, permissions) === null && <DeleteReply {...r} />}
          </span>
        )}
        editor={(r) => r.reply.id === editing && <EditReply {...r} onDone={() => { setEditing(""); }} />} />}
      {canReply && <WriteReply note={note} text={draft} onText={onDraft} box={box} />}
    </section>
  );
}

/** Brings the teammates to choose from into view: they open under a line that is often the last thing on the screen. */
function useListInView(box: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    const list = open ? box.current?.parentElement?.querySelector("[role=listbox]") : null;
    if (list && typeof list.scrollIntoView === "function") list.scrollIntoView({ block: "nearest" }); // jsdom has none
  }, [box, open]);
}

/** One line that grows as it is typed in; @ tags a teammate, as in a note. */
function WriteReply({ note, text, onText, box }: { note: Note; text: string; onText: (text: string) => void; box: RefObject<HTMLTextAreaElement | null> }) {
  const client = useQueryClient();
  const readAgain = useReadAgain(note);
  const form = useRef<HTMLFormElement>(null);
  const tags = useMentionPicker({ subjectType: note.subjectType, subjectId: note.subjectId, value: text, onValue: onText, sensitive: note.sensitive });
  useListInView(box, tags.list !== false);
  const sendsTo = ["note-reply", note.id];
  // One on its way, sent from here or before another note was read meanwhile: its words stand here until it is there.
  const onItsWay = useIsMutating({ mutationKey: sendsTo }) > 0;
  const send = useMutation({
    mutationKey: sendsTo,
    mutationFn: async () => {
      const mentions = tags.tagged.map((t) => t.id);
      return unwrap(await api.POST("/v1/notes/{noteId}/replies", { params: { path: { noteId: note.id } }, body: { body: text.trim(), ...(mentions.length > 0 && { mentions }) } }));
    },
    onSuccess: (sent) => {
      // Under the note at once; read again after.
      client.setQueryData<Schemas["NoteList"]>(notesKey(note.subjectType, note.subjectId), (old) => old && {
        ...old, items: old.items.map((n) => (n.id === note.id ? { ...n, replies: [...(n.replies ?? []), sent] } : n)) });
      onText("");
      // Ready for another, unless they went on with something else meanwhile (the button pressed is off: nothing has the focus).
      const at = document.activeElement;
      if (form.current && (at === document.body || form.current.contains(at))) box.current?.focus();
      void readAgain();
    },
  });
  // A second press before the button is drawn off sends nothing: one reply.
  const sending = useRef(false);
  useEffect(() => { if (!send.isPending) sending.current = false; });
  const waits = onItsWay || !text.trim() || tags.looking || tags.cannotReadIt.length > 0;
  return (
    <form ref={form} className="reply-write" aria-label="Reply to this note" onSubmit={(e) => {
      e.preventDefault();
      if (waits || sending.current) return;
      sending.current = true;
      send.mutate();
    }}>
      <div className="reply-line">
        <div className="mention-box">
          <textarea ref={box} rows={1} aria-label="Reply" placeholder="Write a reply, @ to tag" value={text} readOnly={onItsWay}
            onChange={(e) => { onText(e.target.value); }} {...tags.boxProps} />
          {tags.list}
        </div>
        <button type="submit" disabled={waits}>Send</button>
      </div>
      <CannotRead who={tags.cannotReadIt} />
      <ErrorMessage error={send.error} fields />
    </form>
  );
}

/** A reply's words changed in its place. */
function EditReply({ note, reply, onDone }: Under & { onDone: () => void }) {
  const [opened] = useState(reply); // its version too: a change someone else saved meanwhile is refused, not overwritten
  const [text, setText] = useState(reply.body);
  const readAgain = useReadAgain(note);
  const tags = useMentionPicker({ subjectType: note.subjectType, subjectId: note.subjectId, value: text, onValue: setText, sensitive: note.sensitive });
  const mentions = tagsAfterEdit(opened.mentions, opened.body, text, tags.tagged);
  const change = {
    ...(text.trim() !== opened.body && { body: text.trim() }),
    ...(!sameTags(mentions, opened.mentions.map((m) => m.id)) && { mentions }),
  };
  const save = useMutation({
    mutationFn: async () => unwrap(await api.PATCH("/v1/notes/{noteId}/replies/{replyId}", {
      params: { path: { noteId: note.id, replyId: reply.id } }, body: { version: opened.version, ...change } })),
    onSuccess: async () => { await readAgain(); onDone(); },
    onError: () => { void readAgain(); }, // changed by someone else meanwhile: Cancel shows theirs
  });
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { box.current?.focus(); }, []); // the button pressed is gone
  useListInView(box, tags.list !== false);
  const changed = Object.keys(change).length > 0;
  const waits = save.isPending || !text.trim() || (changed && (tags.looking || tags.cannotReadIt.length > 0));
  return (
    <form className="reply-write" aria-label="Edit the reply" onSubmit={(e) => {
      e.preventDefault();
      if (waits) return;
      if (changed) save.mutate(); else onDone();
    }}>
      <div className="mention-box">
        <textarea ref={box} rows={2} aria-label="Reply" value={text} onChange={(e) => { setText(e.target.value); }} {...tags.boxProps} />
        {tags.list}
      </div>
      <CannotRead who={tags.cannotReadIt} />
      <ErrorMessage error={save.error} fields />
      <div className="row reply-edit-actions">
        <button type="submit" disabled={waits}>Save</button>
        <button type="button" className="secondary" disabled={save.isPending} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function CannotRead({ who }: { who: readonly { name: string }[] }) {
  return who.length > 0 && <p className="warning small" role="alert">{who.map((t) => t.name).join(", ")} cannot read sensitive notes: take the tag out.</p>;
}

function DeleteReply({ note, reply }: Under) {
  const readAgain = useReadAgain(note);
  const remove = useMutation({
    mutationFn: async () => { unwrap(await api.DELETE("/v1/notes/{noteId}/replies/{replyId}", { params: { path: { noteId: note.id, replyId: reply.id } } })); },
    onSuccess: readAgain,
  });
  return (
    <>
      <IconButton label="Delete reply" icon={<TrashIcon />} danger disabled={remove.isPending}
        onClick={() => { if (window.confirm(`Delete this reply by ${reply.authorName}? It cannot be undone.`)) remove.mutate(); }} />
      <ErrorMessage error={remove.error} />
    </>
  );
}

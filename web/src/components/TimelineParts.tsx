// The parts of Notes and activity (1.116.0): a list of notes on the left, each
// one line of kind and time over two lines of its words, changes as quiet grey
// lines between them; the chosen note read in full on the right.
import { type ReactNode, useRef } from "react";

import type { Permission, Schemas } from "../api/client";
import { NOTE_KIND } from "../labels";
import { IconButton, ReplyIcon } from "./ActionIcons";
import { withNames } from "./AttendeePicker";
import { CallQA, callHeld, FOLD_AT, Folded, has } from "./callLines";
import { type CallParts, type CallTab, CallTabs } from "./CallTabs";
import { CallSummary } from "./CallSummary";
import { OutcomeTag } from "./CallOutcome";
import { BriefTag, NoteBrief } from "./jobbrief/JobBriefTag";
import { NoteText } from "./MentionPicker";
import { NoteFile } from "./NoteFile";
import { NoteReplies, repliesUnder, replyCount } from "./NoteReplies";
import { editedLine } from "./noteEditing";
import { ScreeningSalarySnapshot } from "./ScreeningSalarySnapshot";
import { fullDay, fullWhen, shortWhen } from "./when";

type Note = Schemas["Note"];
type Kind = Schemas["NoteKind"];

/** A call on the record: a screening call, a call note, a business development call or meeting with a contact, an update call, or an internal interview. */
export const isCall = (n: Note) =>
  n.kind === "screening" || n.kind === "call" || n.kind === "bd_call" || n.kind === "update_call" || n.kind === "internal_interview" || n.kind === "client_meeting";

const PATHS: Record<Kind, ReactNode> = {
  general: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  screening: <><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></>,
  call: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  bd_call: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" />,
  update_call: <path d="M4 12a8 8 0 0 1 14-5l2-2v6h-6l2-2a5 5 0 1 0 1 6" />,
  client_meeting: <><circle cx="8" cy="7" r="2.5" /><circle cx="16" cy="7" r="2.5" /><path d="M3 20v-2a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2" /></>,
  internal_interview: <><circle cx="8" cy="8" r="3" /><path d="M2 20a6 6 0 0 1 12 0" /><path d="M15 6h6M15 10h6M17 14h4" /></>,
  transcript: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 11h7M9 15h7" /></>,
  interview: <><circle cx="9" cy="8" r="3" /><path d="M3 20a6 6 0 0 1 12 0" /><circle cx="17" cy="9" r="2.5" /><path d="M16 14a5 5 0 0 1 5 6" /></>,
  reference: <path d="M5 12l4 4 10-10" />,
  whatsapp: <path d="M4 20l1.5-4A8 8 0 1 1 8 18.5z" />,
};

/** "From JobAdder" on a note Bring into HyPlug copied from there: history, dated as it was written there. */
export function ImportedTag({ note }: { note: Note }) {
  return note.importedFrom === "jobadder" ? <span className="imported-tag" title="Copied from JobAdder, dated as it was written there">From JobAdder</span> : null;
}

/** The kind's round icon, in its colour. */
export function KindIcon({ kind }: { kind: Kind }) {
  return <span className={`activity-icon k-${kind}`} aria-hidden="true"><svg viewBox="0 0 24 24">{PATHS[kind]}</svg></span>;
}

/** A time, short, with the whole date on pointing at it. */
export function When({ at }: { at: string }) {
  return <time dateTime={at} title={fullWhen(at)}>{shortWhen(at)}</time>;
}

/** The start of a note's words on one line, its points without the marks they were written with. */
export const preview = (body: string) => body.replace(/(^|\n|: )\s*[-–—*•]\s+/g, "$1").replace(/\s*\n+\s*/g, " · ");

/** A note in the list: its kind, who wrote it (first name) and when, the start of its words, and how many replies it has. */
export function NoteRow({ note, chosen, linked, onChoose, full, unsent = false }: { note: Note; chosen: boolean; linked: boolean; onChoose: () => void;
  /** Its full call, kept under it (a tab in the reader), not as a row of its own. */
  full?: Note;
  /** A reply to it was begun and not sent. */
  unsent?: boolean }) {
  const replies = repliesUnder(note, full), last = replies.at(-1)?.reply;
  return (
    <li id={`note-${note.id}`} className={`activity-note${linked ? " linked" : ""}`}>
      <button type="button" className="activity-row" aria-pressed={chosen} onClick={onChoose}>
        <KindIcon kind={note.kind} />
        <span className="activity-row-text">
          <span className="activity-row-top">
            <span><span className={`activity-kind k-${note.kind}`}>{NOTE_KIND[note.kind]}{note.sensitive && " 🔒"}</span><OutcomeTag outcome={note.outcome} />{note.jobBrief && <>{" "}<BriefTag on /></>}<ImportedTag note={note} />
              {full && <span className="activity-with" title="Its full call is under it: Full call, when you open it"> + full call</span>}
              <span className="activity-who"> · {note.authorName.split(" ")[0]}
                {note.attendees.length > 0 && <>
                  <span aria-hidden="true" title={withNames(note.attendees)}> +{note.attendees.length}</span>
                  {/* Named for screen readers (a title is not read reliably, nor shown on touch screens). */}
                  <span className="visually-hidden">, with {note.attendees.map((a) => a.name).join(", ")}</span>
                </>}</span></span>
            <span>{note.editedAt && <span className="activity-edited muted" title={editedLine(note) ?? undefined}>edited · </span>}<When at={note.createdAt} /></span>
          </span>
          <span className="activity-preview">{preview(note.body)}</span>
          {last && <span className="activity-replies"><ReplyIcon />{replyCount(replies.length)}<span className="muted"> · {last.authorName.split(" ")[0]}, <When at={last.createdAt} /></span></span>}
          {unsent && <span className="activity-unsent">Reply not sent yet</span>}
        </span>
      </button>
    </li>
  );
}

type Call = Schemas["ScreeningCallSummary"];
const callKind = (c: Call): Kind => (c.kind === "update_call" ? "update_call" : "screening");

/** A call with nothing written and no full call, kept for the salary given on it: a row like a note's. */
export function CallRow({ call, chosen, onChoose }: { call: Call; chosen: boolean; onChoose: () => void }) {
  const kind = callKind(call);
  return (
    <li id={`call-${call.id}`} className="activity-note">
      <button type="button" className="activity-row" aria-pressed={chosen} onClick={onChoose}>
        <KindIcon kind={kind} />
        <span className="activity-row-text">
          <span className="activity-row-top">
            <span><span className={`activity-kind k-${kind}`}>{NOTE_KIND[kind]}</span>
              <span className="activity-who"> · {(call.calledByName ?? "someone no longer here").split(" ")[0]}</span></span>
            <When at={call.createdAt} />
          </span>
          <span className="activity-preview">{call.salaryRecorded ? "Salary updated · nothing else written" : "Salary given · nothing else written"}</span>
        </span>
      </button>
    </li>
  );
}

/** That call read: who made it and when, and the salary given on it. */
export function CallReader({ call }: { call: Call }) {
  const kind = callKind(call);
  return (
    <article className="activity-reader" aria-label="Note">
      <header className="activity-reader-head">
        <KindIcon kind={kind} />
        <strong className={`activity-kind k-${kind}`}>{NOTE_KIND[kind]}</strong>
        <span className="muted">by {call.calledByName ?? "someone no longer here"}</span>
      </header>
      <p className="activity-reader-when muted">Call on {fullDay(call.calledOn)}</p>
      <p className="muted small">No notes were written on this call.</p>
      {call.salaryRecorded && <p className="muted small call-salary-set"><span className="badge placed">Salary updated</span> by this call</p>}
      {call.salarySnapshot && <ScreeningSalarySnapshot value={call.salarySnapshot} />}
    </article>
  );
}

/** A change to the record: one grey line, who did what and when. */
export function ChangeRow({ who, text, at, action }: { who: string; text: string; at: string; /** e.g. Undo merge (1.192.0) */ action?: ReactNode }) {
  return (
    <li className="activity-change">
      <span className="activity-dot" aria-hidden="true" />
      <div className="activity-change-text">{who} {text}{action ? <div className="activity-change-action">{action}</div> : null}</div>
      <When at={at} />
    </li>
  );
}

/** The chosen note in full: kind, who and the whole date, then all of it; a recorded call's parts as tabs. */
export function NoteReader({ note, actions, joined, editor, filesOpen = false, found = "", permissions = [], call, tab = "summary", fullCallActions, replying }: {
  note?: Note; actions?: ReactNode;
  /** Who joined a meeting or interview, changeable (its writer, an owner or admin); else just said. */
  joined?: ReactNode;
  /** The note being edited (1.156.0): the form in place of its words. */
  editor?: ReactNode;
  /** The viewer may read documents: a reference check's file opens on CV and files, or downloads. */
  filesOpen?: boolean;
  /** What Activity is searched for (lower case): a fold holding it opens. */
  found?: string;
  /** What the viewer may do: a full call's Summarize (notes:create), and setting up an AI provider. */
  permissions?: readonly Permission[];
  /** A recorded call's salary and full call: shown as tabs beside its notes (CallTabs). */
  call?: CallParts; tab?: CallTab; fullCallActions?: ReactNode;
  /** The replies under it, with the one being written and the one a link opened (NoteReplies). */
  replying?: { draft: string; onDraft: (text: string) => void; linked?: string } }) {
  const replyBox = useRef<HTMLTextAreaElement>(null);
  if (!note) return <article className="activity-reader" aria-label="Note"><p className="muted">Choose a note to read it here.</p></article>;
  // Written up in sections, laid out as a call's summary is: every call, and a reference check.
  const qa = isCall(note) || note.kind === "reference";
  // A call made by someone else, or logged on a later day: its caller and day, from the first line left out below.
  const held = qa ? callHeld(note.body) : null;
  const canReply = !!replying && !editor && permissions.includes("notes:create");
  return (
    <article className="activity-reader" aria-label="Note">
      <header className="activity-reader-head">
        <KindIcon kind={note.kind} />
        <strong className={`activity-kind k-${note.kind}`}>{NOTE_KIND[note.kind]}</strong>
        <OutcomeTag outcome={note.outcome} />
        <NoteBrief key={note.id} note={note} permissions={permissions} still={editor !== undefined} />
        <ImportedTag note={note} />
        <span className="muted">{note.importedFrom ? `brought in by ${note.authorName}` : `by ${held?.by ?? note.authorName}`}</span>
        {note.sensitive && <span className="activity-sensitive">🔒 Sensitive</span>}
        {(canReply || actions) && <span className="activity-reader-actions">
          {canReply && <IconButton label="Reply" tip="Reply under this note" className="to-reply" icon={<ReplyIcon />} onClick={() => { replyBox.current?.focus(); }} />}{actions}
        </span>}
      </header>
      {/* Too long for one line (the reader beside the list, a phone), it breaks between its parts, never inside a date. */}
      <p className="activity-reader-when muted">
        {held ? <>
          <span className="activity-when-part">Call on {fullDay(held.on)}</span>{" · "}
          <span className="activity-when-part">logged by {note.authorName}, <span className="activity-when-part">{fullWhen(note.createdAt)}</span></span>
        </> : fullWhen(note.createdAt)}
        {note.editedAt && <>{" · "}<span className="activity-when-part activity-edited" title={fullWhen(note.editedAt)}>{editedLine(note)}</span></>}
      </p>
      {editor ?? <>
        {joined ?? (note.attendees.length > 0 && <p className="activity-reader-with">{withNames(note.attendees)}</p>)}
        {call ? <CallTabs key={`${note.id}:${tab}`} noteId={note.id} parts={call} start={tab} found={found} permissions={permissions}
          fullCallActions={fullCallActions} summaryLabel={note.kind === "transcript" ? "Full call" : "Summary"} summary={<NoteBody note={note} qa={qa} found={found} permissions={permissions} />} />
          : <NoteBody note={note} qa={qa} found={found} permissions={permissions} />}
        <NoteFile note={note} canOpen={filesOpen} />
      </>}
      {/* While the note itself is changed, one thing to write at a time: the line is back once that is done. */}
      {replying && <NoteReplies key={`replies:${note.id}`} note={note} full={call?.transcript} permissions={permissions} canReply={canReply} box={replyBox} {...replying} />}
    </article>
  );
}

/** A note's own words as read: a call's headings with their points, a long full call folded with its summary below. */
function NoteBody({ note, qa, found, permissions }: { note: Note; qa: boolean; found: string; permissions: readonly Permission[] }) {
  return <>
    {qa ? <CallQA body={note.body} mentions={note.mentions} found={found} fold={isCall(note)} boxed />
      : note.kind === "transcript" && note.body.length > FOLD_AT ? <div className="activity-reader-body"><Folded label="The whole call, as recorded" text={note.body} open={has(note.body, found)} /></div>
        : <p className="pre activity-reader-body"><NoteText body={note.body} mentions={note.mentions} /></p>}
    {/* A full call's summary (1.203.0), below the call, shown without opening it. */}
    {note.kind === "transcript" && note.summary && <CallSummary key={note.id} noteId={note.id} summary={note.summary} permissions={permissions} />}
  </>;
}

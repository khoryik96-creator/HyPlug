// A call written up in the sections a company sets in Settings (a reference
// check, a candidate's update call, a contact's business development or update
// call): spoken or recorded, sorted into the boxes by the AI, saved once as one
// note on the record, then back to the record's own page (useCallSave.ts).
// A candidate's update call also asks for their notice period and salary, and
// is then saved with them in one step (asks, UpdateCallForm.tsx).
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, jobBriefsKey, notesKey } from "../api/keys";
import { AttendeePicker, JOINABLE } from "./AttendeePicker";
import { callNames } from "./dictation/callNames";
import { CallTranscript } from "./dictation/CallTranscript";
import { LEFT_OUT, leavesOut, NOTHING_YET } from "./dictation/callWords";
import { type CallWaits, type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import { addTo, type SortedCall } from "./dictation/sortedCall";
import { CallBox } from "./CallBox";
import { CallItems, type CallAnswers, type CallList, callNote, useCallItems } from "./CallItems";
import { CallSaveTop, SaveWaits, useSaveErrorInView } from "./CallSaveTop";
import { attendeesOf, callPartsOf, noCallParts, readCallDraft, RESTORED, shownAnswers } from "./callDraft";
import { bySection, withSorted } from "./callSorting";
import { useCallOutcome } from "./CallOutcome";
import { ErrorMessage } from "./ErrorMessage";
import { Field } from "./Field";
import { fieldErrors } from "./forms";
import { goneWords, withoutGone } from "./goneSections";
import { mayBeBrief } from "./jobbrief/briefsRead";
import { BriefToggle } from "./jobbrief/JobBriefTag";
import { useHoldPage } from "./keptPages";
import { TYPED } from "./typedHold";
import { newSaveKey } from "./saveKey";
import type { Asked } from "./screeningDraft";
import { useCallDraft } from "./useCallDraft";
import { type Beside, callGoesOn, useCallSave } from "./useCallSave";
import { type Option, useFieldSettings } from "./useFieldSettings";

type Subject = "candidate" | "contact";
/** What of the call is saved with what it asks for the profile. */
type CallSent = Required<Pick<Schemas["ScreeningCallInput"], "saveKey" | "notes" | "sensitive">> & Pick<Schemas["ScreeningCallInput"], "transcript" | "outcome" | "reminders">;

/** What a call asks for the record's profile too, beside its own sections. */
export interface CallAsks {
  asked: Asked;
  /** Typed here, or brought back from a draft: kept with the call's draft. */
  typed: boolean;
  /** There is something of it to save, though nothing was written. */
  toSave: boolean;
  /** The sections a spoken call is sorted into, with its own; the other notes and Salary notes with what it said of them. */
  sections: (items: Option[]) => Option[];
  sorted: (byKey: Map<string, string>, notes: string, other: string) => string;
  payTalk: (byKey: Map<string, string>) => void;
  /** `coming`: what the AI has written of the call so far, by section, while it sorts it. */
  fields: (error: unknown, coming: Map<string, string>) => ReactNode;
  /** Why a save failed (`clear`: once their newer version is loaded). */
  problem: (error: unknown, clear: () => void) => ReactNode;
  /** Saves the call with it, as it stood when Save was pressed; what the profile then says of it. */
  send: (call: CallSent, asked: Asked) => Promise<{ line: string; query?: string }>;
  refresh: () => void;
}

export function CallNoteForm({ subjectType, subjectId, kind, list, label, saveLabel, keptLine, permissions, beside, asks }: {
  subjectType: Subject; subjectId: string;
  kind: Schemas["NoteKind"]; list: CallList;
  /** The form's name ("Reference check"). */
  label: string; saveLabel: string;
  /** The note's line when only a kept call is saved (nothing sorted from it: the AI off). */
  keptLine: string;
  permissions: Permission[];
  /** The other way to record it on the same page (a reference check's file). */
  beside?: Beside | undefined;
  asks?: CallAsks;
}) {
  const queryClient = useQueryClient();
  const items = useCallItems(list);
  const { loaded, failed } = useFieldSettings(); // the company's sections, not the built-in ones shown until they load
  // A whole call is a sensitive note with the salary (or fee) talk in it.
  const canKeep = permissions.includes("notes:create") && permissions.includes("notes.sensitive:read")
    && permissions.includes("candidates.compensation:read");
  // What was typed before the page was reloaded, until it is saved (1.145.0). A candidate's and a contact's update call differ.
  const page = `${subjectType}.${kind}`;
  const dictate = permissions.includes("dictations:create");
  // A client meeting or internal interview: who else joined, credited with it too (1.155.0).
  const joinable = JOINABLE.has(kind);
  // A call with a client's contact: tagged Job brief, the client's jobs can use it (1.308.0).
  const briefable = mayBeBrief(subjectType, kind);
  const [start] = useState(() => {
    const d = readCallDraft(page, subjectId);
    const parts = d && callPartsOf(d, { keep: canKeep, dictate, sensitive: permissions.includes("notes.sensitive:read") });
    const joined = d && joinable ? attendeesOf(d) : [];
    return parts && (!noCallParts(parts) || joined.length > 0 || asks?.typed) ? { ...parts, attendees: joined, jobBrief: briefable && d.jobBrief === true } : null;
  });
  const restored = start !== null;
  const [saveKey] = useState(() => start?.saveKey ?? newSaveKey()); // this call, for every try at saving it
  const [answers, setAnswers] = useState<CallAnswers>(start?.answers ?? {});
  const [other, setOther] = useState(start?.other ?? "");
  const [spoken, setSpoken] = useState(start?.spoken ?? ""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(start?.call ?? null); // a recorded call, once ended
  const waits = useRef<CallWaits | null>(start?.waits ?? null); // its words in the call notes, to sort before saving
  const letGoCall = useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  const [coming, setComing] = useState<SortedCall | null>(null); // what the AI has written of a sort so far: only shown, in the boxes
  const soon = bySection(coming);
  const [sensitive, setSensitive] = useState(start?.sensitive ?? false);
  const [attendees, setAttendees] = useState<string[]>(start?.attendees ?? []);
  const [jobBrief, setJobBrief] = useState(start?.jobBrief ?? false); // the tag alone is no call to save, nor to keep
  // Words brought back in a section HyPlug no longer asks for go to Other notes, once the company's sections are known.
  const gone = goneWords(list, answers, items);
  if (gone && (loaded || failed)) {
    setAnswers(withoutGone(list, answers, items));
    setOther(addTo(other, gone));
  }
  // What was spoken and not sorted yet is kept with the other notes.
  const notes = callNote(items, answers, [spoken.trim(), other.trim(), gone].filter(Boolean).join("\n"));
  const written = notes || (call?.keep ? keptLine : "");
  // How it ended, in one tap (a contact's or candidate's update call, a business development call; 1.195.0): kept through a reload too.
  const ended = useCallOutcome(start?.outcome);
  const parts = { saveKey, answers: shownAnswers(answers, loaded ? items.map((i) => i.key) : null), other, spoken, sensitive, call, waits: null,
    outcome: ended.outcome, remindOn: ended.remindOn };
  const nothingElse = attendees.length === 0 && !asks?.typed;
  const empty = noCallParts(parts) && nothingElse; // a call's words waiting to be sorted are in the call notes (spoken)
  const forget = useCallDraft(page, subjectId, () => {
    const now = { ...parts, waits: waits.current }; // as the call notes told it, just before
    return noCallParts(now) && nothingElse ? null : { ...now, ...(attendees.length > 0 ? { attendees } : {}), ...(jobBrief ? { jobBrief } : {}), ...asks?.asked };
  });
  // Brought back and not saved: the page is kept going elsewhere, as typing is (typedHold.ts).
  const letGoTyped = useHoldPage(restored && !empty ? TYPED : null);
  const body = written || ended.label; // only an outcome tapped: its name is the note
  const sorted = (got: SortedCall) => {
    const byKey = bySection(got);
    setAnswers((a) => withSorted(a, items, byKey));
    if (asks) {
      asks.payTalk(byKey);
      setOther((o) => asks.sorted(byKey, o, got.other));
    } else if (got.other.trim()) setOther((o) => addTo(o, got.other));
  };
  const form = useRef<HTMLFormElement>(null);
  const save = useCallSave({
    form, busy, beside, holds: !empty || busy !== null,
    draft: () => (body || asks?.toSave ? {
      call: {
        saveKey, sensitive, ...(call?.keep ? { transcript: call.text } : {}),
        ...(ended.outcome ? { outcome: ended.outcome } : {}), ...(ended.reminders.length > 0 ? { reminders: ended.reminders } : {}),
      },
      // Saved with what it asks, the server names what was updated, or that the whole call is kept, when nothing was written.
      body: asks ? notes || ended.label : body, asked: asks?.asked, attendees: joinable ? attendees : [], jobBrief, lost: call?.lost,
    } : null),
    send: async ({ call: sent, body: said, asked, attendees: joined, jobBrief: tagged }) => {
      if (asks && asked) return asks.send({ ...sent, notes: said }, asked);
      unwrap(await api.POST("/v1/notes", { body: { ...sent, subjectType, subjectId, kind, body: said, ...(joined.length > 0 ? { attendees: joined } : {}), ...(tagged ? { jobBrief: true } : {}) } }));
      return { line: "" };
    },
    refresh: () => {
      asks?.refresh();
      void queryClient.invalidateQueries({ queryKey: notesKey(subjectType, subjectId) });
      void queryClient.invalidateQueries({ queryKey: activityKey(subjectType, subjectId) });
      if (joinable) void queryClient.invalidateQueries({ queryKey: ["reports"] }); // the dashboards of who joined
      if (briefable) void queryClient.invalidateQueries({ queryKey: jobBriefsKey() }); // a job of the client may be open
    },
    saved: ({ line, query = "" }, { call: sent, lost, jobBrief: tagged }) => {
      forget(); letGoCall(); letGoTyped(); // saved: not brought back, nor kept for
      if (sent.reminders?.length) void queryClient.invalidateQueries({ queryKey: ["tasks"] }); // Call back's reminder
      return {
        record: `#/${subjectType === "candidate" ? "candidates" : "contacts"}/${subjectId}`,
        line: `${label} saved${sent.transcript ? ", with the full call (a sensitive note)" : ""}. It is under Activity${tagged ? ", tagged Job brief" : ""}.${line}`, query, lost,
      };
    },
  });
  const errorAt = useSaveErrorInView(save.error); // a failed save pressed at the top: its reason comes into view
  if (!permissions.includes("notes:create")) return <p className="muted">Your role may not write notes.</p>;
  const out = busy === null && leavesOut(call); // the recorded call is neither sorted nor kept
  const nothing = !body && !asks?.toSave;
  const saveOff = save.off || (nothing && !callGoesOn(busy));
  return (
    <form ref={form} className="panel form-grid" aria-label={label} {...save.form}>
      <CallSaveTop label={saveLabel} tip={save.tip} disabled={saveOff} doing={save.doing}>
        {briefable && <BriefToggle on={jobBrief} onChange={setJobBrief} />}
      </CallSaveTop>
      {restored && !empty && <p className="muted small full" role="status">{RESTORED}</p>}
      {joinable && <AttendeePicker subjectType={subjectType} subjectId={subjectId} value={attendees} onChange={setAttendees} sensitive={sensitive} />}
      {dictate && (
        <CallTranscript value={spoken} onValue={setSpoken} dictate onSorted={sorted} onComing={setComing}
          names={() => callNames(queryClient, { type: subjectType, id: subjectId })}
          sections={asks ? asks.sections(items) : items.map((i) => ({ key: i.key, label: i.label }))}
          call={call} onCall={setCall} canKeep={canKeep} onBusy={setBusy} waits={start?.waits} onWaits={(w) => { waits.current = w; }}
          endNow={save.ending} onEndedNow={save.ended} saving={save.step !== null} />
      )}
      <CallItems list={list} answers={answers} onChange={setAnswers} coming={soon} />
      <div className="full">
        <Field label="Other notes" error={asks && fieldErrors(save.error).notes}>
          <CallBox rows={4} value={other} coming={asks ? asks.sorted(soon, "", coming?.other ?? "") : coming?.other} onValue={setOther} />
        </Field>
      </div>
      {permissions.includes("notes.sensitive:read") && (
        <label className="row full"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
      )}
      {asks?.fields(save.error, soon)}
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <div className="row full">
        <button type="submit" title={save.tip ?? undefined} disabled={saveOff}>{save.doing ?? saveLabel}</button>
        <SaveWaits says={save.waits ?? (out && save.step === null ? (nothing ? NOTHING_YET : LEFT_OUT) : null)} pressed={save.ending} reading={save.reading} />
      </div>
      <div ref={errorAt} className="full">{asks ? asks.problem(save.error, save.clearError) : <ErrorMessage error={save.error} />}</div>
    </form>
  );
}

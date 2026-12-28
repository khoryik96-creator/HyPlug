// The screening call form: notes taken during the call, and what was asked
// (salary and currency, notice period, nationality, work authorization and
// work status), saved to the profile in one step, once, then back to the
// profile (useCallSave.ts). Choices are buttons; the nationality is found by
// typing, your starred countries on top.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { api, type Candidate, type Permission, type Schemas, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { formatDay } from "../labels";
import { type Availability, WORK_STATUS_CHOICES } from "./candidateLook";
import { ChoiceButtons } from "./ChoiceButtons";
import { callNames } from "./dictation/callNames";
import { CallTranscript } from "./dictation/CallTranscript";
import { LEFT_OUT, leavesOut, NOTHING_YET } from "./dictation/callWords";
import { type CallWaits, type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import type { SortedCall } from "./dictation/sortedCall";
import { CallBox } from "./CallBox";
import { CallItems, type CallAnswers, callNote, useCallItems } from "./CallItems";
import { CallSaveTop, SaveWaits, useSaveErrorInView } from "./CallSaveTop";
import { bySection, sortedInto, withOtherTalk, withPayTalk, withSorted } from "./callSorting";
import { useCallOutcome } from "./CallOutcome";
import { type CandidateFormState, toUpdateBody } from "./candidateFormState";
import { Field } from "./Field";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { ScreeningSalary } from "./ScreeningSalary";
import { SALARY_PATHS, salaryProblems, type SalaryFormState, toCompensationBody } from "./salaryFormState";
import type { Base } from "./screeningRebase";
import { SaveError } from "./SaveError";
import { NationalityPick, NoticeButtons, WorkAuthFields } from "./ProfileFields";
import { useHoldPage } from "./keptPages";
import { keepSaved } from "../api/keepSaved";
import { RESTORED, shownAnswers } from "./callDraft";
import { newSaveKey } from "./saveKey";
import { type Asked, noScreeningDraft, restoreScreening, SCREENING_PAGE } from "./screeningDraft";
import { TYPED } from "./typedHold";
import { useCallDraft } from "./useCallDraft";
import { refreshCalled, SALARY_KEPT, sendAsked, useCallProfile } from "./useCallProfile";
import { useCallSave } from "./useCallSave";
import { useFieldSettings } from "./useFieldSettings";

/** Today's date where the recruiter is (YYYY-MM-DD). */
const localToday = () => {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface CallDraft extends Asked {
  notes: string;
  sensitive: boolean;
  salaryShown: boolean;
  lost: number | undefined; // its parts that could not be written down
  transcript: string; // the whole recorded call, kept as its own sensitive note ("" for none)
  outcome?: Schemas["CallOutcome"] | null; // how it ended, on its note (1.195.0)
  reminders?: string[]; // Call back's day
}
/** The request: the profile fields asked, the work status and salary when they changed, and the notes. */
export function screeningBody(
  base: Base, profile: CandidateFormState, salary: SalaryFormState, notes: string, sensitive: boolean, withSalary: boolean,
  availability: Availability | null = base.availability,
): Schemas["ScreeningCallInput"] {
  const p = toUpdateBody(profile, base.version);
  const was = toUpdateBody(base.profile, base.version);
  const body: Schemas["ScreeningCallInput"] = { version: base.version, notes, sensitive };
  // Only what changed, so a field someone else edited meanwhile is not sent back.
  if (!sameBody(p.nationality, was.nationality)) body.nationality = p.nationality;
  if (!sameBody(p.workAuthorization, was.workAuthorization)) body.workAuthorization = p.workAuthorization;
  if (!sameBody(p.noticePeriod, was.noticePeriod)) body.noticePeriod = p.noticePeriod;
  if (availability !== base.availability) body.availability = availability;
  const comp = toCompensationBody(salary, base.salaryVersion);
  if (withSalary && !sameBody(comp, toCompensationBody(base.salary, base.salaryVersion))) body.compensation = comp;
  return body;
}

export function ScreeningForm({ candidate, permissions }: { candidate: Candidate; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const canNote = permissions.includes("notes:create");
  // A whole call is a sensitive note with the salary talk in it.
  const canKeep = canNote && permissions.includes("notes.sensitive:read") && permissions.includes("candidates.compensation:read");
  // What was typed before the page was reloaded, until it is saved (1.145.0).
  const dictate = canNote && permissions.includes("dictations:create");
  const [start] = useState(() => restoreScreening(candidate, { keep: canKeep, dictate, sensitive: canNote && permissions.includes("notes.sensitive:read") }));
  const restored = start !== null;
  const [saveKey] = useState(() => start?.saveKey ?? newSaveKey()); // this call, for every try at saving it
  const { asked, ...set } = useCallProfile(candidate, start);
  const { base, profile, availability: status, salary } = asked;
  const [notes, setNotes] = useState(start?.other ?? ""); // other notes, after the items
  const [answers, setAnswers] = useState<CallAnswers>(start?.answers ?? {});
  const [spoken, setSpoken] = useState(start?.spoken ?? ""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(start?.call ?? null); // a recorded call, once ended
  const waits = useRef<CallWaits | null>(start?.waits ?? null); // its words in the call notes, to sort before saving
  const [coming, setComing] = useState<SortedCall | null>(null); // what the AI has written of a sort so far: only shown, in the boxes
  const soon = bySection(coming);
  const items = useCallItems("screening_call");
  const { loaded } = useFieldSettings(); // the company's sections, not the built-in ones shown until they load
  const [sensitive, setSensitive] = useState(start?.sensitive ?? false);
  // Who made the call and when: always you, today (not changed here).
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const salaryShown = permissions.includes("candidates.compensation:update") && !candidate.restrictedFields.includes("compensation");
  const canStatus = permissions.includes("candidates.status:update");
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  // What was spoken and not sorted yet is kept with the other notes.
  const noteText = callNote(items, answers, [spoken.trim(), notes.trim()].filter(Boolean).join("\n"));
  // How it ended, in one tap (1.195.0), and Call back's day: kept through a reload too.
  const ended = useCallOutcome(start?.outcome);
  const kept = { saveKey, ...asked, answers: shownAnswers(answers, loaded ? items.map((i) => i.key) : null), other: notes, spoken, sensitive, call,
    outcome: canNote ? ended.outcome : null, remindOn: canNote ? ended.remindOn : null };
  const empty = noScreeningDraft({ ...kept, waits: null }); // a call's words waiting to be sorted are in the call notes (spoken)
  const out = busy === null && leavesOut(call); // the recorded call is neither sorted nor kept
  const nothing = out && noScreeningDraft({ ...kept, call: null, waits: null }); // an empty call would be saved, and that one lost
  const forget = useCallDraft(SCREENING_PAGE, candidate.id, () => {
    const d = { ...kept, waits: waits.current }; // as the call notes told it, just before
    return noScreeningDraft(d) ? null : d;
  });
  // Brought back and not saved: the page is kept going elsewhere, as typing is (typedHold.ts).
  useHoldPage(restored && !empty ? TYPED : null);

  const form = useRef<HTMLFormElement>(null);
  const save = useCallSave({
    form, busy, holds: !empty || busy !== null,
    draft: (): CallDraft | null => {
      if (nothing) return null;
      const outcome = canNote ? ended.outcome : null; // only an outcome tapped: its name is the note
      return { ...asked, notes: noteText || (outcome ? ended.label : ""), sensitive, salaryShown,
        transcript: call?.keep ? call.text : "", lost: call?.lost, outcome, reminders: outcome ? ended.reminders : [] };
    },
    send: async (draft: CallDraft) => {
      const problems = draft.salaryShown ? salaryProblems(draft.salary) : {};
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      return sendAsked(candidate.id, draft, async (d) => {
        const body = { saveKey, ...screeningBody(d.base, d.profile, d.salary, d.notes, d.sensitive, d.salaryShown, d.availability) };
        if (d.transcript) body.transcript = d.transcript;
        if (d.outcome) body.outcome = d.outcome;
        if (d.reminders?.length) body.reminders = d.reminders;
        return unwrap(await api.POST("/v1/candidates/{candidateId}/screening-calls", { params: { path: { candidateId: candidate.id } }, body }));
      });
    },
    refresh: () => { refreshCalled(queryClient, candidate.id); },
    saved: ({ res, draft }) => {
      forget(); // saved: not brought back
      // A read of them already on its way would bring their record from before the call, after this one, and
      // undo it (the salary notes shown old): stopped first.
      void keepSaved(queryClient, candidateKey(candidate.id), res.candidate);
      if (draft.reminders?.length) void queryClient.invalidateQueries({ queryKey: ["tasks"] }); // Call back's reminder
      const sent = !!screeningBody(draft.base, draft.profile, draft.salary, "", false, draft.salaryShown).compensation;
      const keptSalary = sent && !res.salaryApplied; // a later call already set it
      const parts = [res.noteId ? "the notes" : "", res.transcriptNoteId ? "the full call (a sensitive note)" : ""].filter(Boolean);
      return {
        record: `#/candidates/${candidate.id}`, lost: draft.lost, query: keptSalary ? SALARY_KEPT : "",
        line: `Screening call saved${parts.length > 0 ? `, with ${parts.join(" and ")}` : ""}. It is under Activity.`
          + (keptSalary ? " A later call already set the salary, so the profile keeps that salary." : ""),
      };
    },
  });
  const errors = fieldErrors(save.error);
  const sorted = (got: SortedCall) => {
    const byKey = bySection(got);
    setAnswers((a) => withSorted(a, items, byKey));
    set.addPayTalk(byKey);
    setNotes((n) => withOtherTalk(n, byKey, got.other));
  };

  const errorAt = useSaveErrorInView(save.error);
  return (
    <form ref={form} className="panel form-grid" aria-label="Screening call" {...save.form}>
      <CallSaveTop label="Save the call" tip={save.tip} disabled={save.off || nothing} doing={save.doing}><h3>Screening call</h3></CallSaveTop>
      <p className="full muted call-who">{formatDay(localToday())} · called by {me.data?.user.name ?? "you"}</p>
      {restored && !empty && <p className="full muted small" role="status">{RESTORED}</p>}
      {canNote && (
        <div className="full">
          {dictate && <CallTranscript value={spoken} onValue={setSpoken} sections={sortedInto(items, salaryShown)} dictate onSorted={sorted} onComing={setComing}
            names={() => callNames(queryClient, { type: "candidate", id: candidate.id })}
            call={call} onCall={setCall} canKeep={canKeep} onBusy={setBusy}
            waits={start?.waits} onWaits={(w) => { waits.current = w; }}
            endNow={save.ending} onEndedNow={save.ended} saving={save.step !== null} />}
          <CallItems list="screening_call" answers={answers} onChange={setAnswers} coming={soon} />
          <Field label="Other notes" error={errors.body ?? errors.notes}>
            <CallBox rows={4} value={notes} coming={withOtherTalk("", soon, coming?.other ?? "")} onValue={setNotes} />
          </Field>
          {permissions.includes("notes.sensitive:read") && (
            <label className="row"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
          )}
        </div>
      )}
      <NoticeButtons form={profile} onChange={set.change} label="Notice period" error={errors["noticePeriod.value"] ?? errors["noticePeriod.unit"]} />
      <NationalityPick form={profile} onChange={set.change} label="Nationality" error={errors.nationality} />
      <WorkAuthFields form={profile} onChange={set.change} label="Work authorization"
        errors={{ status: errors["workAuthorization.status"], basis: errors["workAuthorization.basis"] }} />
      <ChoiceButtons label="Work status" choices={WORK_STATUS_CHOICES} value={status ?? ""} disabled={!canStatus} error={errors.availability}
        onChange={(k) => { set.setStatus((k || null) as Availability | null); }} />
      {salaryShown && <ScreeningSalary key={base.salaryVersion} form={salary} set={set.set} patch={set.patch} errors={errors} coming={withPayTalk("", soon)} />}
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <div className="row full">
        <button type="submit" title={save.tip ?? undefined} disabled={save.off || nothing}>{save.doing ?? "Save the call"}</button>
        <SaveWaits says={save.waits ?? (out && save.step === null ? (nothing ? NOTHING_YET : LEFT_OUT) : null)} pressed={save.ending} reading={save.reading} />
      </div>
      <div ref={errorAt} className="full">
        <SaveError
          error={save.error}
          shown={["body", "notes", "nationality", "noticePeriod.value", "noticePeriod.unit", "workAuthorization.status", "workAuthorization.basis", "availability", ...Object.values(SALARY_PATHS)]}
          reloadLabel="Reload their version (what you typed here is kept)"
          onReload={() => { set.reload(save.clearError); }}
        />
      </div>
    </form>
  );
}

// The screening call form: notes taken during the call, and what was asked
// (salary and currency, notice period, nationality, work authorization and
// work status), saved to the profile in one step. Choices are buttons; the
// nationality is found by typing, your starred countries on top.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, ApiError, type Candidate, type Permission, type Schemas, unwrap } from "../api/client";
import { activityKey, candidateKey, candidatesKey, notesKey, screeningCallsKey } from "../api/keys";
import { formatDay } from "../labels";
import { type Availability, WORK_STATUS_CHOICES } from "./candidateLook";
import { ChoiceButtons } from "./ChoiceButtons";
import { addTo, CallTranscript, END_FIRST, endThen, type SortedCall } from "./dictation/CallTranscript";
import { type CallWaits, type KeptCall, KeptCallBox } from "./dictation/RecordCall";
import { CallItems, type CallAnswers, callNote, useCallItems } from "./CallItems";
import { CallSaveTop, useSaveErrorInView } from "./CallSaveTop";
import { useCallOutcome } from "./CallOutcome";
import { type CandidateFormState, toUpdateBody } from "./candidateFormState";
import { Field } from "./Field";
import { KeepCaretTextarea } from "./KeepCaretTextarea";
import { fieldErrors, FormInvalid, sameBody } from "./forms";
import { ScreeningSalary } from "./ScreeningSalary";
import { SALARY_PATHS, salaryProblems, type SalaryFormState, toCompensationBody } from "./salaryFormState";
import { type Base, baseOf, rebase } from "./screeningRebase";
import { SaveError } from "./SaveError";
import { NationalityPick, NoticeButtons, WorkAuthFields } from "./ProfileFields";
import { useHoldPage } from "./keptPages";
import { keepSaved } from "../api/keepSaved";
import { RESTORED, shownAnswers } from "./callDraft";
import { noScreeningDraft, restoreScreening, SCREENING_PAGE } from "./screeningDraft";
import { TYPED } from "./typedHold";
import { useCallDraft } from "./useCallDraft";
import { useFieldSettings } from "./useFieldSettings";

/** Today's date where the recruiter is (YYYY-MM-DD). */
const localToday = () => {
  const d = new Date();
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

interface CallDraft {
  base: Base;
  profile: CandidateFormState;
  availability: Availability | null;
  salary: SalaryFormState;
  notes: string;
  sensitive: boolean;
  salaryShown: boolean;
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

// The sections a spoken call is sorted into besides the call's items.
const CS = "current_salary";
const ES = "expected_salary";
const NP = "notice_period";

export function ScreeningForm({ candidate, permissions }: { candidate: Candidate; permissions: Permission[] }) {
  const queryClient = useQueryClient();
  const canNote = permissions.includes("notes:create");
  // A whole call is a sensitive note with the salary talk in it.
  const canKeep = canNote && permissions.includes("notes.sensitive:read") && permissions.includes("candidates.compensation:read");
  // What was typed before the page was reloaded, until it is saved (1.145.0).
  const dictate = canNote && permissions.includes("dictations:create");
  const [start] = useState(() => restoreScreening(candidate, { keep: canKeep, dictate, sensitive: canNote && permissions.includes("notes.sensitive:read") }));
  const [restored, setRestored] = useState(start !== null);
  const [base, setBase] = useState(() => start?.base ?? baseOf(candidate));
  const [profile, setProfile] = useState(start?.profile ?? base.profile);
  const [status, setStatus] = useState(start ? start.availability : base.availability); // the work status said on the call
  const [salary, setSalary] = useState(start?.salary ?? base.salary);
  const [notes, setNotes] = useState(start?.other ?? ""); // other notes, after the items
  const [answers, setAnswers] = useState<CallAnswers>(start?.answers ?? {});
  const [spoken, setSpoken] = useState(start?.spoken ?? ""); // the call as spoken, until sorted into the boxes
  const [call, setCall] = useState<KeptCall | null>(start?.call ?? null); // a recorded call, once ended
  const waits = useRef<CallWaits | null>(start?.waits ?? null); // its words in the call notes, to sort before saving
  const items = useCallItems("screening_call");
  const { loaded } = useFieldSettings(); // the company's sections, not the built-in ones shown until they load
  const [sensitive, setSensitive] = useState(start?.sensitive ?? false);
  const [saved, setSaved] = useState<string | null>(null);
  // Who made the call and when: always you, today (not changed here).
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const salaryShown = permissions.includes("candidates.compensation:update") && !candidate.restrictedFields.includes("compensation");
  const canStatus = permissions.includes("candidates.status:update");
  const [busy, setBusy] = useState<string | null>(null); // why there is nothing to save yet (a call recorded or sorted)
  // Save pressed while the call is recorded: End is shown, lit red; once ended, the form saves by itself (1.126.0).
  const [ending, setEnding] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const saveNext = useRef(false);
  useEffect(() => {
    if (saveNext.current && busy === null) { saveNext.current = false; form.current?.requestSubmit(); }
  });
  useHoldPage(call ? "A recorded call is not saved yet" : null); // going elsewhere keeps the page, the call in it
  // What was spoken and not sorted yet is kept with the other notes.
  const noteText = callNote(items, answers, [spoken.trim(), notes.trim()].filter(Boolean).join("\n"));
  // How it ended, in one tap (1.195.0), and Call back's day: kept through a reload too.
  const ended = useCallOutcome({ kind: "screening", text: noteText, initial: start?.outcome ?? null, initialDay: start?.remindOn ?? null });
  const kept = { base, profile, availability: status, salary, answers: shownAnswers(answers, loaded ? items.map((i) => i.key) : null), other: notes, spoken, sensitive, call,
    outcome: canNote ? ended.outcome : null, remindOn: canNote ? ended.remindOn : null };
  const empty = noScreeningDraft({ ...kept, waits: null }); // a call's words waiting to be sorted are in the call notes (spoken)
  const forget = useCallDraft(SCREENING_PAGE, candidate.id, () => {
    const d = { ...kept, waits: waits.current }; // as the call notes told it, just before
    return noScreeningDraft(d) ? null : d;
  });
  // Brought back and not saved: the page is kept going elsewhere, as typing is (typedHold.ts).
  useHoldPage(restored && !empty ? TYPED : null);
  const startFrom = (c: Candidate) => {
    const next = baseOf(c);
    setBase(next);
    setProfile(next.profile);
    setStatus(next.availability);
    setSalary(next.salary);
  };

  const save = useMutation({
    mutationFn: async (draft: CallDraft) => {
      const problems = draft.salaryShown ? salaryProblems(draft.salary) : {};
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      const send = async (d: CallDraft) => {
        const body = screeningBody(d.base, d.profile, d.salary, d.notes, d.sensitive, d.salaryShown, d.availability);
        if (d.transcript) body.transcript = d.transcript;
        if (d.outcome) body.outcome = d.outcome;
        if (d.reminders?.length) body.reminders = d.reminders;
        return { res: unwrap(await api.POST("/v1/candidates/{candidateId}/screening-calls", { params: { path: { candidateId: candidate.id } }, body })), draft: d };
      };
      try {
        return await send(draft);
      } catch (e) {
        // Changed meanwhile (a CV uploaded during the call fills in their current job): saved again over the newer
        // version, all that was typed kept, unless the same field was changed there too (1.145.0).
        if (!(e instanceof ApiError) || e.code !== "CONFLICT_STALE_VERSION") throw e;
        const fresh = unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: candidate.id } } }));
        const next = rebase(draft.base, fresh, draft);
        if (next.clash) throw e;
        return await send({ ...draft, ...next });
      }
    },
    onSuccess: async ({ res, draft }) => {
      forget(); // saved: not brought back
      setRestored(false);
      // A read of them already on its way would bring their record from before the call, after this one, and
      // undo it (the salary notes shown old): stopped first.
      await keepSaved(queryClient, candidateKey(candidate.id), res.candidate);
      void queryClient.invalidateQueries({ queryKey: candidatesKey });
      void queryClient.invalidateQueries({ queryKey: notesKey("candidate", candidate.id) });
      void queryClient.invalidateQueries({ queryKey: activityKey("candidate", candidate.id) });
      void queryClient.invalidateQueries({ queryKey: screeningCallsKey(candidate.id) });
      startFrom(res.candidate);
      setNotes("");
      setSpoken("");
      setCall(null);
      setAnswers({});
      setSensitive(false); // each note is marked on its own
      ended.reset();
      if (draft.reminders?.length) void queryClient.invalidateQueries({ queryKey: ["tasks"] }); // Call back's reminder
      const sent = !!screeningBody(draft.base, draft.profile, draft.salary, "", false, draft.salaryShown).compensation;
      const parts = [res.noteId ? "the notes" : "", res.transcriptNoteId ? "the full call (a sensitive note)" : ""].filter(Boolean);
      setSaved(`Call of ${formatDay(res.call.calledOn)} saved to ${res.candidate.fullName}'s profile${parts.length > 0 ? `, with ${parts.join(" and ")}` : ""}.`
        + (sent && !res.salaryApplied ? " The salary was not changed: a later call already set it (the salary follows the latest call)." : ""));
      window.location.hash = `#/candidates/${candidate.id}${sent && !res.salaryApplied ? "?screeningSalary=kept" : ""}`;
    },
  });
  const errors = fieldErrors(save.error);
  const change = (patch: Partial<CandidateFormState>) => {
    setSaved(null);
    setProfile((f) => ({ ...f, ...patch }));
  };
  const setSalaryField = <K extends keyof SalaryFormState>(key: K, value: SalaryFormState[K]) => {
    setSaved(null);
    setSalary((f) => ({ ...f, [key]: value }));
  };
  // What the spoken call is sorted into: the items, the salaries (when shown here) and the notice period.
  const sections = [
    ...items.map((i) => ({ key: i.key, label: i.label })),
    // Everything about pay goes to Salary notes (1.212.2): CS takes their pay now, ES any other pay talk.
    ...(salaryShown ? [{ key: CS, label: "CS (current salary: pay, allowances, bonus, increments)" },
      { key: ES, label: "ES (expected salary, and any other talk about pay: offers, negotiating, benefits)" }] : []),
    { key: NP, label: "NP (notice period)" },
  ].filter((s, i, all) => all.findIndex((t) => t.key === s.key) === i);
  const sorted = (got: SortedCall) => {
    setSaved(null);
    const byKey = new Map(got.sections.map((s) => [s.key, s.text]));
    setAnswers((a) => {
      const next = { ...a };
      for (const i of items) { const t = byKey.get(i.key); if (t) next[i.key] = addTo(next[i.key], t); }
      return next;
    });
    // Salary talk always goes to Salary notes (1.212.2): the breakdown and the
    // expected salary are left for the recruiter to fill in.
    const pay = ([[CS, "CS"], [ES, "ES"]] as const).flatMap(([key, tag]) => { const t = byKey.get(key)?.trim(); return t ? [`${tag}: ${t}`] : []; });
    if (pay.length) setSalary((f) => ({ ...f, salaryNotes: pay.reduce((all, t) => addTo(all, t), f.salaryNotes ?? "") }));
    const np = byKey.get(NP);
    const extra = [np ? `NP: ${np}` : "", got.other].filter((t) => t.trim() !== "");
    setNotes((n) => extra.reduce((all, t) => addTo(all, t), n));
  };

  const errorAt = useSaveErrorInView(save.error);
  const saveOff = save.isPending || ending || (busy !== null && busy !== END_FIRST);
  const waitNote = ending ? endThen(canKeep) : busy !== END_FIRST && busy;
  return (
    <form ref={form} className="panel form-grid" aria-label="Screening call" onSubmit={(e) => {
      e.preventDefault();
      if (busy === END_FIRST) { setEnding(true); return; } // the call ends first, then saves (1.126.0)
      if (busy) return; // the call's words are not notes until it has ended and been sorted
      const outcome = canNote ? ended.outcome : null; // only an outcome tapped: its name is the note
      save.mutate({ base, profile, availability: status, salary, notes: noteText || (outcome ? ended.label : ""), sensitive, salaryShown,
        transcript: call?.keep ? call.text : "", outcome, reminders: outcome ? ended.reminders : [] });
    }}>
      <CallSaveTop label="Save the call" disabled={saveOff}><h3>Screening call</h3></CallSaveTop>
      <p className="full muted call-who">{formatDay(localToday())} · called by {me.data?.user.name ?? "you"}</p>
      {restored && !empty && <p className="full muted small" role="status">{RESTORED}</p>}
      {canNote && (
        <div className="full">
          {dictate && <CallTranscript value={spoken} onValue={(v) => { setSaved(null); setSpoken(v); }} sections={sections} dictate onSorted={sorted}
            call={call} onCall={(c) => { setSaved(null); setCall(c); }} canKeep={canKeep} onBusy={setBusy}
            waits={start?.waits} onWaits={(w) => { waits.current = w; }}
            endNow={ending} onEndedNow={(ready) => { setEnding(false); saveNext.current = ready; }} />}
          <CallItems list="screening_call" answers={answers} onChange={(a) => { setSaved(null); setAnswers(a); }} />
          <Field label="Other notes" error={errors.body ?? errors.notes}>
            <KeepCaretTextarea rows={4} value={notes}
              onValue={(v) => { setSaved(null); setNotes(v); }} />
          </Field>
          {permissions.includes("notes.sensitive:read") && (
            <label className="row"><input type="checkbox" checked={sensitive} onChange={(e) => { setSensitive(e.target.checked); }} /> Sensitive note (only roles that see sensitive notes)</label>
          )}
        </div>
      )}
      <NoticeButtons form={profile} onChange={change} label="Notice period" error={errors["noticePeriod.value"] ?? errors["noticePeriod.unit"]} />
      <NationalityPick form={profile} onChange={change} label="Nationality" error={errors.nationality} />
      <WorkAuthFields form={profile} onChange={change} label="Work authorization"
        errors={{ status: errors["workAuthorization.status"], basis: errors["workAuthorization.basis"] }} />
      <ChoiceButtons label="Work status" choices={WORK_STATUS_CHOICES} value={status ?? ""} disabled={!canStatus} error={errors.availability}
        onChange={(k) => { setSaved(null); setStatus((k || null) as Availability | null); }} />
      {salaryShown && <ScreeningSalary key={base.salaryVersion} form={salary} set={setSalaryField} patch={(value) => { setSaved(null); setSalary((f) => ({ ...f, ...value })); }} errors={errors} />}
      {call && <KeptCallBox call={call} onCall={setCall} canKeep={canKeep} />}
      <div className="row full">
        <button type="submit" disabled={saveOff}>Save the call</button>
        {ending ? <span className="muted small" role="status">{waitNote}</span>
          : waitNote && <span className="muted small">{waitNote}</span>}
        {saved && <span role="status" className="muted">{saved}</span>}
      </div>
      <div ref={errorAt} className="full">
        <SaveError
          error={save.error}
          shown={["body", "notes", "nationality", "noticePeriod.value", "noticePeriod.unit", "workAuthorization.status", "workAuthorization.basis", "availability", ...Object.values(SALARY_PATHS)]}
          reloadLabel="Reload their version (what you typed here is kept)"
          onReload={() => {
            // Someone saved first: start again from their version, keeping all that was typed here.
            void queryClient.invalidateQueries({ queryKey: candidateKey(candidate.id) }).then(() => {
              const fresh = queryClient.getQueryData<Candidate>(candidateKey(candidate.id));
              if (fresh) {
                const next = rebase(base, fresh, { profile, availability: status, salary });
                setBase(next.base);
                setProfile(next.profile);
                setStatus(next.availability);
                setSalary(next.salary);
              }
              save.reset();
            });
          }}
        />
      </div>
    </form>
  );
}

// A candidate's update call by someone who may change candidates (1.257.0):
// the call written up in its sections (CallNoteForm.tsx), with the screening
// call's notice buttons and salary part, filled in with what the profile has.
// Saved in one step, once; only what was changed on the call goes on the
// profile (updateCall.ts).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Candidate, type Permission, type Schemas, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { keepSaved } from "../api/keepSaved";
import { type CallAsks, CallNoteForm } from "./CallNoteForm";
import { readCallDraft } from "./callDraft";
import { sortedInto, withOtherTalk, withPayTalk } from "./callSorting";
import { fieldErrors, FormInvalid } from "./forms";
import { NoticeButtons } from "./ProfileFields";
import { SALARY_PATHS } from "./salaryFormState";
import { SaveError } from "./SaveError";
import { askedOf, overNow } from "./screeningDraft";
import { ScreeningSalary } from "./ScreeningSalary";
import { changedOnCall, leftEmpty, problemsOnCall, saidOver, typedOnCall, UPDATE_PAGE, updatedLine } from "./updateCall";
import { refreshCalled, SALARY_KEPT, sendAsked, useCallProfile } from "./useCallProfile";
import { noticeKey, useFieldSettings } from "./useFieldSettings";

/** Where the salary is given on an update call: who may see it and change it (each part goes over the rest of it). */
const salaryOn = (candidate: Candidate, permissions: Permission[]) => permissions.includes("candidates.compensation:update")
  && permissions.includes("candidates.compensation:read") && !candidate.restrictedFields.includes("compensation");

/** What the profile is asked on the call, for the form it is written up in. */
function useUpdateAsks(candidate: Candidate, permissions: Permission[]): CallAsks {
  const queryClient = useQueryClient();
  const fs = useFieldSettings();
  const salaryShown = salaryOn(candidate, permissions);
  const [start] = useState(() => {
    const d = readCallDraft(UPDATE_PAGE, candidate.id);
    const kept = d && askedOf(d); // null too for a draft written before the call asked these
    if (!kept) return null;
    // A salary typed before the role stopped seeing it is not brought back unseen.
    return overNow(salaryShown ? kept : { ...kept, salary: kept.base.salary }, candidate, saidOver);
  });
  // Opened from the copy of them the browser had, the form follows what the server then says they have, until Save is
  // pressed: a save tried again is the same call (its first try, whose answer was lost, may have changed them).
  const [tried, setTried] = useState(false);
  const { asked, reloads, ...set } = useCallProfile(candidate, start, saidOver, !tried);
  const left = leftEmpty(asked, fs.label("notice_period", noticeKey(asked.base.profile.noticeValue, asked.base.profile.noticeUnit)));
  const changed = changedOnCall(asked, salaryShown);
  return {
    asked,
    typed: typedOnCall(asked),
    toSave: !!changed.noticePeriod || !!changed.compensation || Object.keys(problemsOnCall(asked, salaryShown)).length > 0,
    sections: (items) => sortedInto(items, salaryShown),
    sorted: (byKey, notes, other) => withOtherTalk(notes, byKey, other),
    payTalk: (byKey) => { if (salaryShown) set.addPayTalk(byKey); },
    fields: (error, coming) => {
      const errors = fieldErrors(error);
      return <>
        <NoticeButtons form={asked.profile} onChange={set.change} label="Notice period" hint={left.notice} error={errors["noticePeriod.value"] ?? errors["noticePeriod.unit"]} />
        {salaryShown && <ScreeningSalary key={reloads} form={asked.salary} was={asked.base.salary} set={set.set} patch={set.patch} errors={errors} left={left} coming={withPayTalk("", coming)} />}
      </>;
    },
    problem: (error, clear) => (
      <SaveError error={error} shown={["notes", "noticePeriod.value", "noticePeriod.unit", ...(salaryShown ? Object.values(SALARY_PATHS) : [])]}
        reloadLabel="Reload their version (what you typed here is kept)" onReload={() => { set.reload(clear); }} />
    ),
    send: async (call, as) => {
      const problems = problemsOnCall(as, salaryShown);
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      setTried(true);
      const { res, draft } = await sendAsked(candidate.id, as, async (d) => {
        const body: Schemas["ScreeningCallInput"] = { kind: "update_call", version: d.base.version, ...call, ...changedOnCall(d, salaryShown) };
        return unwrap(await api.POST("/v1/candidates/{candidateId}/screening-calls", { params: { path: { candidateId: candidate.id } }, body }));
      }, saidOver);
      // A read of them already on its way would bring their record from before the call: stopped first.
      void keepSaved(queryClient, candidateKey(candidate.id), res.candidate);
      const sent = changedOnCall(draft, salaryShown);
      return sent.compensation && !res.salaryApplied ? { line: "", query: SALARY_KEPT } : { line: updatedLine(sent) }; // a later call already set the salary
    },
    refresh: () => { refreshCalled(queryClient, candidate.id); },
  };
}

export function UpdateCallForm({ candidate, permissions, label, saveLabel, keptLine }: {
  candidate: Candidate; permissions: Permission[]; label: string; saveLabel: string; keptLine: string;
}) {
  const asks = useUpdateAsks(candidate, permissions);
  return <CallNoteForm subjectType="candidate" subjectId={candidate.id} kind="update_call" list="candidate_update_call"
    label={label} saveLabel={saveLabel} keptLine={keptLine} permissions={permissions} asks={asks} />;
}

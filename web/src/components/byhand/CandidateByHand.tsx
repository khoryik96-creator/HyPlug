// A candidate typed in by hand, for when LinkedIn could not give their
// profile (the import box, or the companion's side panel by its address): the
// few things known at first, with the LinkedIn link in it already, and what
// Settings makes mandatory. A CV is dropped on their page later. It is the way
// on when LinkedIn fails, so nothing on a page opens it otherwise.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Fragment, useState } from "react";

import { api, ApiError, type Candidate, unwrap } from "../../api/client";
import { candidateKey, candidatesKey } from "../../api/keys";
import { keepSaved } from "../../api/keepSaved";
import { useCandidateFields } from "../candidateFields";
import { type CandidateFormState, candidateProblems, emptyCandidateForm, FIELD_PATHS, SHOWN_FIELDS, toCreateBody } from "../candidateFormState";
import { fieldErrors, FormInvalid } from "../forms";
import { QuickAddDialog } from "../QuickAddDialog";
import { notAllowed } from "../refused";
import { SaveError } from "../SaveError";
import { useCan } from "../useCan";
import { nameFromProfile } from "./profileName";
import "./candidateByHand.css";

/** The boxes shown only when Settings makes them mandatory, beside those always here. */
const EXTRA = [["nationality", "nationality"], ["residenceCountry", "residence"], ["workAuthorization", "workAuthorization"],
  ["noticePeriod", "notice"], ["industry", "industry"]] as const;

const SAME: Record<string, string> = {
  CANDIDATE_DUPLICATE_EMAIL: "email", CANDIDATE_DUPLICATE_LINKEDIN: "LinkedIn profile", CANDIDATE_DUPLICATE_PHONE: "phone number",
};

/** The candidate already in HyPlug a save was refused for, when they may be named. */
function alreadyHere(error: unknown): { id: string; name: string; owner: string; same: string } | null {
  const same = error instanceof ApiError ? SAME[error.code] : undefined;
  if (!(error instanceof ApiError) || !same || typeof error.details.existingCandidateId !== "string") return null;
  const word = (v: unknown) => (typeof v === "string" ? v : "");
  return { id: error.details.existingCandidateId, name: word(error.details.existingCandidateName) || "Someone", owner: word(error.details.existingOwnerName), same };
}

/** linkedin: their profile's page (profilePage), or "" for none. onAdded: the candidate saved. */
export function CandidateByHand({ linkedin, onClose, onAdded }: { linkedin: string; onClose: () => void; onAdded: (candidate: Candidate) => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(() => emptyCandidateForm(linkedin ? { ...nameFromProfile(linkedin), linkedinUrl: linkedin, source: "linkedin" } : {}));
  const change = (patch: Partial<CandidateFormState>) => { setForm((f) => ({ ...f, ...patch })); };
  const [asked, setAsked] = useState<string[]>([]); // named by a save: a role that may not read Settings has no other way to know
  const save = useMutation({
    mutationFn: async () => {
      const problems = { ...candidateProblems(form), ...(form.firstName.trim() ? {} : { [FIELD_PATHS.firstName]: "Type their first name." }) };
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      const saved = unwrap(await api.POST("/v1/candidates", { body: toCreateBody(form) }));
      return "candidate" in saved ? saved.candidate : saved; // never joined here (joinExisting): someone already in HyPlug is named instead
    },
    onSuccess: (candidate) => {
      void keepSaved(queryClient, candidateKey(candidate.id), candidate);
      void queryClient.invalidateQueries({ queryKey: candidatesKey });
      onAdded(candidate);
    },
    onError: (error) => { setAsked((fields) => [...fields, ...Object.keys(fieldErrors(error))]); },
  });
  const boxes = useCandidateFields(form, change, save.error);
  const here = alreadyHere(save.error);
  return (
    <form className="panel form-grid candidate-by-hand" aria-label="Add a candidate by hand" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
      <p className="muted small full">Fill in what you know. You can drop their CV on their page later, and it fills in the rest.</p>
      {boxes.firstName()}
      {boxes.lastName()}
      <div className="full">{boxes.linkedin()}</div>
      {boxes.email()}
      {boxes.phone()}
      {boxes.currentTitle()}
      {boxes.currentCompany()}
      {boxes.location()}
      {EXTRA.filter(([field]) => boxes.fs.mandatory("candidate", field) || asked.includes(field)).map(([field, box]) => <Fragment key={field}>{boxes[box]()}</Fragment>)}
      {boxes.source()}
      <div className="row full">
        <button type="submit" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add candidate"}</button>
        <button type="button" className="link" onClick={onClose}>Cancel</button>
      </div>
      {here ? (
        <div className="full dup-ask" role="alert">
          <p>
            <strong>{here.name}</strong>{here.owner && ` (owned by ${here.owner})`} is in HyPlug already, with the same {here.same}.{" "}
            <a href={`#/candidates/${here.id}`} target="_blank" rel="noreferrer">Open {here.name} ↗</a>
          </p>
        </div>
      ) : <SaveError error={save.error} shown={SHOWN_FIELDS} onReload={onClose} />}
    </form>
  );
}

/** The form above the page; a role that may not add candidates is told who can allow it. */
export function CandidateByHandDialog(props: { linkedin: string; onClose: () => void; onAdded: (candidate: Candidate) => void }) {
  const can = useCan("candidates:create");
  return (
    <QuickAddDialog title="Add a candidate by hand" onClose={props.onClose}>
      {can ? <CandidateByHand {...props} /> : (
        <>
          <p>{notAllowed("candidates:create")}</p>
          <button type="button" className="doc-btn" onClick={props.onClose}>Close</button>
        </>
      )}
    </QuickAddDialog>
  );
}

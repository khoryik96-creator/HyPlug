import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Candidate, unwrap } from "../api/client";
import { candidateKey, candidatesKey } from "../api/keys";
import { useCandidateFields } from "./candidateFields";
import {
  type CandidateFormState,
  candidateProblems,
  EDIT_FIELDS,
  formFromCandidate,
  rebased,
  toEditBody,
} from "./candidateFormState";
import { FormInvalid, sameBody } from "./forms";
import { DuplicateEmail } from "./DuplicateEmail";
import { SaveError } from "./SaveError";
import { keepSaved } from "../api/keepSaved";
import { phoneBox } from "../phonePlus";
import "./editProfile.css";

/**
 * Edit a candidate's profile: who they are, how to reach them and their job now.
 * Their industries, specialization, IT skills, certifications, tags and source
 * are changed in place on the Details tab (ProfileQuickEdit), salary separately
 * (its own permission).
 * canMerge: an email another candidate has offers to merge this one into them.
 */
export function CandidateForm({ candidate, onDone, canMerge = false, filling = false }: { candidate: Candidate; onDone: () => void; canMerge?: boolean;
  /** The AI is reading a CV into this profile now (1.176.2): a save would be refused once it saves, so Save waits. */
  filling?: boolean }) {
  const queryClient = useQueryClient();
  // What the user started from. Saving sends this version even if the page
  // refreshes in the meantime, so a newer change by someone else comes back as
  // a conflict instead of being silently overwritten.
  const [opened] = useState(() => ({ id: candidate.id, version: candidate.version, form: formFromCandidate(candidate) }));
  const [form, setForm] = useState(opened.form);
  const save = useMutation({
    mutationFn: async () => {
      const problems = candidateProblems(form);
      if (Object.keys(problems).length > 0) throw new FormInvalid(problems);
      const body = toEditBody(form, opened.version);
      if (sameBody(body, toEditBody(opened.form, opened.version))) return null; // nothing changed
      const patch = async (b: typeof body) => unwrap(await api.PATCH("/v1/candidates/{candidateId}", { params: { path: { candidateId: opened.id } }, body: b }));
      try {
        return await patch(body);
      } catch (err) {
        // Changed meanwhile (a CV read into the profile, say): when only other fields were, save over it, keeping both.
        if (!(err instanceof ApiError) || err.code !== "CONFLICT_STALE_VERSION") throw err;
        const latest = await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: opened.id } } })
          .then(unwrap).catch(() => null); // not read: the conflict as it was
        if (!latest) throw err;
        const both = rebased(form, opened.form, formFromCandidate(latest));
        if (!both) throw err;
        return await patch(toEditBody(both, latest.version));
      }
    },
    onSuccess: (updated) => {
      if (updated) {
        void keepSaved(queryClient, candidateKey(opened.id), updated);
        void queryClient.invalidateQueries({ queryKey: candidatesKey });
      }
      onDone();
    },
  });
  const change = (patch: Partial<CandidateFormState>) => { setForm((f) => ({ ...f, ...patch })); };
  const boxes = useCandidateFields(form, change, save.error);

  return (
    <form
      className="panel form-grid"
      aria-label="Edit profile"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="full edit-profile">
        <div className={form.waStatus === "" ? "form-grid edit-boxes" : "form-grid edit-boxes with-note"}>
          {boxes.firstName()}
          {boxes.lastName()}
          {boxes.email()}
          {boxes.text("altEmail", "Alternate email", { inputMode: "email", autoComplete: "off", spellCheck: false })}
          {boxes.phone()}
          {boxes.text("altPhone", "Alternate phone", { placeholder: "A second number", ...phoneBox((altPhone) => { change({ altPhone }); }) })}
          <div className="edit-linkedin">{boxes.linkedin()}</div>
          {boxes.nationality()}
          {boxes.residence()}
          {boxes.workAuthorization()}
          {boxes.notice()}
          {boxes.currentTitle()}
          {boxes.currentCompany()}
          {boxes.location()}
        </div>
      </div>

      {filling && <p className="full muted" role="status">The AI is reading a CV into this profile now: cancel, and edit again once it is done.</p>}
      <div className="row full">
        <button type="submit" disabled={save.isPending || filling}>Save</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <SaveError
        error={save.error}
        shown={EDIT_FIELDS}
        onReload={() => { void queryClient.invalidateQueries({ queryKey: candidateKey(opened.id) }); onDone(); }}
      />
      <div className="full"><DuplicateEmail error={save.error} merge={canMerge ? { id: candidate.id, name: candidate.fullName } : undefined} /></div>
    </form>
  );
}

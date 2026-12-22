import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Candidate, unwrap } from "../api/client";
import { candidateKey, candidatesKey } from "../api/keys";
import { useCandidateFields } from "./candidateFields";
import {
  type CandidateFormState,
  candidateProblems,
  FIELD_PATHS,
  formFromCandidate,
  rebased,
  toUpdateBody,
} from "./candidateFormState";
import { Field } from "./Field";
import { LabelInput } from "./LabelInput";
import { ListPicker } from "./ListPicker";
import { FavDropdown } from "./FavDropdown";
import { useUsedValues } from "./useUsedValues";
import { FormInvalid, sameBody } from "./forms";
import { DuplicateEmail } from "./DuplicateEmail";
import { SaveError } from "./SaveError";
import { keepSaved } from "../api/keepSaved";
import { phoneBox } from "../phonePlus";

/** Edit a candidate's profile. Salary is edited separately (its own permission). */
/** canMerge: an email another candidate has offers to merge this one into them. */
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
      const body = toUpdateBody(form, opened.version);
      if (sameBody(body, toUpdateBody(opened.form, opened.version))) return null; // nothing changed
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
        return await patch(toUpdateBody(both, latest.version));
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
  const used = useUsedValues();
  const change = (patch: Partial<CandidateFormState>) => { setForm((f) => ({ ...f, ...patch })); };
  const set = <K extends keyof CandidateFormState>(key: K, value: CandidateFormState[K]) => { change({ [key]: value }); };
  const boxes = useCandidateFields(form, change, save.error);
  const { fs, favs, errorFor, text } = boxes;

  return (
    <form
      className="panel form-grid"
      aria-label="Edit profile"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      {boxes.firstName()}
      {boxes.lastName()}
      {boxes.email()}
      {text("altEmail", "Alternate email", { inputMode: "email", autoComplete: "off", spellCheck: false })}
      {boxes.phone()}
      {text("altPhone", "Alternate phone", { placeholder: "A second number", ...phoneBox((v) => { set("altPhone", v); }) })}
      {boxes.linkedin()}
      {boxes.nationality()}

      {boxes.residence()}
      {boxes.workAuthorization()}

      {boxes.notice()}
      {boxes.industry(candidate, form.currentCompany !== opened.form.currentCompany || form.currentTitle !== opened.form.currentTitle)}
      <Field label="Specialization" error={errorFor("specialization")}>
        <FavDropdown text={form.specialization || "—"} clear="—" noun="specializations" fav={favs.of("specialization")}
          choices={fs.options("specialization", form.specialization || null).map((o) => ({ value: o.key, label: o.label }))}
          onPick={(v) => { set("specialization", v); }} />
      </Field>
      {boxes.currentTitle()}
      {boxes.currentCompany()}
      {boxes.location()}
      {boxes.source()}

      <div className="full">
        <Field label="IT skills" error={errorFor("skills")}>
          <ListPicker value={form.skills} onChange={(v) => { set("skills", v); }} options={fs.options("it_skill").map((o) => o.label)}
            addLabel="Add an IT skill…" noun="IT skills" fav={favs.of("itSkill")} />
        </Field>
      </div>
      <div className="full">
        <Field label="Professional certifications" error={errorFor("certifications")}>
          <ListPicker value={form.certifications} onChange={(v) => { set("certifications", v); }}
            options={fs.options("certification").map((o) => o.label)} addLabel="Add a certification…" noun="certifications" fav={favs.of("certification")} />
        </Field>
      </div>
      <div className="full">
        <Field label="Tags" error={errorFor("tags")}>
          <LabelInput value={form.tags} onChange={(v) => { set("tags", v); }} suggestions={used.tags} placeholder="Add a tag" />
        </Field>
      </div>

      {filling && <p className="full muted" role="status">The AI is reading a CV into this profile now: cancel, and edit again once it is done.</p>}
      <div className="row full">
        <button type="submit" disabled={save.isPending || filling}>Save</button>
        <button type="button" className="link" onClick={onDone}>Cancel</button>
      </div>
      <SaveError
        error={save.error}
        shown={Object.values(FIELD_PATHS)}
        onReload={() => { void queryClient.invalidateQueries({ queryKey: candidateKey(opened.id) }); onDone(); }}
      />
      <div className="full"><DuplicateEmail error={save.error} merge={canMerge ? { id: candidate.id, name: candidate.fullName } : undefined} /></div>
    </form>
  );
}

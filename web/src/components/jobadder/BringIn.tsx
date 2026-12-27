// Bring into HyPlug (1.196.0), on an archive person's page: through the one
// duplicate check, they become a candidate, or join the candidate they
// already are (only empty fields are filled; nothing they have is changed),
// with their notes as notes, their résumés as CVs, and on the jobs they were
// on (those live here). Their record stays
// here, read-only, linked to the candidate.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidatesKey, jobadderKey } from "../../api/keys";
import { fieldName } from "../activityText";
import { ErrorMessage } from "../ErrorMessage";
import { archiveDay } from "./jobadder";

const BY: Record<string, string> = { email: "email", linkedin: "LinkedIn profile", phone: "phone and name" };
const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** What bringing them in did, in words. */
export function broughtText(b: Schemas["JobadderBrought"]): string {
  const how = b.joined
    ? `They were in HyPlug already (the same ${BY[b.by ?? ""] ?? "details"}): joined to that candidate${b.filled.length > 0 ? `, filling in ${b.filled.map(fieldName).join(", ")}` : ", nothing they have changed"}.`
    : "Added as a new candidate.";
  const kept = [count(b.notesAdded, "note", "notes"), count(b.filesAdded, "CV", "CVs")].join(" and ");
  const left = b.filesLeft > 0 ? ` ${count(b.filesLeft, "file stays", "files stay")} on this page.` : "";
  const also = b.alsoBrought > 0 ? ` Their ${count(b.alsoBrought, "other JobAdder record", "other JobAdder records")} came in with them, as the same candidate.` : "";
  const jobs = b.applications > 0 ? ` They are on ${count(b.applications, "job", "jobs")} here, at the step they reached in JobAdder.` : "";
  return `${how} ${kept} brought in.${left}${also}${jobs}`;
}

/**
 * Bring into HyPlug, or who they are in HyPlug once brought in. What bringing them in did stays said
 * after the page reloads them as brought in (it is kept here, not in the page's data). name is who they
 * are in HyPlug: their CV's name when the CV check fixed JobAdder's (1.206.0).
 */
export function BringIn({ person, canBring, name = person.fullName }: { person: Schemas["JobadderPerson"]; canBring: boolean; name?: string }) {
  const { id: personId } = person;
  const client = useQueryClient();
  const bring = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/jobadder/people/{personId}/bring", { params: { path: { personId } } })),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: jobadderKey });
      await client.invalidateQueries({ queryKey: candidatesKey });
    },
    // Someone else brought them in meanwhile: the page shows who they are now.
    onError: () => client.invalidateQueries({ queryKey: jobadderKey }),
  });
  if (bring.data) {
    return (
      <p role="status" className="panel">
        {broughtText(bring.data)} <a href={`#/candidates/${bring.data.candidateId}`}>Open {name} in HyPlug</a>
      </p>
    );
  }
  if (person.candidateId) {
    return (
      <p className="panel" role="status">
        Brought into HyPlug{person.broughtAt ? ` on ${archiveDay(person.broughtAt)}` : ""}. <a href={`#/candidates/${person.candidateId}`}>Open {name} in HyPlug</a>
      </p>
    );
  }
  if (!canBring) return null;
  return (
    <div className="panel archive-bring">
      <div className="row spread">
        <span className="muted small">Makes them a candidate, or joins the one they already are (only empty fields are filled), with their details, notes and CVs, and puts them on the jobs they were on. No paid AI is used.</span>
        <button type="button" className="primary" disabled={bring.isPending} onClick={() => { bring.mutate(); }}>
          {bring.isPending ? "Bringing in…" : "Bring into HyPlug"}
        </button>
      </div>
      {bring.error && <ErrorMessage error={bring.error} />}
    </div>
  );
}

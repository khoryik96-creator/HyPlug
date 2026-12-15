// On an archive person's page (1.206.0): what reading their newest résumé
// found, each field JobAdder's beside their CV's, and what Bring into HyPlug
// uses. Owners and admins accept or skip here too while they are in the
// archive (the archive's CV check page has them all).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { jobadderKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { archiveDay } from "./jobadder";
import { byField, CV_CHECK_HREF, type CvFix, decideCvFixes, fieldLabel, personCvCheckQuery, REASONS } from "./cvCheck";

/** What happens with a field, in words. */
export function fixState(f: CvFix, brought: boolean): string {
  if (f.kind === "conflict") {
    if (f.state === "pending") return "Doesn't match: check before bringing in";
    return f.state === "accepted" ? (brought ? "The CV's was used" : "The CV's will be used") : "JobAdder's kept";
  }
  if (f.state === "skipped") return "JobAdder's kept";
  return brought ? "Fixed from the CV" : "Will be fixed from the CV";
}

export function CvCheckPanel({ personId, brought, canManage }: { personId: string; brought: boolean; canManage: boolean }) {
  const client = useQueryClient();
  const check = useQuery(personCvCheckQuery(personId));
  const decide = useMutation({
    mutationFn: ({ f, accept }: { f: CvFix; accept: boolean }) =>
      decideCvFixes({ field: f.field, kind: f.kind, state: f.state, accept, personIds: [personId] }),
    // The archive's list and pages too: who someone is in HyPlug goes by what their CV fixed (1.206.2).
    onSuccess: () => client.invalidateQueries({ queryKey: jobadderKey }),
  });
  const c = check.data;
  const link = canManage ? <> <a href={CV_CHECK_HREF}>Archive CV check</a></> : null;
  let status = "";
  if (c) {
    const file = c.fileName ? ` (${c.fileName})` : "";
    status = {
      not_read: "Their résumé has not been read yet.",
      extracting: `Their résumé${file} is being read.`,
      reading: `Their résumé${file} is being read.`,
      failed: `Their résumé${file} could not be read${c.error ? `: ${c.error}` : "."}`,
      read: `Read from their résumé${file}${c.readAt ? ` on ${archiveDay(c.readAt)}` : ""}.`,
    }[c.status];
  }
  const open = canManage && !brought;
  return (
    <section className="panel" aria-label="From their CV">
      <h3>From their CV</h3>
      {check.error && <ErrorMessage error={check.error} />}
      {c && <p className="muted small">{status}{link}</p>}
      {c?.status === "read" && c.fixes.length === 0 && <p>Their CV agrees with JobAdder.</p>}
      {c && c.fixes.length > 0 && (
        <table className="cv-check-table">
          <thead><tr><th /><th>JobAdder</th><th>Their CV</th><th /><th /></tr></thead>
          <tbody>
            {[...c.fixes].sort(byField).map((f) => {
              const used = f.state === "accepted";
              return (
                <tr key={f.field}>
                  <th scope="row">{fieldLabel(f.field)}</th>
                  <td className={used ? "cv-check-old" : undefined}>{f.jobadderValue ?? "—"}</td>
                  <td className={used ? "cv-check-new" : "cv-check-old"} title={REASONS[f.reason]}>{f.cvValue}</td>
                  <td className="small"><span className={`badge ${f.kind === "conflict" && f.state === "pending" ? "invalid" : used ? "valid" : "unknown"}`}>{fixState(f, brought)}</span></td>
                  <td className="cv-check-actions">
                    {open && !used && <button type="button" className="small" disabled={decide.isPending} onClick={() => { decide.mutate({ f, accept: true }); }}>Accept</button>}
                    {open && (used || f.state === "pending") && (
                      <button type="button" className="small" disabled={decide.isPending} onClick={() => { decide.mutate({ f, accept: false }); }}>{used ? "Undo" : "Skip"}</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {decide.error && <ErrorMessage error={decide.error} />}
    </section>
  );
}

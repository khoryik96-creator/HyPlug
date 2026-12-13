import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Candidate, type Schemas, unwrap } from "../api/client";
import { candidateKey } from "../api/keys";
import { keepSaved } from "../api/keepSaved";
import { ErrorMessage } from "./ErrorMessage";

type Field = Schemas["CvSuggestionField"];

const LABEL: Record<Field, string> = {
  currentTitle: "Current title", currentCompany: "Current company", industry: "Industry", location: "Location", phone: "Phone",
};

/**
 * What a CV read since says against values a person set (a CV never
 * replaces a person's value): "CV says X · you set Y", with Keep mine and
 * Use the CV's. On the candidate's Details tab and in a CV's review.
 */
/** onAnswered: the candidate as an answer left them (Review details saves its ticked details on top of it). */
export function CvFieldSuggestions({ candidate, canEdit, onAnswered }: { candidate: Candidate; canEdit: boolean; onAnswered?: (saved: Candidate) => void }) {
  const queryClient = useQueryClient();
  const answer = useMutation({
    mutationFn: async ({ field, choice }: { field: Field; choice: "keep" | "use" }) =>
      unwrap(await api.POST("/v1/candidates/{candidateId}/cv-suggestions/{field}", {
        params: { path: { candidateId: candidate.id, field } }, body: { choice },
      })),
    onSuccess: (saved) => {
      onAnswered?.(saved);
      return keepSaved(queryClient, candidateKey(saved.id), saved);
    },
    // Answered elsewhere already (another tab, a colleague): show what is there now.
    onError: () => queryClient.invalidateQueries({ queryKey: candidateKey(candidate.id) }),
  });
  const list = candidate.cvSuggestions ?? [];
  if (list.length === 0) return null;
  return (
    <section className="panel cv-says" aria-label="The CV says otherwise">
      <h4>The CV says otherwise</h4>
      <p className="muted small">A CV read since says something different. The profile keeps your value until you choose.</p>
      <ul>
        {list.map((s) => (
          <li key={s.field} className="cv-says-row">
            <span className="cv-says-name">{LABEL[s.field]}</span>
            <span className="cv-says-values">CV says <strong>{s.value}</strong> · you set <strong>{candidate[s.field] ?? "nothing"}</strong></span>
            {canEdit && <span className="row cv-says-buttons">
              <button type="button" className="doc-btn" disabled={answer.isPending}
                onClick={() => { answer.mutate({ field: s.field, choice: "keep" }); }}>Keep mine</button>
              <button type="button" className="doc-btn primary" disabled={answer.isPending}
                onClick={() => { answer.mutate({ field: s.field, choice: "use" }); }}>Use the CV&apos;s</button>
            </span>}
          </li>
        ))}
      </ul>
      <ErrorMessage error={answer.error} />
    </section>
  );
}

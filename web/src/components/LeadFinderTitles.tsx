// Lead finder › Suggest titles with AI: the company's AI reads the CV's job
// titles, skills and years (never the candidate's name, contacts, employers
// or pay) and suggests the titles employers put on ads for them. Those
// ticked are searched too. An "ai" queue job: this asks, then follows it.
import { useMutation, useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { AiError } from "./AiError";
import { sentence } from "./AiNotice";
import { ErrorMessage } from "./ErrorMessage";

type Suggestion = Schemas["LeadTitleSuggestion"];
const asking = (s: Suggestion | undefined) => s?.status === "asking";

export function LeadFinderTitles({ candidateId, documentId, targetRole, countries, value, onChange }: {
  candidateId: string; documentId: string; targetRole: string; countries: string[]; value: string[]; onChange: (titles: string[]) => void;
}) {
  const ask = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/lead-finder/title-suggestions", { body: {
      candidateId, documentId, targetRole: targetRole.trim() || undefined, countries,
    } })),
    onSuccess: () => { onChange([]); },
  });
  const id = ask.data?.id ?? "";
  const suggestion = useQuery({
    queryKey: ["lead-title-suggestion", id],
    queryFn: async () => {
      const s = unwrap(await api.GET("/v1/lead-finder/title-suggestions/{leadTitleSuggestionId}", { params: { path: { leadTitleSuggestionId: id } } }));
      if (s.status === "done") onChange(s.titles);
      return s;
    },
    enabled: id !== "",
    refetchInterval: (q) => (asking(q.state.data) || q.state.data === undefined ? 1500 : false),
  });
  const s = suggestion.data ?? ask.data;
  const toggle = (t: string) => { onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t]); };
  return (
    <div className="finder-ai-titles">
      <div className="row finder-ai-row">
        <button type="button" className="doc-btn" disabled={candidateId === "" || documentId === "" || ask.isPending || asking(s)} onClick={() => { ask.mutate(); }}>
          {ask.isPending || asking(s) ? "Asking the AI…" : s ? "✨ Suggest again" : "✨ Suggest titles with AI"}
        </button>
        <span className="muted small">Only the CV&apos;s job titles, skills and years go to the AI: never names, contacts, employers or pay.</span>
      </div>
      <ErrorMessage error={ask.error ?? suggestion.error} />
      {s?.status === "failed" && <p className="error small"><AiError text={sentence(s.error ?? "The AI could not suggest titles")} /></p>}
      {s?.status === "done" && (
        <fieldset className="finder-chips">
          <legend>AI-suggested titles <span className="muted small">(ticked ones are searched too)</span></legend>
          {s.titles.map((t) => (
            <button key={t} type="button" className={value.includes(t) ? "chip on" : "chip"} aria-pressed={value.includes(t)} onClick={() => { toggle(t); }}>{t}</button>
          ))}
          {s.keywords.length > 0 && <span className="muted small finder-ai-keywords">Keywords: {s.keywords.join(", ")}</span>}
        </fieldset>
      )}
    </div>
  );
}

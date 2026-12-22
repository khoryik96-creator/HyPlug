// A full call's summary (1.203.0): under the whole call as recorded, short
// points under fixed headings, written by the company's AI with the call's
// salary taken out. Shown as plain text (never markup); read again every
// few seconds while it is being written; Summarize for a call with none (one
// saved before summaries) and Try again for one that failed; with no AI
// provider set up, it says so (and where to set one up). Beside a formatted
// CV being edited (1.245.0) it goes without its title (the entry says "AI
// summary") and without the link to set up a provider (it would leave the CV).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { callSummaryKey } from "../api/keys";
import { AiError } from "./AiError";
import { ErrorMessage } from "./ErrorMessage";
import "./call-summary.css";

type Summary = Schemas["CallSummary"];

/** The headings, as the page says them (in the order the server sends them). */
export const SUMMARY_HEADING: Record<Schemas["CallSummaryHeading"], string> = {
  situation: "Situation",
  wants: "What they want",
  availability: "Notice / availability",
  concerns: "Concerns",
  next_steps: "Next steps",
};

/** How often a summary being written is read again, in milliseconds. */
export const SUMMARY_POLL_MS = 3000;

export function CallSummary({ noteId, summary, permissions, inEditor = false }: { noteId: string; summary: Summary; permissions: readonly Permission[];
  /** Beside a CV being edited: no title, and no link away to set up an AI provider. */
  inEditor?: boolean }) {
  const client = useQueryClient();
  const key = callSummaryKey(noteId);
  // Its cache holds what was read or asked for since (a disabled query still shows it).
  const live = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/call-summaries/{noteId}", { params: { path: { noteId } }, signal })),
    enabled: (client.getQueryData<Summary>(key) ?? summary).status === "writing",
    refetchInterval: (q) => (q.state.data === undefined || q.state.data.status === "writing" ? SUMMARY_POLL_MS : false),
  });
  const ask = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/call-summaries/{noteId}", { params: { path: { noteId } } })),
    onSuccess: (got) => { client.setQueryData(key, got); },
  });
  const shown = live.data ?? summary;
  const canAsk = permissions.includes("notes:create");
  const askButton = (label: string) => canAsk && (
    <button type="button" className="secondary small" disabled={ask.isPending} onClick={() => { ask.mutate(); }}>{ask.isPending ? "Asking…" : label}</button>
  );
  return (
    <section className="call-summary" aria-label="Summary">
      {!inEditor && <h3 className="call-summary-title">Summary</h3>}
      {shown.status === "done" && (shown.sections.length === 0
        ? <p className="muted">Nothing to summarise: the call says nothing about the person's situation, wants, notice, concerns or next steps.</p>
        : shown.sections.map((s) => (
          <div key={s.heading} className="call-summary-part">
            <h4>{SUMMARY_HEADING[s.heading]}</h4>
            <ul>{s.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        )))}
      {shown.status === "writing" && <p className="muted" role="status">The AI is writing the summary…</p>}
      {shown.status === "failed" && (
        <div className="call-summary-row">
          <p className="call-summary-failed">The summary could not be written{shown.error ? <>: <AiError text={shown.error} /></> : "."}</p>
          {askButton("Try again")}
        </div>
      )}
      {shown.status === "none" && (
        <div className="call-summary-row">
          <p className="muted">No summary yet: this call was saved before calls were summarised.</p>
          {askButton("Summarize")}
        </div>
      )}
      {shown.status === "ai_off" && (
        <p className="muted">Off: no AI provider is set up.{!inEditor && permissions.includes("aiproviders:manage") && <> <a href="#/ai-provider">Set one up</a></>}</p>
      )}
      <ErrorMessage error={ask.error ?? live.error} />
    </section>
  );
}

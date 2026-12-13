import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, unwrap } from "../api/client";
import { assistantCatchUpKey } from "../api/keys";
import { CATCH_UP_PARTS, plainParts, type Sees } from "./catchUpParts";
import { ErrorMessage } from "./ErrorMessage";

type About = "candidate" | "job";

/** What Catch me up read: "Read: 6 notes, 2 calls, 1 interview, 4 stage moves". */
export function ReadLine({ read }: { read: string }) {
  return <span className="catch-up-read">Read: {read} (the last 90 days; nothing sensitive)</span>;
}

/**
 * Catch me up with the AI off (no AI provider, or none of this month's
 * allowance left): asked for with its button (open: already asked), the four
 * parts filled from the record's history as data (1.189.0).
 */
export function PlainCatchUp({ subjectType, subjectId, sees, open = false }: { subjectType: About; subjectId: string; sees: Sees; open?: boolean }) {
  const [asked, setAsked] = useState(open);
  const plain = useQuery({
    queryKey: assistantCatchUpKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/assistant/catch-up", { params: { query: { subjectType, subjectId } } })),
    enabled: asked,
  });
  if (!asked) {
    return (
      <div className="assistant-quick">
        <button type="button" className="chip-btn" onClick={() => { setAsked(true); }}>Catch me up</button>
      </div>
    );
  }
  const c = plain.data;
  return (
    <article className="answer catch-up" aria-label="Catch me up">
      <header className="answer-head">
        <strong>Catch me up</strong>
        <span className="muted small">From the record, without the AI</span>
      </header>
      <ErrorMessage error={plain.error} />
      {!c && !plain.error && <p className="muted thinking" role="status">Reading…</p>}
      {c && (
        <div className="prose-text">
          {plainParts(c, subjectType, sees).map((lines, i) => (
            <section key={CATCH_UP_PARTS[i]} aria-label={CATCH_UP_PARTS[i]}>
              <p className="prose-heading"><strong>{CATCH_UP_PARTS[i]}</strong></p>
              {/* Two lines may read the same (two tasks so titled): each by its place. */}
              <ul>{lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
            </section>
          ))}
        </div>
      )}
      {c && <footer className="answer-foot muted small"><ReadLine read={c.readText} /></footer>}
    </article>
  );
}

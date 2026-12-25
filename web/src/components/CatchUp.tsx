import { useQuery } from "@tanstack/react-query";

import { api, unwrap } from "../api/client";
import { assistantCatchUpKey } from "../api/keys";
import { CATCH_UP_PARTS, plainParts, type Sees } from "./catchUpParts";
import { ErrorMessage } from "./ErrorMessage";

type About = "candidate" | "job";

/** What Catch me up read: "Read: 6 notes, 2 calls, 1 interview, 4 stage moves". */
function ReadLine({ read }: { read: string }) {
  return <span className="catch-up-read">Read: {read} (the last 90 days; nothing sensitive)</span>;
}

/**
 * Catch me up with the AI off (no AI provider, or none of this month's
 * allowance left), in Bola's chat: the four parts filled from the record's
 * history as data (1.189.0).
 */
export function PlainCatchUp({ subjectType, subjectId, sees }: { subjectType: About; subjectId: string; sees: Sees }) {
  const plain = useQuery({
    queryKey: assistantCatchUpKey(subjectType, subjectId),
    queryFn: async () => unwrap(await api.GET("/v1/assistant/catch-up", { params: { query: { subjectType, subjectId } } })),
  });
  const c = plain.data;
  return (
    <article className="catch-up" aria-label="Catch me up">
      <p className="muted small">From the record, without the AI</p>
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
      {c && <footer className="muted small"><ReadLine read={c.readText} /></footer>}
    </article>
  );
}

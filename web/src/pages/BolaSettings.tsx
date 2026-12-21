// Settings › Bola (1.243.0): what Bola learned from the agency's thumbs up and
// down and corrections, as HyPlug kept them (names, contact details, amounts
// and percentages already taken out). Only the agency owner sees them
// (assistant.lessons:manage); one deleted is never given to the AI again.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";
import { formatWhen } from "../labels";
import "./bolaSettings.css";

type Lesson = Schemas["AssistantLesson"];
const lessonsKey = ["assistant", "lessons"] as const;

export function BolaSettings() {
  const client = useQueryClient();
  const list = useQuery({ queryKey: lessonsKey, queryFn: async () => unwrap(await api.GET("/v1/assistant/lessons")).items });
  const drop = useMutation({
    mutationFn: async (id: string) => { unwrap(await api.DELETE("/v1/assistant/lessons/{lessonId}", { params: { path: { lessonId: id } } })); return id; },
    onSuccess: (id) => { client.setQueryData<Lesson[]>(lessonsKey, (old) => old?.filter((l) => l.id !== id)); },
  });
  const items = list.data ?? [];
  return (
    <main className="bola-settings">
      <h2>Bola</h2>
      <section className="panel" aria-label="What Bola learned">
        <h3>What Bola learned</h3>
        <p className="muted">When someone at your agency marks one of Bola&apos;s answers good or not helpful, or corrects it, Bola remembers it here.
          When a later question is close in meaning, Bola is shown the closest few, for everyone at your agency and never another.
          They can never let Bola export records or show what someone may not see. Names, contact details and amounts were taken out before anything was kept.
          Delete one and Bola stops using it.</p>
        <ErrorMessage error={list.error ?? drop.error} />
        {list.isPending ? <p className="muted">Loading…</p> : items.length === 0 ? (
          <p className="bola-settings-empty">Nothing yet. Use the thumbs under Bola&apos;s answers to teach it.</p>
        ) : (
          <ul className="bola-lessons" aria-label="Corrections and ratings">
            {items.map((l) => (
              <li key={l.id} className={`bola-lesson ${l.rating}`}>
                <span className="bola-lesson-rating">{l.rating === "up" ? "Good answer" : "Not helpful"}</span>
                <p className="bola-lesson-q"><span className="muted">Asked:</span> {l.question}</p>
                {l.correction ? <p className="bola-lesson-fix"><span className="muted">Correction:</span> {l.correction}</p>
                  : <p className="bola-lesson-fix muted">No correction</p>}
                <p className="bola-lesson-when muted small">{formatWhen(l.createdAt)}</p>
                <button type="button" className="secondary small danger" disabled={drop.isPending && drop.variables === l.id}
                  onClick={() => { drop.mutate(l.id); }} aria-label={`Delete: ${l.question}`}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

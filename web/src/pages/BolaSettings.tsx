// Settings › Bola: how Bola looks for the person signed in (1.279.0, everyone
// who may ask Bola), and what it learned (1.244.0) from the agency's thumbs up
// and down and corrections, exactly as HyPlug kept them (names, contact
// details and numbers already taken out). Only the agency owner sees those
// (assistant.lessons:manage). A correction reaches colleagues' questions only
// once approved here; one deleted is never given to the AI again.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, type Permission, type Schemas, unwrap } from "../api/client";
import { BolaLookPicker } from "../components/bola/look/BolaLookPicker";
import { ErrorMessage } from "../components/ErrorMessage";
import { formatWhen } from "../labels";
import "./bolaLessons.css";

type Lesson = Schemas["AssistantLesson"];
const lessonsKey = ["assistant", "lessons"] as const;

export function BolaSettings({ permissions }: { permissions: readonly Permission[] }) {
  return (
    <main className="bola-settings">
      <h2>Bola</h2>
      {permissions.includes("assistant:use") && <BolaLookPicker />}
      {permissions.includes("assistant.lessons:manage") && <Lessons />}
    </main>
  );
}

function Lessons() {
  const client = useQueryClient();
  const list = useQuery({ queryKey: lessonsKey, queryFn: async () => unwrap(await api.GET("/v1/assistant/lessons")).items });
  const drop = useMutation({
    mutationFn: async (id: string) => { unwrap(await api.DELETE("/v1/assistant/lessons/{lessonId}", { params: { path: { lessonId: id } } })); return id; },
    onSuccess: (id) => { client.setQueryData<Lesson[]>(lessonsKey, (old) => old?.filter((l) => l.id !== id)); },
  });
  // Approves the correction as the owner read it (its updatedAt): one changed
  // since is refused (409), and the list is read again to show the new words.
  const approve = useMutation({
    mutationFn: async (l: Lesson) => {
      unwrap(await api.POST("/v1/assistant/lessons/{lessonId}/approve", { params: { path: { lessonId: l.id } }, body: { updatedAt: l.updatedAt } }));
      return l;
    },
    onSuccess: (read) => {
      const at = new Date().toISOString();
      client.setQueryData<Lesson[]>(lessonsKey, (old) => old?.map((l) => (l.id === read.id && l.updatedAt === read.updatedAt ? { ...l, approvedAt: l.approvedAt ?? at } : l)));
      void client.invalidateQueries({ queryKey: lessonsKey });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === "CONFLICT_STALE_VERSION") void client.invalidateQueries({ queryKey: lessonsKey });
    },
  });
  const items = list.data ?? [];
  return (
    <section className="panel" aria-label="What Bola learned">
      <h3>What Bola learned</h3>
      <p className="muted">When someone at your agency marks one of Bola&apos;s answers good or not helpful, or corrects it, it is kept here exactly as shown.
        A correction helps that person&apos;s own later questions at once; Approve it to let Bola use it for everyone at your agency (never another).
        Bola takes a correction as advice on where to look and how to answer, never as a fact, and it can never let Bola export records or show what someone may not see.
        Names, contact details and numbers were taken out first, and the answer itself is not kept. Delete one and Bola stops using it; after 180 days it goes by itself.</p>
      <ErrorMessage error={list.error ?? drop.error ?? approve.error} />
      {list.isPending ? <p className="muted">Loading…</p> : items.length === 0 ? (
        <p className="bola-settings-empty">Nothing yet. Use the thumbs under Bola&apos;s answers to teach it.</p>
      ) : (
        <ul className="bola-lessons" aria-label="Corrections and ratings">
          {items.map((l) => (
            <li key={l.id} className={`bola-lesson ${l.rating}`}>
              <span className="bola-lesson-rating">{l.rating === "up" ? "Good answer" : "Not helpful"}</span>
              <p className="bola-lesson-q"><span className="muted">Asked:</span> {l.question}</p>
              {l.correction ? <p className="bola-lesson-fix"><span className="muted">Correction:</span> {l.correction}</p>
                : <p className="bola-lesson-fix muted">No correction: a rating only, never given to Bola</p>}
              <p className="bola-lesson-when muted small">{formatWhen(l.createdAt)}
                {l.correction && <> · {l.approvedAt ? <span className="bola-lesson-shared">Approved: used for everyone</span> : <span className="bola-lesson-waiting">Waiting: only its giver&apos;s questions use it</span>}</>}</p>
              <div className="bola-lesson-acts">
                {l.correction && !l.approvedAt && (
                  <button type="button" className="small" disabled={approve.isPending && approve.variables.id === l.id}
                    onClick={() => { approve.mutate(l); }} aria-label={`Approve: ${l.question}`}>Approve</button>
                )}
                <button type="button" className="secondary small danger" disabled={drop.isPending && drop.variables === l.id}
                  onClick={() => { drop.mutate(l.id); }} aria-label={`Delete: ${l.question}`}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

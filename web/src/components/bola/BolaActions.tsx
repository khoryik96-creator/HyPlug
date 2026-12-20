import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { applicationsKey, notesKey, placementsKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { pickApplication, pickStage } from "./bolaActions";
import { withNames } from "./bolaNames";

type Answer = Schemas["AssistantAnswer"];
type Action = Schemas["AssistantAction"];

const doneKey = (answerId: string, i: number) => `hyplug.bola.done.${answerId}.${String(i)}`;
const wasDone = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const remember = (key: string, said: string) => { try { localStorage.setItem(key, said); } catch { /* the card still says it, until the page reloads */ } };

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/**
 * What Bola offers to do (1.232.0): a note, a reminder or a stage move for a
 * candidate it spoke of, each with one button. Nothing happens until the
 * recruiter presses it, and then it goes through HyPlug's own notes and
 * pipeline as them, so their permissions and the audit apply as if they had
 * done it on the candidate's page.
 */
export function BolaActions({ answer, permissions }: { answer: Answer; permissions: Permission[] }) {
  if (answer.actions.length === 0) return null;
  return (
    <ul className="bola-actions" aria-label="Bola can do">
      {answer.actions.map((a, i) => <BolaAction key={doneKey(answer.id, i)} a={a} id={doneKey(answer.id, i)} people={answer.people} permissions={permissions} />)}
    </ul>
  );
}

function BolaAction({ a, id, people, permissions }: { a: Action; id: string; people: Answer["people"]; permissions: Permission[] }) {
  const client = useQueryClient();
  const [done, setDone] = useState(() => wasDone(id));
  const person = people.find((p) => p.candidateId === a.candidateId);
  const name = person?.name ?? "this candidate";
  const text = withNames(a.text, people);
  const go = useMutation({
    mutationFn: async (): Promise<string> => {
      if (a.kind === "move") return move(a);
      unwrap(await api.POST("/v1/notes", {
        body: { subjectType: "candidate", subjectId: a.candidateId, body: text, ...(a.kind === "remind" && a.due ? { reminders: [a.due] } : {}) },
      }));
      void client.invalidateQueries({ queryKey: notesKey("candidate", a.candidateId) });
      return a.kind === "remind" ? "Reminder set" : "Note added";
    },
    onSuccess: (said) => { remember(id, said); setDone(said); },
  });
  const allowed = a.kind === "move" ? permissions.includes("pipeline:update") && permissions.includes("pipeline:read") : permissions.includes("notes:create");
  const who = <a href={`#/candidates/${a.candidateId}`}>{name}</a>;
  const what = a.kind === "note" ? <>Add a note to {who}</>
    : a.kind === "remind" ? <>Remind you on {a.due ? day(a.due) : "the day"} about {who}</>
      : <>Move {who} to <strong>{a.stage}</strong>{a.job ? <> on {a.job}</> : null}</>;
  return (
    <li className="bola-action">
      <p className="bola-action-what">{what}</p>
      {a.kind !== "move" && <p className="bola-action-text">{text}</p>}
      {done ? <p className="bola-action-done" role="status">✓ {done}</p>
        : allowed ? (
          <button type="button" className="secondary small" disabled={go.isPending} onClick={() => { go.mutate(); }}>
            {go.isPending ? "Working…" : a.label}
          </button>
        ) : <p className="muted small">Your role cannot {a.kind === "move" ? "move candidates" : "add notes"}.</p>}
      <ErrorMessage error={go.error} />
    </li>
  );

  /** The move, on the job Bola named (or the only one they are on), to the stage of that name there. */
  async function move(m: Action): Promise<string> {
    const apps = unwrap(await api.GET("/v1/candidates/{candidateId}/applications", { params: { path: { candidateId: m.candidateId } } })).items;
    const app = pickApplication(apps, m.job);
    if (app === "none") throw new Error(m.job ? `${name} is not on an open job called “${m.job}”. Move them from their page.` : `${name} is on no open job. Add them to one from their page.`);
    if (app === "several") throw new Error(`${name} is on more than one open job${m.job ? ` like “${m.job}”` : ""}. Move them from their page.`);
    const stages = unwrap(await api.GET("/v1/jobs/{jobId}/stages", { params: { path: { jobId: app.jobId } } }));
    const to = pickStage(stages.steps, stages.source, m.stage ?? "");
    if (!to) throw new Error(`${app.jobTitle} has no stage called “${m.stage ?? ""}”. Move them from their page.`);
    unwrap(await api.POST("/v1/applications/{applicationId}/move", {
      params: { path: { applicationId: app.id } }, body: { version: app.version, stage: to.stage, ...(to.step ? { step: to.step } : {}) },
    }));
    void client.invalidateQueries({ queryKey: applicationsKey });
    void client.invalidateQueries({ queryKey: placementsKey });
    return `Moved to ${to.label} on ${app.jobTitle}`;
  }
}

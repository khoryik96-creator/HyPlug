import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { applicationsKey, notesKey, placementsKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { showsClient } from "./clientCards";
import { pickApplication, pickStage, withForm } from "./bolaOffers";
import { withNames } from "./bolaNames";
import { useMarkOffer, usePressOnce } from "./bolaPress";
import { BolaClientCards, type CardTold } from "./BolaClientCards";
import { BolaPitches } from "./BolaPitches";
import { BolaReminder } from "./BolaReminder";
import { BolaSearch } from "./BolaSearch";
import { BolaFolderAdd, useMarkDone } from "./BolaSaveFolder";

type Answer = Schemas["AssistantAnswer"];
type Action = Schemas["AssistantAction"];

/** Whether the role may do it. */
const mayDo = (move: boolean, permissions: Permission[]) =>
  move ? permissions.includes("pipeline:update") && permissions.includes("pipeline:read") : permissions.includes("notes:create");

/**
 * What Bola offers to do (1.232.0): a note, a reminder or a stage move for a
 * candidate it spoke of, each with one button. Nothing happens until the
 * recruiter presses it, and then it goes through HyPlug's own notes and
 * pipeline as them, so their permissions and the audit apply as if they had
 * done it on the candidate's page. Once done it is marked on the answer, so
 * the card shows it done on every device and cannot be pressed twice.
 * Before them, a client's terms or benefits that were asked about (1.299.0):
 * something to read, not to do.
 */
export function BolaActions({ answer, permissions, ...told }: { answer: Answer; permissions: Permission[] } & CardTold) {
  return <><BolaClientCards actions={answer.actions} permissions={permissions} {...told} /><Offers answer={answer} permissions={permissions} /></>;
}

function Offers({ answer, permissions }: { answer: Answer; permissions: Permission[] }) {
  if (answer.actions.every(showsClient)) return null; // nothing to do
  const pitches = answer.actions.filter((a) => a.kind === "pitch");
  return (
    <ul className="bola-actions" aria-label="Bola can do">
      {answer.actions.map((a, i) => {
        const key = `${answer.id}-${String(i)}`;
        if (a.kind === "pitch" || showsClient(a)) return null; // pitches together, below (1.283.0); a client above
        // 1.250.0: a search Bola wrote, run as the recruiter, and a candidate to put in a folder.
        if (a.kind === "search") return <BolaSearchOffer key={key} a={a} answerId={answer.id} index={i} permissions={permissions} />;
        if (a.kind === "folder") {
          return <BolaFolderAdd key={key} a={a} answerId={answer.id} index={i} mayUse={permissions.includes("folders:use")}
            name={answer.people.find((p) => p.candidateId === a.candidateId)?.name ?? "this candidate"} />;
        }
        if (a.kind === "remind" || a.kind === "remind_me") return <BolaReminder key={key} a={a} answerId={answer.id} index={i} people={answer.people} permissions={permissions} />;
        return <BolaAction key={key} a={a} answerId={answer.id} index={i} people={answer.people} permissions={permissions} />;
      })}
      <BolaPitches pitches={pitches} permissions={permissions} name={answer.people.find((p) => p.candidateId === pitches[0]?.candidateId)?.name ?? "this candidate"} />
    </ul>
  );
}

/** A note or a stage move for a candidate, each with its one button. */
function BolaAction({ a, answerId, index, people, permissions }: { a: Action; answerId: string; index: number; people: Answer["people"]; permissions: Permission[] }) {
  const client = useQueryClient();
  const press = usePressOnce();
  const mark = useMarkOffer(answerId, index);
  const [said, setSaid] = useState<string | null>(null);
  const done = a.done ?? said;
  const person = people.find((p) => p.candidateId === a.candidateId);
  const name = person?.name ?? "this candidate";
  const text = withNames(a.text, people);
  const moves = a.kind === "move";
  const go = useMutation({
    mutationFn: async (): Promise<string> => {
      if (moves) return move(a);
      unwrap(await api.POST("/v1/notes", { body: { subjectType: "candidate", subjectId: a.candidateId, body: text } }));
      void client.invalidateQueries({ queryKey: notesKey("candidate", a.candidateId) });
      return "Note added";
    },
    onSuccess: async (did) => {
      setSaid(did);
      await mark({ said: did }); // for every device; if that fails, this card still says it was done
    },
  });
  const who = <a href={`#/candidates/${a.candidateId}`}>{name}</a>;
  return (
    <li className="bola-action">
      <p className="bola-action-what">{moves ? <>Move {who} to <strong>{a.stage}</strong>{a.job ? <> on {a.job}</> : null}</> : <>Add a note to {who}</>}</p>
      {!moves && <p className="bola-action-text">{text}</p>}
      {done ? <p className="bola-action-done" role="status">✓ {done}</p>
        : mayDo(moves, permissions) ? (
          <button type="button" className="secondary small" disabled={go.isPending} onClick={() => { press(go); }}>
            {go.isPending ? "Working…" : moves ? "Move" : "Add note"}
          </button>
        ) : <p className="muted small">Your role cannot {moves ? "move candidates" : "add notes"}.</p>}
      <ErrorMessage error={go.error} fields />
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
    const form = withForm(app, to.stage);
    if (form) throw new Error(`Moving to ${to.label} asks for ${form} first. Move ${name} from their page.`);
    unwrap(await api.POST("/v1/applications/{applicationId}/move", {
      params: { path: { applicationId: app.id } }, body: { version: app.version, stage: to.stage, ...(to.step ? { step: to.step } : {}) },
    }));
    void client.invalidateQueries({ queryKey: applicationsKey });
    void client.invalidateQueries({ queryKey: placementsKey });
    return `Moved to ${to.label} on ${app.jobTitle}`;
  }
}

/** Bola's search (1.250.0): who it found, and Save to folder, marked done with the folder. */
function BolaSearchOffer({ a, answerId, index, permissions }: { a: Action; answerId: string; index: number; permissions: Permission[] }) {
  const mark = useMarkDone(answerId, index);
  if (!a.search) return null;
  return (
    <li className="bola-action bola-action-search">
      <BolaSearch turn={`${answerId} ${String(index)}`} spec={a.search} name={a.text} named={a.folder} done={a.done} folderId={a.folderId} permissions={permissions} onSaved={mark} />
    </li>
  );
}

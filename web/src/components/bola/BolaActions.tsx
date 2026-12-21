import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { applicationsKey, assistantAnswersKey, notesKey, placementsKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { todayKey } from "../today/todayModel";
import { pickApplication, pickStage, withForm } from "./bolaOffers";
import { remindMe } from "./bolaRemindMe";
import { withNames } from "./bolaNames";
import { BolaSearch } from "./BolaSearch";
import { BolaFolderAdd, useMarkDone } from "./BolaSaveFolder";

type Answer = Schemas["AssistantAnswer"];
type Action = Schemas["AssistantAction"];

const chatKey = assistantAnswersKey("chat", "me");

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

/** Each card's one button, by what it does (an action's label is who it is for: "Candidate 2"). */
const BUTTON: Record<Action["kind"], string> = { note: "Add note", remind: "Set reminder", move: "Move", remind_me: "Set reminder", search: "Save to folder", folder: "Add to folder" };

/** Whether the role may do it: a reminder is a task too, which a role without tasks cannot be given. */
const mayDo = (kind: Action["kind"], permissions: Permission[]) =>
  kind === "move" ? permissions.includes("pipeline:update") && permissions.includes("pipeline:read")
    : kind === "remind_me" ? permissions.includes("automations.tasks:update")
      : permissions.includes("notes:create") && (kind !== "remind" || permissions.includes("automations.tasks:read"));
const CANNOT: Record<Action["kind"], string> = { note: "add notes", remind: "set reminders", move: "move candidates", remind_me: "set reminders", search: "use folders", folder: "use folders" };

/**
 * What Bola offers to do (1.232.0): a note, a reminder or a stage move for a
 * candidate it spoke of, each with one button. Nothing happens until the
 * recruiter presses it, and then it goes through HyPlug's own notes and
 * pipeline as them, so their permissions and the audit apply as if they had
 * done it on the candidate's page. Once done it is marked on the answer, so
 * the card shows it done on every device and cannot be pressed twice.
 */
export function BolaActions({ answer, permissions }: { answer: Answer; permissions: Permission[] }) {
  if (answer.actions.length === 0) return null;
  return (
    <ul className="bola-actions" aria-label="Bola can do">
      {answer.actions.map((a, i) => {
        const key = `${answer.id}-${String(i)}`;
        // 1.250.0: a search Bola wrote, run as the recruiter, and a candidate to put in a folder.
        if (a.kind === "search") return <BolaSearchOffer key={key} a={a} answerId={answer.id} index={i} permissions={permissions} />;
        if (a.kind === "folder") {
          return <BolaFolderAdd key={key} a={a} answerId={answer.id} index={i} mayUse={permissions.includes("folders:use")}
            name={answer.people.find((p) => p.candidateId === a.candidateId)?.name ?? "this candidate"} />;
        }
        return <BolaAction key={key} a={a} answerId={answer.id} index={i} people={answer.people} permissions={permissions} />;
      })}
    </ul>
  );
}

function BolaAction({ a, answerId, index, people, permissions }: { a: Action; answerId: string; index: number; people: Answer["people"]; permissions: Permission[] }) {
  const client = useQueryClient();
  const [said, setSaid] = useState<string | null>(null);
  const done = a.done ?? said;
  const person = people.find((p) => p.candidateId === a.candidateId);
  const name = person?.name ?? "this candidate";
  const text = withNames(a.text, people);
  // Remind me: a placeholder on the calendar too, unless unticked (for those who may use it).
  const mayCalendar = a.kind === "remind_me" && permissions.includes("calendars:use");
  const [onCalendar, setOnCalendar] = useState(true);
  const go = useMutation({
    mutationFn: async (): Promise<string> => {
      if (a.kind === "move") return move(a);
      if (a.kind === "remind_me") {
        // "At 3pm" is on the recruiter's own clock: the zone the calendar shows and its New appointment uses.
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const did = await remindMe({ ...a, text }, mayCalendar && onCalendar ? { zone } : null);
        void client.invalidateQueries({ queryKey: ["tasks"] });
        void client.invalidateQueries({ queryKey: todayKey });
        void client.invalidateQueries({ queryKey: ["calendar"] });
        return did;
      }
      unwrap(await api.POST("/v1/notes", {
        body: { subjectType: "candidate", subjectId: a.candidateId, body: text, ...(a.kind === "remind" && a.due ? { reminders: [a.due] } : {}) },
      }));
      void client.invalidateQueries({ queryKey: notesKey("candidate", a.candidateId) });
      return a.kind === "remind" ? "Reminder set" : "Note added";
    },
    onSuccess: async (did) => {
      setSaid(did);
      // Marked on the answer for every device; if that fails, this card still says it was done.
      const marked = await api.POST("/v1/assistant/answers/{answerId}/actions/{index}/done", {
        params: { path: { answerId, index } }, body: { said: did },
      }).catch(() => null);
      if (marked?.data) {
        const saved = marked.data;
        client.setQueryData<Answer[]>(chatKey, (old) => old?.map((x) => (x.id === saved.id ? saved : x)));
      }
    },
  });
  const allowed = mayDo(a.kind, permissions);
  const who = <a href={`#/candidates/${a.candidateId}`}>{name}</a>;
  const what = a.kind === "remind_me" ? <>Remind you on {a.due ? day(a.due) : "the day"}{a.at ? <> at {a.at}</> : null}</>
    : a.kind === "note" ? <>Add a note to {who}</>
    : a.kind === "remind" ? <>Remind you on {a.due ? day(a.due) : "the day"} about {who}</>
      : <>Move {who} to <strong>{a.stage}</strong>{a.job ? <> on {a.job}</> : null}</>;
  return (
    <li className="bola-action">
      <p className="bola-action-what">{what}</p>
      {a.kind !== "move" && <p className="bola-action-text">{text}</p>}
      {mayCalendar && !done && (
        <label className="bola-action-also"><input type="checkbox" checked={onCalendar} onChange={(e) => { setOnCalendar(e.target.checked); }} /> Also on my calendar{a.at ? "" : " (all day)"}</label>
      )}
      {done ? <p className="bola-action-done" role="status">✓ {done}</p>
        : allowed ? (
          <button type="button" className="secondary small" disabled={go.isPending} onClick={() => { go.mutate(); }}>
            {go.isPending ? "Working…" : BUTTON[a.kind]}
          </button>
        ) : <p className="muted small">Your role cannot {CANNOT[a.kind]}.</p>}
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
      <BolaSearch spec={a.search} name={a.text} named={a.folder} done={a.done} folderId={a.folderId} permissions={permissions} onSaved={mark} />
    </li>
  );
}

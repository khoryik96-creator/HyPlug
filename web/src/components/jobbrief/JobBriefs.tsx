// A job's Job brief tab (1.308.0): the calls with the client's contacts tagged Job brief, those this job uses first. A
// press anywhere on a call has the job use it, another takes it off again; one in use is read here in full.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { activityKey, jobBriefsKey } from "../../api/keys";
import { NOTE_KIND } from "../../labels";
import { CheckIcon, IconLink, PersonIcon } from "../ActionIcons";
import { withNames } from "../AttendeePicker";
import { callHeld, CallQA, callWhenWho } from "../callLines";
import { ErrorMessage } from "../ErrorMessage";
import { useTabHidden } from "../tabHidden";
import { KindIcon, preview } from "../TimelineParts";
import { type BriefCall, refreshBriefs, useJobBriefs } from "./briefsRead";
import "../activity.css";
import "./job-brief.css";

export function JobBriefs({ job, permissions }: { job: Schemas["JobOrder"]; permissions: readonly Permission[] }) {
  const briefs = useJobBriefs(job.id);
  const choose = useChoose(job.id);
  const mayChoose = permissions.includes("jobs:update");
  const calls = useSettled(briefs.data);
  const shown = mayChoose ? calls : calls?.filter((c) => c.used); // else only what the job uses
  return (
    <section className="panel" aria-label="Job brief">
      <h3>Job brief</h3>
      <ErrorMessage error={choose.error ?? briefs.error} />
      {!shown && !briefs.error && <p className="muted">Loading…</p>}
      {shown?.length === 0 && (mayChoose ? <NoneTagged job={job} /> : <p className="muted">No call is used as this job&apos;s brief.</p>)}
      {shown && shown.length > 0 && (
        <ul className="brief-list" aria-label="Calls tagged Job brief">
          {shown.map((c) => (
            <BriefRow key={c.noteId} call={c} onPress={mayChoose ? () => { choose.mutate({ noteId: c.noteId, use: !c.used }); } : undefined} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Uses a call for the job, or takes it off: shown at once, put back when it was refused. */
function useChoose(jobId: string) {
  const client = useQueryClient();
  const key = jobBriefsKey(jobId), mine = ["job-brief", jobId];
  const show = (noteId: string, used: boolean) => {
    client.setQueryData<BriefCall[]>(key, (was) => was?.map((c) => (c.noteId === noteId ? { ...c, used } : c)));
  };
  return useMutation({
    mutationKey: mine,
    scope: { id: mine.join(":") }, // one after another: the last press is the one kept
    mutationFn: async ({ noteId, use }: { noteId: string; use: boolean }) => {
      const at = { params: { path: { jobId, noteId } } };
      if (use) unwrap(await api.PUT("/v1/jobs/{jobId}/briefs/{noteId}", at));
      else unwrap(await api.DELETE("/v1/jobs/{jobId}/briefs/{noteId}", at));
    },
    onMutate: async ({ noteId, use }) => {
      await client.cancelQueries({ queryKey: key });
      show(noteId, use);
    },
    onError: (_error, { noteId, use }) => { show(noteId, !use); },
    onSettled: async () => {
      if (client.isMutating({ mutationKey: mine }) > 1) return; // read again once the last press is saved
      await Promise.all([refreshBriefs(client), client.invalidateQueries({ queryKey: activityKey("job", jobId) })]);
    },
  });
}

/**
 * The calls in the order the tab opened with, those the job uses first: while it is open nothing moves under the
 * pointer. One tagged meanwhile comes on top.
 */
function useSettled(calls: BriefCall[] | undefined): BriefCall[] | undefined {
  const hidden = useTabHidden();
  const [order, setOrder] = useState<string[] | null>(null);
  if (!calls) return undefined;
  const now = [...calls.filter((c) => c.used), ...calls.filter((c) => !c.used)].map((c) => c.noteId);
  if (order === null || (hidden && order.join() !== now.join())) setOrder(now);
  const place = (c: BriefCall) => (order ?? now).indexOf(c.noteId);
  return [...calls].sort((a, b) => place(a) - place(b));
}

/** One call: what it was, with whom and when. In use, all that was written on it; else how it begins. */
function BriefRow({ call, onPress }: { call: BriefCall; onPress?: (() => void) | undefined }) {
  const kind = NOTE_KIND[call.kind], when = callWhenWho(call);
  const says = callHeld(call.body) ? call.body.trimStart().split("\n").slice(1).join("\n") : call.body; // its day is said beside it
  const head = <>
    <KindIcon kind={call.kind} />
    <span className="brief-row-text">
      <span className="brief-row-top">
        <span className={`activity-kind k-${call.kind}`}>{kind}{call.sensitive && " 🔒"}</span>
        <span>{call.contact.name}{call.contact.title && <span className="muted">, {call.contact.title}</span>}</span>
        <span className="muted small" title={when.title}>{when.text}</span>
      </span>
      {!call.used && <span className="activity-preview">{preview(says.trim())}</span>}
    </span>
  </>;
  return (
    <li className={call.used ? "used" : undefined}>
      <div className="brief-row-line">
        {onPress ? (
          <button type="button" className="brief-row" aria-pressed={call.used} aria-label={`Use for this job: ${kind} with ${call.contact.name}, ${when.text}`} onClick={onPress}>
            {head}
            <span className="brief-use">{call.used ? <><CheckIcon />Used for this job</> : "Use for this job"}</span>
          </button>
        ) : <div className="brief-row">{head}</div>}
        <IconLink label={`Open this call on ${call.contact.name}'s page`} icon={<PersonIcon />} href={`#/contacts/${call.contact.id}?tab=activity&note=${call.noteId}`} />
      </div>
      {call.used && (
        <div className="brief-text">
          {call.sensitive && <p className="brief-unread">🔒 A sensitive call: Possible candidates and the fit scores never go by it.</p>}
          {call.attendees.length > 0 && <p className="activity-reader-with">{withNames(call.attendees)}</p>}
          <CallQA body={call.body} mentions={call.mentions} />
        </div>
      )}
    </li>
  );
}

/** Nothing to choose from yet: what to do, and the way there. */
function NoneTagged({ job }: { job: Schemas["JobOrder"] }) {
  return (
    <div className="brief-none">
      <p className="muted">No call tagged Job brief yet. On a business development call, an update call or a meeting with someone at {job.companyName}, press Job brief.</p>
      {job.contactId
        ? <a className="button" href={`#/contacts/${job.contactId}?tab=activity`}>Open {job.contactName}&apos;s calls</a>
        : <a className="button" href={`#/companies/${job.companyId}?tab=contacts`}>Open their contacts</a>}
    </div>
  );
}

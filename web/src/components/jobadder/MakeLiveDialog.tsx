// Before chosen records are made live (1.271.0): what goes into HyPlug with
// them, counted by the server. What one hangs off comes with it (a contact's
// company, a job's company and contact, a placement's job); all that waits
// with a company or job comes when it is ticked. The rest goes on waiting.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, ApiError, type Schemas, unwrap } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { stays } from "./WaitingBucket";
import { type Chosen, countOf, ENTITIES, type Entity, inWords, ONE, reread, RUN_GOING, transferKey } from "./waitingQuery";

type Check = Schemas["JobadderMakeLiveCheck"];
type Counts = Schemas["JobadderWaitingCounts"];

const total = (c: Counts) => ENTITIES.reduce((n, e) => n + c[e], 0);
/** What one kind cannot go live without. */
const NEEDS: Record<Entity, string> = {
  companies: "", contacts: "A contact goes live with their company.", jobs: "A job goes live with its company and contact.",
  placements: "A placement goes live with its job, and that one’s company and contact.",
};

/** What goes into HyPlug, in a line. */
export const goesLive = (c: Counts) => (total(c) === 0 ? "" : `Goes into HyPlug: ${inWords(c)}.`);
/** What more all that waits with them is: "14 contacts and 2 jobs" ("": nothing). */
export function moreWithAll(c: Check): string {
  const more = Object.fromEntries(ENTITIES.map((e) => [e, c.withAll[e] - c.goes[e]])) as Counts;
  return total(more) > 0 ? inWords(more) : "";
}

/** Why some of those chosen stay in the archive, in a line. */
export function whyTheyStay(c: Check, entity: Entity): string {
  const whys = [...c.staysWhy].sort((a, b) => b.count - a.count);
  const reasons = whys.length === 1 ? stays({ entity, stays: whys[0]?.why ?? null }, c.stays > 1)
    : new Intl.ListFormat("en-GB", { type: "conjunction" }).format(whys.map((w) => `${w.count} as ${stays({ entity, stays: w.why }, w.count > 1)}`));
  const who = c.stays < c.count ? `${c.stays} of them ${c.stays === 1 ? "stays" : "stay"}` : c.count === 1 ? "It stays" : "They all stay";
  const leftOut = whys.some((w) => w.why === "company_left_out" || w.why === "job_left_out") ? " Put back what is left out first, under Left out." : "";
  return `${who} in the archive: ${reasons}.${leftOut}`;
}

/** `name`: the record's own, when it is one that was pressed. */
export function MakeLiveDialog({ entity, chosen, count, name, running, onClose, onStarted }: {
  entity: Entity; chosen: Chosen; count: number; name?: string | undefined; running: boolean;
  /** refused: the records are not as they were shown (someone else changed them, or a Make live ran). */
  onClose: (refused: boolean) => void;
  /** It is on the queue: what goes live, in words. */
  onStarted: (what: string) => void;
}) {
  const client = useQueryClient();
  const [withAll, setWithAll] = useState(false);
  const body = { entity, ...chosen };
  const check = useQuery({
    queryKey: ["jobadder", "make-live-check", body],
    queryFn: async () => {
      try {
        return unwrap(await api.POST("/v1/jobadder/transfer/waiting/make-live/check", { body }));
      } catch (e) {
        void reread(client, e); // the list shown is not as it is now
        throw e;
      }
    },
    gcTime: 0, refetchOnWindowFocus: false,
  });
  const start = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/jobadder/transfer/runs", { body: { action: "release", chosen: { ...body, withAll } } })),
    onSettled: () => client.invalidateQueries({ queryKey: transferKey }),
  });
  const c = check.data;
  const goes = c ? (withAll ? c.withAll : c.goes) : undefined;
  const more = c ? moreWithAll(c) : "";
  const error = start.error ?? check.error;
  const refused = error instanceof ApiError && (error.code === "JOBADDER_NOT_WAITING" || error.code === "JOBADDER_WAITING_CHANGED");
  const close = () => { if (!start.isPending) onClose(refused); };
  const it = count === 1;
  const extra = c !== undefined && total(c.goes) > c.goes[entity]; // something they hang off comes too
  return (
    <QuickAddDialog title={`Make ${name ?? countOf(count, entity)} live?`} onClose={close}>
      <div className="jobadder-waiting-details">
        {check.isPending && <p className="muted" role="status">Checking what goes with {it ? "it" : "them"}…</p>}
        {goes && total(goes) > 0 && <p role="status"><b>{goesLive(goes)}</b>{extra && !withAll && ` ${NEEDS[entity]}`}</p>}
        {more && (
          <label className="jobadder-make-live-all">
            <input type="checkbox" checked={withAll} disabled={start.isPending} onChange={(e) => { setWithAll(e.target.checked); }} />
            <span>Also all that waits with {it ? `the ${ONE[entity]}` : `these ${entity}`}: {more}
              {entity === "companies" && <><br /><span className="muted small">Contacts sorted as Moved on or Dead are left waiting: choose them yourself if you want them.</span></>}</span>
          </label>
        )}
        {c && c.stays > 0 && <p className="warning">{whyTheyStay(c, entity)}</p>}
        {goes && total(goes) > 0 && <p className="muted small">Everything else goes on waiting. Nothing is emailed or scheduled, and no paid AI is used.</p>}
        <ErrorMessage error={error} />
        {running && <p className="muted small">{RUN_GOING}</p>}
        <div className="row">
          <button type="button" className="primary" disabled={!goes || total(goes) === 0 || start.isPending || refused || running}
            onClick={() => { start.mutate(undefined, { onSuccess: () => { if (goes) onStarted(inWords(goes)); } }); }}>{start.isPending ? "Starting…" : "Make live"}</button>
          <button type="button" disabled={start.isPending} onClick={close}>{refused ? "Close" : "Cancel"}</button>
        </div>
      </div>
    </QuickAddDialog>
  );
}

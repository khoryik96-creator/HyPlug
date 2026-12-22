// Before records are left out of Make live: what stays in the archive with
// them (a company's contacts, jobs and placements), counted by the server.
// Nothing is deleted: they can be put back.
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api, ApiError, unwrap } from "../../api/client";
import type { Schemas } from "../../api/client";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { type Change, type Chosen, countOf, type Entity, inWords, ONE, reread, RUN_GOING, useLeaveOut } from "./waitingQuery";

/** The lines that say what leaving them out does to the rest. */
export function goesWith(entity: Entity, c: Schemas["JobadderLeaveOutCheck"]): string[] {
  const one = c.count === 1;
  const said: string[] = [];
  const total = c.contacts + c.jobs + c.placements + c.invoices;
  if (total > 0) {
    const invoices = c.invoices ? [`${c.invoices} ${c.invoices === 1 ? "invoice" : "invoices"}`] : [];
    said.push(`With ${one ? "it" : "them"}, ${inWords({ contacts: c.contacts, jobs: c.jobs, placements: c.placements }, invoices)} ${total === 1 ? "stays" : "stay"} in the archive too, ` +
      `until you put the ${one ? ONE[entity] : entity} back.`);
  }
  if (c.jobsWithoutContact > 0) said.push(c.jobsWithoutContact === 1 ? "1 job goes live without its contact." : `${c.jobsWithoutContact} jobs go live without their contact.`);
  if (entity === "companies") said.push("A company with the same name already in HyPlug is not touched.");
  return said;
}

/** `name`: the record's own, when it is one that was pressed. */
export function LeaveOutDialog({ entity, chosen, count, name, running, onClose, onDone }: {
  entity: Entity; chosen: Chosen; count: number; name?: string | undefined; running: boolean;
  /** refused: the records are not as they were shown (someone else changed them, or a Make live ran). */
  onClose: (refused: boolean) => void; onDone: (done: Change) => void;
}) {
  const client = useQueryClient();
  const body = { entity, ...chosen };
  const check = useQuery({
    queryKey: ["jobadder", "leave-out-check", body],
    queryFn: async () => {
      try {
        return unwrap(await api.POST("/v1/jobadder/transfer/waiting/leave-out/check", { body }));
      } catch (e) {
        void reread(client, e); // the list shown is not as it is now
        throw e;
      }
    },
    gcTime: 0, refetchOnWindowFocus: false,
  });
  const leave = useLeaveOut();
  const error = leave.error ?? check.error;
  const refused = error instanceof ApiError && (error.code === "JOBADDER_NOT_WAITING" || error.code === "JOBADDER_WAITING_CHANGED");
  const close = () => { if (!leave.isPending) onClose(refused); }; // once asked for, it is done: stays to say so
  const it = count === 1 && entity !== "contacts";
  return (
    <QuickAddDialog title={`Leave out ${name ?? countOf(count, entity)}?`} onClose={close}>
      <div className="jobadder-waiting-details">
        {check.isPending && <p className="muted" role="status">Checking what goes with {count === 1 ? "it" : "them"}…</p>}
        {check.data && goesWith(entity, check.data).map((line) => <p key={line}>{line}</p>)}
        <p>Nothing is deleted. {it ? "It stays in the archive and you can put it back." : "They stay in the archive and you can put them back."}</p>
        <ErrorMessage error={error} />
        {running && <p className="muted small">{RUN_GOING}</p>}
        <div className="row">
          <button type="button" className="primary" disabled={!check.data || leave.isPending || refused || running}
            onClick={() => { leave.mutate(body, { onSuccess: onDone }); }}>{leave.isPending ? "Leaving out…" : "Leave out"}</button>
          <button type="button" disabled={leave.isPending} onClick={close}>{refused ? "Close" : "Cancel"}</button>
        </div>
      </div>
    </QuickAddDialog>
  );
}

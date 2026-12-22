// A record of the Waiting list (1.254.0), opened from its row: what the list
// shows, then every field of JobAdder's record in its order. Never pay or
// fees, nor anything about a candidate deleted for good: the server leaves
// them out.
import { useQuery } from "@tanstack/react-query";

import { api, unwrap } from "../../api/client";
import { formatDay } from "../../labels";
import { ErrorMessage } from "../ErrorMessage";
import { QuickAddDialog } from "../QuickAddDialog";
import { fieldPath } from "./jobadder";
import { waitingKey } from "./waitingQuery";
import { BucketCell, history, type Item, Notes } from "./WaitingBucket";
import "./archive.css";

const KIND: Record<Item["entity"], string> = { companies: "Company", contacts: "Contact", jobs: "Job", placements: "Placement" };

export function WaitingDetails({ item, onClose }: { item: Item; onClose: () => void }) {
  const detail = useQuery({
    queryKey: [...waitingKey, "record", item.id],
    queryFn: async ({ signal }) => unwrap(await api.GET("/v1/jobadder/transfer/waiting/{recordId}", { signal, params: { path: { recordId: item.id } } })),
  });
  const it = detail.data?.item ?? item;
  const facts: [string, string | null][] = [
    ["Company", it.company], ["Position", it.position], ["Job", it.job], ["Email", it.email], ["Phone", it.phone],
    ["Website", it.website], ["Industry", it.industry], ["Location", it.location], ["Status", it.status],
    [it.entity === "placements" ? "Starts" : "Made", it.date ? new Date(it.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : null],
    ["Last active", it.lastActive ? formatDay(it.lastActive) : null], ["Jobs", history(it) || null],
    ["JobAdder id", it.jobadderId],
  ];
  return (
    <QuickAddDialog title={`${KIND[it.entity]}: ${it.name}`} onClose={onClose}>
      <div className="jobadder-waiting-details">
        {it.entity === "contacts" && <p><BucketCell item={it} /></p>}
        {(it.stays ?? it.forgotten) && <p><Notes item={it} /></p>}
        <dl className="jobadder-import-facts">
          {facts.filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: "contents" }}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <h4>Every field in JobAdder’s record</h4>
        <p className="muted small">As JobAdder sent it. Pay and fees are never shown here{it.forgotten ? ", nor anything about a candidate deleted for good" : ""}.</p>
        <ErrorMessage error={detail.error} />
        {detail.isPending && <p className="muted">Loading…</p>}
        {detail.data && (
          <dl className="archive-fields">
            {detail.data.fields.map((f, i) => <div key={i} style={{ display: "contents" }}><dt>{fieldPath(f.path) || "(the record)"}</dt><dd>{f.value || "—"}</dd></div>)}
          </dl>
        )}
        <div className="row"><button type="button" onClick={onClose}>Close</button></div>
      </div>
    </QuickAddDialog>
  );
}

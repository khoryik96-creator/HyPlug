// Beside the CV, what is known of its person: Details, Notes, Activity and Jobs.
import type { Permission, Schemas } from "../../api/client";
import { type SideTab, SideTabs } from "../../components/list/beside/SideTabs";
import { SideDetails } from "./SideDetails";
import { SideJobs } from "./SideJobs";
import { useTheirJobs } from "./theirs";

export function SidePanel({ candidate: c, permissions, tab, onTab, mayClose }: {
  candidate: Schemas["CandidateSummary"]; permissions: Permission[]; tab: SideTab; onTab: (tab: SideTab) => void;
  /** Whether a part of the page may close: asked when something typed there is not saved. */
  mayClose: (part: Element | null) => boolean;
}) {
  const jobs = useTheirJobs(c.id, permissions).live.length;
  return (
    <SideTabs kind="candidate" id={c.id} name={c.fullName} permissions={permissions} tab={tab} onTab={onTab} mayClose={mayClose}
      details={<SideDetails candidate={c} permissions={permissions} onTab={onTab} />}
      jobs={permissions.includes("pipeline:read") ? { content: <SideJobs candidateId={c.id} permissions={permissions} />, count: jobs } : undefined} />
  );
}

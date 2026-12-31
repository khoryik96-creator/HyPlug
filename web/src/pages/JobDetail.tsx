import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, unwrap } from "../api/client";
import { applicationsKey, jobKey } from "../api/keys";
import { BuildingIcon, EditIcon, IconActions, IconButton, PersonIcon } from "../components/ActionIcons";
import { ErrorMessage } from "../components/ErrorMessage";
import { useTabName } from "../components/openRecords";
import { Timeline } from "../components/Timeline";
import { InterviewPrepPanel } from "../components/interviewprep/InterviewPrepPanel";
import { InterviewQuestions } from "../components/interviewprep/InterviewQuestions";
import { JobAds } from "../components/JobAds";
import { useJobBriefs } from "../components/jobbrief/briefsRead";
import { JobBriefs } from "../components/jobbrief/JobBriefs";
import { MarketMap } from "../components/MarketMap";
import { JdFiles } from "../components/JdFiles";
import { RecordFiles } from "../components/RecordFiles";
import { JobDescriptionView } from "../components/JobDescriptionView";
import { JobForm } from "../components/JobForm";
import { JobRetainer } from "../components/JobRetainer";
import { JobStatusSelect } from "../components/JobStatusSelect";
import { JobSalaryPanel } from "../components/JobSalaryPanel";
import { Owner } from "../components/Owner";
import { RecordGrip } from "../components/bola/RecordGrip";
import { PipelineBoard } from "../components/PipelineBoard";
import { PossibleCandidates } from "../components/possible/PossibleCandidates";
import type { LinkCandidate } from "../components/shortlists/ClientLinkForm";
import { ClientShortlists, useClientShortlists } from "../components/shortlists/ClientShortlists";
import { type Section, SectionTabs } from "../components/SectionTabs";
import { countryName, formatDay } from "../labels";
import { useFieldSettings } from "../components/useFieldSettings";
import { hashParam } from "../hashQuery";
import { useRememberedSection } from "../components/rememberedSection";

type JobTab = "activity" | "details" | "brief" | "ads" | "market" | "money" | "interview" | "links";

// Tabs a link may open (?tab=): the bell's "Blind ad ready" and "Ad published" open the ads, a client's answer the client
// links, a note's mention or reminder the activity (over the section last open there, 1.204.1), Bola the job brief.
const LINKED: JobTab[] = ["activity", "brief", "ads", "links"];

/** One job: the pipeline on top, the rest in tabs. Render it with key={id} so edit state never carries over. */
export function JobDetail({ id, permissions }: { id: string; permissions: Permission[] }) {
  const [editing, setEditing] = useState(false);
  // A link to a tab (?tab=: the bell's ads, a client's answer): there at once. Else the section last open on it (1.204.0).
  const [tab, setTab] = useRememberedSection<JobTab>(`job:${id}`, LINKED.find((t) => t === hashParam("tab")) ?? null, "activity");
  const [linkFor, setLinkFor] = useState<LinkCandidate[] | null>(null);
  const canShare = permissions.includes("shortlists:share");
  const links = useClientShortlists(id, canShare); // their count on the tab
  const canReadCalls = permissions.includes("notes:read") && permissions.includes("contacts:read"); // calls with the client's contacts
  const briefs = useJobBriefs(id, canReadCalls); // how many the job uses, on the tab
  const fs = useFieldSettings();
  const queryClient = useQueryClient();
  const job = useQuery({
    queryKey: jobKey(id),
    queryFn: async () => unwrap(await api.GET("/v1/jobs/{jobId}", { params: { path: { jobId: id } } })),
  });
  // Its tab, by the job title (and the client).
  useTabName(`#/jobs/${id}`, job.data && [job.data.title, job.data.companyName].filter(Boolean).join(" · "));
  const j = job.data;
  if (!j) return job.error ? <ErrorMessage error={job.error} /> : <p className="muted">Loading…</p>;

  const facts = [
    [j.location, j.country ? countryName(j.country) : null].filter(Boolean).join(", "),
    j.workType ? fs.label("work_type", j.workType) : null,
    j.workArrangement ? fs.label("work_arrangement", j.workArrangement) : null,
    `${String(j.openings)} opening${j.openings === 1 ? "" : "s"}`,
    `intake ${formatDay(j.intakeDate)}`,
  ].filter(Boolean).join(" · ");
  const sections: Section<JobTab>[] = [
    { id: "activity", label: "Notes & activity", content: <Timeline subjectType="job" subjectId={j.id} permissions={permissions} /> },
    { id: "details", label: "Job details", content: (
      <section className="panel" aria-label="Job details">
        <p>{facts}</p>
        <JobDescriptionView jobId={j.id} pasted={j.description} />
        <JdFiles jobId={j.id} permissions={permissions} />
        <RecordFiles of="job" id={j.id} permissions={permissions} title="Other files" />
      </section>
    ) },
    ...(canReadCalls ? [{ id: "brief" as const, label: "Job brief", count: briefs.data?.filter((c) => c.used).length || undefined,
      content: <JobBriefs job={j} permissions={permissions} /> }] : []),
    { id: "ads", label: "Job ads", content: <JobAds job={j} canEdit={permissions.includes("jobs:update")} /> },
    { id: "market", label: "Market map", content: <MarketMap jobId={j.id} permissions={permissions} /> },
    { id: "money", label: "Budget & retainer", content: <>
      <JobSalaryPanel job={j} canEdit={permissions.includes("jobs.salary:update")} />
      <JobRetainer jobId={j.id} permissions={permissions} />
    </> },
    ...(permissions.includes("interview_prep:read") ? [{ id: "interview" as const, label: "Interview insights", content: <>
      <InterviewQuestions jobId={j.id} canManage={permissions.includes("interview_prep:manage")} />
      <InterviewPrepPanel jobId={j.id} jobTitle={j.title} canManage={permissions.includes("interview_prep:manage")} />
    </> }] : []),
    // The pipeline's "Client link for N" opens it with those chosen.
    ...(canShare ? [{ id: "links" as const, label: "Client links", count: links.data?.length || undefined,
      content: <ClientShortlists jobId={j.id} contactName={j.contactName} canEmail={permissions.includes("emails:send")}
        start={linkFor} onStarted={() => { setLinkFor(null); }} /> }] : []),
  ];

  return (
    <main className="list-page">
      <nav className="crumbs" aria-label="Breadcrumb">
        <a href="#/jobs">← Jobs</a>
      </nav>
      {job.error && (
        <ErrorMessage error={job.error}>
          <p className="muted">Showing the version loaded earlier.</p>
        </ErrorMessage>
      )}
      <div className="row spread job-head">
        <div className="job-head-text">
          <div className="row job-title">
            <h2>{j.title}<RecordGrip record={{ kind: "job", id: j.id, label: j.title }} canAsk={permissions.includes("assistant:use")} /></h2>
            <JobStatusSelect job={j} canChange={permissions.includes("jobs:update") && !editing} />
          </div>
          <div className="job-meta">
            <span title="Client"><BuildingIcon /><a href={`#/companies/${j.companyId}`}>{j.companyName}</a></span>
            {j.contactId && <span title="Contact"><PersonIcon /><a href={`#/contacts/${j.contactId}`}>{j.contactName}</a></span>}
            {j.importedFrom && <span className="pill" title="Imported from JobAdder: its status there, as written">
              From JobAdder{j.sourceStatus ? ` · ${j.sourceStatus}` : ""}</span>}
            <Owner chip what="job" ownerId={j.ownerId} ownerName={j.ownerName} canChange={permissions.includes("jobs:update")}
              save={async (ownerId) => {
                unwrap(await api.PUT("/v1/jobs/{jobId}/owner", { params: { path: { jobId: j.id } }, body: { ownerId } }));
                await queryClient.invalidateQueries({ queryKey: jobKey(j.id) });
                await queryClient.invalidateQueries({ queryKey: applicationsKey }); // who sees its candidates may change
              }} />
          </div>
        </div>
        {permissions.includes("jobs:update") && !editing && (
          <IconActions label="Job actions"><IconButton label="Edit job" icon={<EditIcon />} onClick={() => { setEditing(true); }} /></IconActions>
        )}
      </div>
      {editing && <JobForm job={j} onDone={() => { setEditing(false); }} />}
      {permissions.includes("pipeline:read") && (
        <PipelineBoard jobId={j.id} canUpdate={permissions.includes("pipeline:update")} permissions={permissions}
          onClientLink={canShare ? (people) => {
            setLinkFor(people);
            setTab("links");
            window.setTimeout(() => { showUnderBars(document.getElementById("job-tab-links")); }, 0); // the link started under the tab row
          } : undefined}>
          <PossibleCandidates jobId={j.id} permissions={permissions} />
        </PipelineBoard>
      )}
      <SectionTabs name="job" label="Job sections" sections={sections} active={tab} onChange={setTab} />
    </main>
  );
}

/**
 * Scrolls a tab to just under the bars kept at the top (the top bar, the open records; taller on a phone),
 * and the tab row sideways when it runs past the screen's edge (a phone), so the tab shows.
 */
function showUnderBars(el: HTMLElement | null) {
  if (!el) return;
  const tab = el.getBoundingClientRect();
  const row = el.parentElement;
  const edges = row?.getBoundingClientRect();
  if (row && edges && (tab.right > edges.right || tab.left < edges.left)) row.scrollLeft += tab.left - edges.left;
  const bars = [".topbar", ".open-tabs"].reduce((sum, s) => sum + (document.querySelector<HTMLElement>(s)?.offsetHeight ?? 0), 0);
  window.scrollTo({ top: window.scrollY + tab.top - bars - 8, behavior: "smooth" });
}

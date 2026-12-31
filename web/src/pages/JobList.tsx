import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useState } from "react";
import { GlobeIcon, IconButton, PlusIcon } from "../components/ActionIcons";
import { careersUrl } from "../careersRoute";

import { api, type Schemas, unwrap } from "../api/client";
import { jobsKey } from "../api/keys";
import { downloadExport } from "../api/files";
import { ExportButton } from "../components/ExportButton";
import { ErrorMessage } from "../components/ErrorMessage";
import { handJd, onJdHanded, seeJd, seeLead, takeJd, takeLead } from "../components/jdHandover";
import { JD_TYPES } from "../components/JdDrop";
import { DropHint, usePageDrop } from "../components/PageDrop";
import { JobForm } from "../components/JobForm";
import { Change } from "../components/heat";
import { attention, JobProgressTable, useJobProgress } from "../components/JobProgressTable";
import { JOB_STATUS, keysOf, OPEN_STAGES } from "../labels";
import { hashParam } from "../hashQuery";

type StatusFilter = "" | Schemas["JobStatus"];
type Whose = "mine" | "all";

type Progress = Schemas["JobProgress"];
const DAY = 86_400_000;

/** The numbers over the jobs shown: like the dashboard's, for these jobs only. */
function JobNumbers({ jobs, progress }: { jobs: Schemas["JobOrderSummary"][]; progress: Map<string, Progress> }) {
  const [now] = useState(() => Date.now());
  const open = jobs.filter((j) => j.status === "open");
  const ps = jobs.map((j) => progress.get(j.id)).filter((p): p is Progress => !!p);
  const add = (f: (p: Progress) => number) => ps.reduce((n, p) => n + f(p), 0);
  const inPlay = add((p) => OPEN_STAGES.filter((s) => s !== "placed").reduce((n, s) => n + p.stageCounts[s], 0));
  const waiting = add((p) => p.waiting);
  const offers = add((p) => p.stageCounts.offer);
  const placed = add((p) => p.stageCounts.placed);
  const newThisWeek = open.filter((j) => now - Date.parse(j.createdAt) < 7 * DAY).length;
  const avgOpen = open.length ? Math.round(open.reduce((n, j) => n + (now - Date.parse(j.createdAt)) / DAY, 0) / open.length) : 0;
  return (
    <div className="kpis five" role="group" aria-label="Job numbers">
      <div className="kpi"><span className="kpi-label">Open jobs</span><strong>{open.length}</strong><Change by={newThisWeek} text="{n} new this week" /></div>
      <div className="kpi"><span className="kpi-label">Candidates in play</span><strong>{inPlay}</strong><span className="kpi-note">applied to offer</span></div>
      <div className="kpi"><span className="kpi-label">Waiting over 7 days</span><strong>{waiting}</strong>
        <span className={waiting > 0 ? "kpi-note warn" : "kpi-note"}>{waiting > 0 ? "look at these first" : "nobody waiting"}</span></div>
      <div className="kpi"><span className="kpi-label">Offers out</span><strong>{offers}</strong><span className="kpi-note">{placed} placed</span></div>
      <div className="kpi"><span className="kpi-label">Average time open</span><strong>{avgOpen === 1 ? "1 day" : `${String(avgOpen)} days`}</strong>
        <span className="kpi-note">of the open jobs</span></div>
    </div>
  );
}

/** Search, filter and add jobs. Opens on the person's own open jobs, always (1.307.0), with their numbers on top. */
export function JobList({ canCreate, canExport = false }: { canCreate: boolean; canExport?: boolean }) {
  const [q, setQ] = useState(() => hashParam("q")); // a search from the dashboard
  const [status, setStatus] = useState<StatusFilter>(() => (hashParam("q") ? "" : "open")); // a search looks at every job
  // A job description handed over from an email ("Create job"): the Add job form opens with it.
  const [handed, setHanded] = useState(seeJd);
  // A job lead handed over ("Create job from this lead", 1.188.0): the Add job form opens filled in from it.
  const [lead, setLead] = useState(seeLead);
  const [adding, setAdding] = useState(handed !== null || lead !== null);
  // Taken once Jobs shows. One handed over while it is open: the form opens with it, or the open one reads it (what was typed stays).
  useEffect(() => {
    const take = () => {
      const file = takeJd();
      if (file) { setHanded(file); setAdding(true); }
      const from = takeLead();
      if (from) { setLead(from); setAdding(true); }
    };
    take();
    return onJdHanded(take);
  }, []);
  const [whose, setWhose] = useState<Whose>(() => (hashParam("q") ? "all" : "mine")); // a search looks at everyone's
  const [needy, setNeedy] = useState(false); // of those, only the ones that need attention
  // A job description dropped anywhere on Jobs (from the computer, or the WhatsApp app): Add job, filled in from it.
  const drop = usePageDrop(JD_TYPES, (files) => { if (files[0]) handJd(files[0]); }, canCreate, "Drop the JD to add a job from it");
  const mine = whose === "mine";
  const list = useQuery({
    queryKey: [...jobsKey, q, status, mine],
    queryFn: async () => {
      const query: { q?: string; status?: Schemas["JobStatus"]; mine?: boolean; limit: number } = { limit: 100 };
      if (q.trim()) query.q = q.trim();
      if (status) query.status = status;
      if (mine) query.mine = true;
      return unwrap(await api.GET("/v1/jobs", { params: { query } }));
    },
  });
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")) });
  const jobs = list.data?.items ?? [];
  const progress = useJobProgress(jobs.map((j) => j.id));
  const needing = jobs.filter((j) => attention(j, progress.data?.get(j.id)) !== null);
  const shown = needy ? needing : jobs;
  const all = status === "open" ? "All open" : "All";
  const none: ReactNode = needy ? "Nothing needs attention."
    : mine ? <>{q || (status && status !== "open") ? "None of your jobs match." : status ? "You have no open jobs." : "You have no jobs yet."}{" "}
      <button type="button" className="link" onClick={() => { setWhose("all"); }}>{q ? "Look in all jobs" : status === "open" ? "See all open jobs" : "See all jobs"}</button></>
      : q || status ? "No jobs match." : "No jobs yet.";

  return (
    <main className="list-page" {...drop.props}>
      {drop.overlay}
      <div className="row spread">
        <h2>Jobs</h2>
        <div className="list-tools">
        <div className="row">
          <input aria-label="Search jobs" placeholder="Search jobs" value={q} onChange={(e) => { setQ(e.target.value); }} />
          <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); }}>
            <option value="">All statuses</option>
            {keysOf(JOB_STATUS).map((s) => <option key={s} value={s}>{JOB_STATUS[s]}</option>)}
          </select>
          {canExport && <ExportButton what="jobs" run={(format) => {
            const query = new URLSearchParams({ format });
            if (q.trim()) query.set("q", q.trim());
            if (status) query.set("status", status);
            if (mine) query.set("mine", "true");
            if (needy) for (const j of shown) query.append("ids", j.id); // only those needing attention
            return downloadExport(`/v1/jobs/export?${query.toString()}`);
          }} />}
          {canCreate && !adding && <IconButton label="Add job" icon={<PlusIcon />} className="icon-primary" onClick={() => { setAdding(true); }} />}
        </div>
        {/* Under the + that adds a job, the other way to add one. */}
        {canCreate && !adding && <DropHint accept={JD_TYPES} label="Drop a JD anywhere to add a job" multiple={false} what="JD" onPick={drop.take} skipped={drop.skipped} />}
        </div>
      </div>
      {adding && (
        // Closed (cancelled or saved), its JD goes with it: the next Add job starts blank.
        <JobForm key={lead?.leadId ?? "new"} job={null} jdFile={handed} lead={lead} onDone={() => { setAdding(false); setHanded(null); setLead(null); }}
          onSaved={(j) => { window.location.hash = `#/jobs/${j.id}`; }} />
      )}
      <div className="row job-views">
        <div className="segmented" role="group" aria-label="Which jobs">
          {([["mine", "Mine"], ["all", all]] as const).map(([v, label]) => (
            <button key={v} type="button" className={whose === v ? "on" : undefined} aria-pressed={whose === v} onClick={() => { setWhose(v); }}>{label}</button>
          ))}
        </div>
        <button type="button" className="needs-toggle" aria-pressed={needy} onClick={() => { setNeedy(!needy); }}>Needs attention {needing.length}</button>
        {/* The company's whole careers page, every ad on it (1.152.0); a job's own ad is on the job's Job ads. */}
        {me.data && <a className="button small-button careers-link" href={careersUrl(window.location.origin, me.data.tenant.careersSlug)} target="_blank" rel="noreferrer">
          <GlobeIcon /> Careers page</a>}
      </div>
      <ErrorMessage error={list.error} />
      {list.data && progress.data && <JobNumbers jobs={shown} progress={progress.data} />}
      {list.data && (
        <JobProgressTable jobs={shown} progress={progress.data} empty={none} />
      )}
    </main>
  );
}

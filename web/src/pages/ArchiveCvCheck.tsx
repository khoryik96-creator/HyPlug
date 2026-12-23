// The archive's CV check (1.206.0), for owners and admins: Read the
// archive's CVs (each archive person's newest résumé, read in the background
// by HyPlug's CV reader: the free rules, and the paid AI only for as many as
// are chosen, CvAiChoice; nobody becomes a candidate), how far the reading is,
// and what it sorted, in groups with counts: names that don't match their CV
// first (nothing changes until accepted), then the fixes Bring into HyPlug
// will use (undone here while they are in the archive).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { ErrorMessage } from "../components/ErrorMessage";
import { CvCheckGroup } from "../components/jobadder/CvCheckGroup";
import { CvAiChoice, type CvAiTyped } from "../components/jobadder/CvAiChoice";
import { chosenCvs, cvAiKey, getCvAi } from "../components/jobadder/cvAi";
import { cvCheckKey, getCvCheck, orderGroups, readArchiveCvs } from "../components/jobadder/cvCheck";
import { useTabName } from "../components/openRecords";
import type { Schemas } from "../api/client";
import "../components/jobadder/archive.css";

const LOOK_AGAIN_MS = 5000;

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** How far the reading is, in a line. */
export function progressText(c: Schemas["JobadderCvCheck"]): string {
  const parts = [
    `${count(c.people, "person", "people")} in the archive, ${c.withResume.toLocaleString("en-GB")} with files of their own`,
    `${count(c.read, "résumé", "résumés")} read`,
  ];
  if (c.reading > 0) parts.push(`${c.reading.toLocaleString("en-GB")} being read`);
  if (c.failed > 0) parts.push(`${c.failed.toLocaleString("en-GB")} could not be read`);
  return parts.join(" · ");
}

/** What a run queued, in words. */
export function queuedText(q: Schemas["JobadderCvReadQueued"]): string {
  const left = [
    q.alreadyRead > 0 && `${count(q.alreadyRead, "person read before is", "people read before are")} left as read`,
    q.noResume > 0 && `${count(q.noResume, "person has", "people have")} no résumé`,
    q.tooLarge > 0 && `${count(q.tooLarge, "résumé is", "résumés are")} too large to read`,
  ].filter(Boolean);
  const ai = q.withAi > 0 ? `, ${q.withAi.toLocaleString("en-GB")} of them by the AI too` : "";
  const head = q.queued > 0 ? `${count(q.queued, "résumé", "résumés")} queued to be read${ai}.` : "Nothing new to read.";
  return left.length > 0 ? `${head} ${left.join("; ")}.` : head;
}

export function ArchiveCvCheck() {
  useTabName("#/jobadder/cv-check", "Archive CV check");
  const client = useQueryClient();
  const [again, setAgain] = useState(false);
  const check = useQuery({
    queryKey: [...cvCheckKey, "summary"],
    queryFn: getCvCheck,
    refetchInterval: (q) => ((q.state.data?.reading ?? 0) > 0 ? LOOK_AGAIN_MS : false),
  });
  const c = check.data;
  const [aiTyped, setAiTyped] = useState<CvAiTyped>(null);
  const ai = useQuery({ queryKey: cvAiKey, queryFn: getCvAi, refetchInterval: (c?.reading ?? 0) > 0 ? LOOK_AGAIN_MS : false });
  const typed = ai.data?.on && ai.data.maxCvs > 0 ? aiTyped : null; // used up meanwhile: the free rules read them all
  const aiCvs = typed === null || !ai.data ? null : chosenCvs(typed, ai.data);
  const read = useMutation({
    mutationFn: () => readArchiveCvs(again, aiCvs ?? undefined),
    onSuccess: () => { setAiTyped(null); return client.invalidateQueries({ queryKey: cvCheckKey }); },
  });
  const groups = c ? orderGroups(c.groups) : [];
  return (
    <main className="roomy cv-check">
      <a href="#/candidates">← Candidates</a>
      <h1>Archive CV check</h1>
      <p className="muted">
        Each JobAdder archive person&apos;s newest résumé, read by HyPlug&apos;s CV reader and compared with what JobAdder has.
        Fixes are used when someone is brought into HyPlug; a name that doesn&apos;t match their CV changes nothing until you accept it.
        JobAdder&apos;s record stays as it was, and search still finds them by JobAdder&apos;s name.
      </p>
      <section className="panel" aria-label="Reading the résumés">
        <div className="row spread">
          <span>{c ? progressText(c) : check.error ? "" : "Loading…"}</span>
          <span className="row">
            <label className="row small"><input type="checkbox" checked={again} onChange={(e) => { setAgain(e.target.checked); }} /> Read again those read before</label>
            <button type="button" className="primary" disabled={read.isPending || (typed !== null && aiCvs === null)} onClick={() => { read.mutate(); }}>
              {read.isPending ? "Queuing…" : "Read the archive's CVs"}
            </button>
          </span>
        </div>
        {ai.data && <CvAiChoice ai={ai.data} typed={typed} onType={setAiTyped} disabled={read.isPending} />}
        {ai.error && <ErrorMessage error={ai.error} />}
        {read.data && <p role="status" className="small">{queuedText(read.data)}</p>}
        {(c?.reading ?? 0) > 0 && <p className="muted small">Résumés are read in the background; this page updates as they are.</p>}
        {read.error && <ErrorMessage error={read.error} />}
        {check.error && <ErrorMessage error={check.error} />}
      </section>
      {c && c.read > 0 && groups.length === 0 && <p className="panel">Every résumé read agrees with JobAdder: nothing to fix.</p>}
      {groups.map((g, i) => (
        <CvCheckGroup key={`${g.field} ${g.kind} ${g.state}`} group={g} startOpen={i === 0 && g.kind === "conflict"} />
      ))}
    </main>
  );
}

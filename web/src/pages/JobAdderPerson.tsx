// A person kept in the JobAdder archive (1.196.0), read-only: their record
// exactly as it was extracted (every field, in its order), their pay only
// for roles that see salaries, the jobs they were on, their notes and files,
// and Bring into HyPlug.
// Once brought in, the page links to the candidate they are. Before, it says
// whether they are in HyPlug already, and lists the other records JobAdder
// kept of the same person (1.205.0).
// What their résumé says beside JobAdder's fields (the CV check, 1.206.0)
// is under Bring into HyPlug.
import { useMutation, useQuery } from "@tanstack/react-query";

import { api, type Permission, type Schemas, unwrap } from "../api/client";
import { downloadFrom } from "../api/files";
import { jobadderPersonKey } from "../api/keys";
import { ErrorMessage } from "../components/ErrorMessage";
import { AlsoInJobAdder } from "../components/jobadder/AlsoInJobAdder";
import { BringIn } from "../components/jobadder/BringIn";
import { CvCheckPanel } from "../components/jobadder/CvCheckPanel";
import { nameFromCv, personCvCheckQuery } from "../components/jobadder/cvCheck";
import { InHyPlugBadge } from "../components/jobadder/InHyPlug";
import { archiveBadge, archiveDay, fieldPath } from "../components/jobadder/jobadder";
import { useTabName } from "../components/openRecords";
import { fileSize } from "./Backups";
import "../components/jobadder/archive.css";

type Person = Schemas["JobadderPerson"];
type File = Schemas["JobadderFile"];

function Fields({ fields }: { fields: Schemas["JobadderField"][] }) {
  return (
    <dl className="archive-fields">
      {fields.map((f, i) => <div key={i} style={{ display: "contents" }}><dt>{fieldPath(f.path) || "(the record)"}</dt><dd>{f.value || "—"}</dd></div>)}
    </dl>
  );
}

function Files({ personId, files }: { personId: string; files: File[] }) {
  const download = useMutation({ mutationFn: (f: File) => downloadFrom(`/v1/jobadder/people/${personId}/files/${f.id}`, f.fileName, f.contentType) });
  return (
    <>
      <ul className="archive-files">
        {files.map((f) => (
          <li key={f.id}>
            <button type="button" className="link" onClick={() => { download.mutate(f); }}>{f.fileName}</button>
            {f.kind && <span className="badge">{f.kind}</span>}
            <span className="muted small">{fileSize(f.sizeBytes)}</span>
          </li>
        ))}
      </ul>
      {download.error && <ErrorMessage error={download.error} />}
    </>
  );
}

/** The jobs JobAdder had them on, and how far they got, in its words (1.286.0). */
function Applications({ person }: { person: Person }) {
  if (person.applicationsRestricted) return <p className="muted">Hidden: your role does not see who is on which job.</p>;
  if (person.applications.length === 0) return <p className="muted">On no job in JobAdder.</p>;
  return (
    <ul className="archive-applications">
      {person.applications.map((a) => {
        const title = a.jobTitle ?? "A job with no title";
        const about = [a.addedAt && `Added ${archiveDay(a.addedAt)}`, a.updatedAt && a.updatedAt !== a.addedAt && `last changed ${archiveDay(a.updatedAt)}`,
          a.source && `source: ${a.source}`, a.jobReference && `reference ${a.jobReference}`].filter(Boolean).join(" · ");
        return (
          <li key={a.id}>
            <span>{a.jobId ? <a href={`#/jobs/${a.jobId}`}>{title}</a> : <strong>{title}</strong>}{a.company && ` · ${a.company}`}</span>
            {a.status && <span className="badge">{a.status}</span>}
            {a.onJob && <span className="badge archive-here">On this job in HyPlug</span>}
            {about && <span className="muted small">{about}</span>}
          </li>
        );
      })}
    </ul>
  );
}

function Notes({ person }: { person: Person }) {
  if (person.notesRestricted) return <p className="muted">Hidden: your role does not read notes.</p>;
  if (person.notes.length === 0) return <p className="muted">No notes in their record.</p>;
  return (
    <>
      {person.notes.map((n) => {
        const files = person.files.filter((f) => f.noteId === n.id);
        return (
          <article key={n.id} className="archive-note">
            <div className="muted small">{[n.kind, n.author, n.notedAt && archiveDay(n.notedAt)].filter(Boolean).join(" · ")}</div>
            {n.subject && <strong>{n.subject}</strong>}
            <p className="archive-note-body">{n.body ?? ""}</p>
            {files.length > 0 && <Files personId={person.id} files={files} />}
          </article>
        );
      })}
    </>
  );
}

export function JobAdderPerson({ id, permissions }: { id: string; permissions: Permission[] }) {
  const person = useQuery({
    queryKey: jobadderPersonKey(id),
    queryFn: async () => unwrap(await api.GET("/v1/jobadder/people/{personId}", { params: { path: { personId: id } } })),
  });
  useTabName(`#/jobadder/${id}`, person.data?.fullName);
  const p = person.data;
  const check = useQuery({ ...personCvCheckQuery(id), enabled: Boolean(p && !p.filesRestricted) });
  const cvName = nameFromCv(check.data);
  if (!p) return person.error ? <main className="roomy"><a href="#/candidates">← Candidates</a><ErrorMessage error={person.error} /></main> : <p className="muted">Loading…</p>;
  const own = p.files.filter((f) => !f.noteId);
  const work = [p.currentTitle, p.currentEmployer].filter(Boolean).join(" · ");
  const contact = [p.email, p.phone].filter(Boolean).join(" · ");
  return (
    <main className="roomy">
      <a href="#/jobadder">← JobAdder archive</a>
      <header className="archive-head">
        <h1>{p.fullName} <span className="badge jobadder">{archiveBadge(p.lastActiveAt)}</span></h1>
        {cvName && !p.candidateId && <div>Will be brought into HyPlug as <strong>{cvName}</strong>, the name on their CV</div>}
        {work && <div>{work}</div>}
        {contact && <div className="muted">{contact}</div>}
        {!p.candidateId && <InHyPlugBadge match={p.inHyplug} />}
      </header>
      <BringIn person={p} canBring={permissions.includes("candidates:create")} name={cvName ? (p.candidateId ? "them" : cvName) : p.fullName} />
      {!p.filesRestricted && <CvCheckPanel personId={p.id} brought={Boolean(p.candidateId)} canManage={permissions.includes("jobadder.cv_check:manage")} />}
      <AlsoInJobAdder alike={p.alsoInJobadder} />
      <p className="panel archive-readonly small">
        Kept exactly as it was in JobAdder (candidate {p.jobadderId}, imported on {archiveDay(p.importedAt)}): nothing here can be changed.
      </p>
      <section className="panel" aria-label="Their record">
        <h3>Their record</h3>
        <Fields fields={p.fields} />
      </section>
      <section className="panel" aria-label="Salary">
        <h3>Salary</h3>
        {p.compensationRestricted ? <p className="muted">Hidden: your role does not see salaries.</p>
          : p.compensation ? <Fields fields={p.compensation} /> : <p className="muted">None in their record.</p>}
      </section>
      <section className="panel" aria-label="Jobs">
        <h3>Jobs they were on{p.applications.length > 0 ? ` (${String(p.applications.length)})` : ""}</h3>
        <Applications person={p} />
      </section>
      <section className="panel" aria-label="Notes">
        <h3>Notes{p.notes.length > 0 ? ` (${String(p.notes.length)})` : ""}</h3>
        <Notes person={p} />
      </section>
      <section className="panel" aria-label="Files">
        <h3>Files</h3>
        {p.filesRestricted ? <p className="muted">Hidden: your role does not open CVs and files.</p>
          : own.length > 0 ? <Files personId={p.id} files={own} /> : <p className="muted">No files of their own.</p>}
      </section>
      <details className="panel">
        <summary>The record as extracted</summary>
        <pre className="archive-record">{p.record}</pre>
      </details>
    </main>
  );
}

// Making a client shortlist link: the chosen candidates, each with any one of
// their CVs (what it shows is said beside it), an optional note, how long
// the link works, and whether to email it to the job's hiring contact.
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../../api/client";
import { copyText } from "../CopyButton";
import { ErrorMessage } from "../ErrorMessage";
import { clientShortlistsKey } from "../../api/keys";
import { ClientCvChoice } from "./ClientCvChoice";
import { type ClientCv, clientCvsKey } from "./clientCvs";
import { NoteFields } from "./NoteFields";
import { stageLabel, useJobColumns } from "../stages/columns";

/** A candidate on the job, to put on a link. */
export type LinkCandidate = {
  applicationId: string; candidateId: string; name: string; stage: Schemas["Stage"];
  /** The job's own stage they are in, and its category (the job's stage names). */
  step?: string | null; category?: string | null;
};

export const DAYS = [7, 14, 30, 60, 90] as const;

export function ClientLinkForm({ jobId, people: chosen, contactName, canEmail, onClose }: {
  jobId: string; people: LinkCandidate[]; contactName?: string | null; canEmail: boolean; onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [people, setPeople] = useState(chosen);
  const columns = useJobColumns(jobId, people); // the job's own stage names
  // Approved goes to the job's first interview stage (as the server moves them).
  const interview = columns?.find((c) => c.stage === "interview")?.label ?? "Interview";
  const [cvOf, setCvOf] = useState<Record<string, string>>({});
  // "Hide their name" as ticked or unticked; as the server suggests for the CV until then.
  const [hideOf, setHideOf] = useState<Record<string, boolean | undefined>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  // Notes a salary was added to: only those who may see salaries read them on the job's links.
  const [withSalary, setWithSalary] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [days, setDays] = useState(14);
  const [email, setEmail] = useState(false);
  const [copied, setCopied] = useState(false);
  const lists = useQueries({
    queries: people.map((p) => ({
      queryKey: clientCvsKey(p.candidateId),
      queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/client-cvs", { params: { path: { candidateId: p.candidateId } } })),
    })),
  });
  // The CV picked, while it is still there; else the one the server suggests.
  const chosenCv = (p: LinkCandidate, i: number): ClientCv | undefined => {
    const list = lists[i]?.data;
    return list?.items.find((c) => c.documentId === cvOf[p.applicationId]) ?? list?.items.find((c) => c.documentId === list.suggestedId);
  };
  const hidden = (p: LinkCandidate, cv: ClientCv) => cv.kind === "blind" || (hideOf[p.applicationId] ?? cv.hidesName);
  const missing = people.filter((p, i) => lists[i]?.data && !chosenCv(p, i));
  const create = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/jobs/{jobId}/client-shortlists", {
      params: { path: { jobId } },
      body: {
        candidates: people.map((p, i) => {
          const cv = chosenCv(p, i);
          return {
            applicationId: p.applicationId, documentId: cv?.documentId ?? "", ...(cv && cv.kind !== "blind" && { hideName: hidden(p, cv) }),
            ...(notes[p.applicationId]?.trim() ? { note: notes[p.applicationId], ...(withSalary[p.applicationId] && { noteHasSalary: true }) } : {}),
          };
        }),
        expiresInDays: days, emailHiringContact: email, ...(message.trim() ? { message } : {}),
      },
    })),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: clientShortlistsKey(jobId) }); },
    // A CV deleted or binned meanwhile is refused: the list is read again.
    onError: async () => { await Promise.all(people.map((p) => queryClient.invalidateQueries({ queryKey: clientCvsKey(p.candidateId) }))); },
  });

  if (create.data) {
    const made = create.data;
    return (
      <section className="panel client-link" aria-label="Client link made">
        <h3>Link ready for the client</h3>
        <p>Copy it now and send it to the client: for safety it is shown only this once.</p>
        <div className="client-link-url">
          <input readOnly value={made.url} aria-label="Client link" onFocus={(e) => { e.target.select(); }} />
          <button type="button" className="primary" onClick={() => { void copyText(made.url).then(setCopied); }}>{copied ? "Copied ✓" : "Copy link"}</button>
        </div>
        {made.shortlist.emailedTo && <p className="muted small">Also emailed to {made.shortlist.emailedTo}.</p>}
        <p className="muted small">It works until {new Date(made.shortlist.expiresAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. The client&apos;s answers appear under Client links, and move each candidate on the pipeline.</p>
        <button type="button" onClick={onClose}>Done</button>
      </section>
    );
  }
  return (
    <section className="panel client-link" aria-label="New client link">
      <div className="row spread">
        <h3>Client link for {people.length} candidate{people.length === 1 ? "" : "s"}</h3>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
      <p className="muted small">
        The client sees only these candidates, each with the CV you choose: any of theirs. If it shows their email, phone or salary, that is said
        beside it. With a blind CV the client sees a reference instead of the name. They approve or reject each one, or ask you a question first; approved candidates move to {interview}, rejected ones
        to Rejected (client said no). They can change an answer for 30 minutes. The page shows them your name, email and phone (set your phone under Your account).
      </p>
      {people.length === 0 && <p className="warning">Choose candidates on the pipeline first.</p>}
      <table className="client-link-table">
        <thead><tr><th>Candidate</th><th>CV the client sees</th><th>Your note for the client <span className="muted">(optional)</span></th><th /></tr></thead>
        <tbody>
          {people.map((p, i) => {
            const list = lists[i];
            const cv = chosenCv(p, i);
            return (
              <tr key={p.applicationId}>
                <td><a href={`#/candidates/${p.candidateId}`}>{p.name}</a> <span className={`badge ${p.stage}`}>{stageLabel(p, columns, undefined)}</span></td>
                <td>
                  {list?.data && cv ? (
                    <ClientCvChoice name={p.name} reference={list.data.reference} cvs={list.data.items} cv={cv} hidden={hidden(p, cv)}
                      onChoose={(id) => { setCvOf({ ...cvOf, [p.applicationId]: id }); setHideOf({ ...hideOf, [p.applicationId]: undefined }); }}
                      onHide={(hide) => { setHideOf({ ...hideOf, [p.applicationId]: hide }); }} />
                  ) : list?.data ? (
                    <span className="warning small">No CV yet: add one on <a href={`#/candidates/${p.candidateId}`}>their page</a>.</span>
                  ) : list?.error ? <ErrorMessage error={list.error} /> : <span className="muted small">Loading CVs…</span>}
                </td>
                <td className="client-link-note">
                  <textarea aria-label={`Note for ${p.name}`} rows={2} maxLength={1000} value={notes[p.applicationId] ?? ""}
                    onChange={(e) => { setNotes({ ...notes, [p.applicationId]: e.target.value }); }} />
                  <NoteFields candidateId={p.candidateId} applicationId={p.applicationId} name={p.name} note={notes[p.applicationId] ?? ""}
                    blind={!!cv && hidden(p, cv)}
                    onChange={(note, salary) => {
                      setNotes((now) => ({ ...now, [p.applicationId]: note.slice(0, 1000) }));
                      if (salary) setWithSalary((now) => ({ ...now, [p.applicationId]: true }));
                    }} />
                </td>
                <td>{people.length > 1 && <button type="button" className="link" aria-label={`Leave out ${p.name}`}
                  onClick={() => { setPeople(people.filter((x) => x !== p)); }}>×</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <label className="field">Message to the client <span className="muted small">(optional, at the top of their page)</span>
        <textarea rows={2} maxLength={2000} value={message} onChange={(e) => { setMessage(e.target.value); }} />
      </label>
      <div className="row client-link-options">
        <label className="row">Link works for
          <select value={days} onChange={(e) => { setDays(Number(e.target.value)); }}>
            {DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </label>
        {canEmail && (
          <label className="row check">
            <input type="checkbox" checked={email} disabled={!contactName} onChange={(e) => { setEmail(e.target.checked); }} />
            {contactName ? `Also email it to ${contactName} (hiring contact)` : "Email it to the hiring contact (the job has none)"}
          </label>
        )}
      </div>
      <ErrorMessage error={create.error} />
      <div className="row">
        <button type="button" className="primary" disabled={create.isPending || people.length === 0 || missing.length > 0 || lists.some((l) => !l.data)}
          onClick={() => { create.mutate(); }}>{email ? "Make the link and email it" : "Make the link"}</button>
        {missing.length > 0 && <span className="warning small">Leave out {missing.map((p) => p.name).join(", ")} or add their CV first.</span>}
      </div>
    </section>
  );
}

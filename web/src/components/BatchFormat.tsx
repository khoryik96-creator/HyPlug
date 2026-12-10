// Formatting several candidates' CVs at once, CV Studio's way, with the same
// options: each one's newest CV they sent (PDF or Word). Those that cannot be
// formatted now are listed with the reason; the others are made in the
// background and appear on each candidate's page.
import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";
import { loadSummaryChoice, saveSummaryChoice, studioCvsKey, SummaryOptions } from "./FormatCv";
import { fieldErrors } from "./forms";

/** At most this many in one go (the API's limit). */
export const BATCH_MAX = 20;

export type BatchPerson = { candidateId: string; name: string };

/** Each person's documents (the cache FormatCv reads too), to see who has a formatted CV already. */
function useFormattedAlready(people: BatchPerson[], enabled: boolean) {
  const reads = useQueries({
    queries: people.map((p) => ({
      enabled,
      queryKey: ["documents", p.candidateId],
      queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}/documents", { params: { path: { candidateId: p.candidateId } } })).items,
    })),
  });
  return { pending: enabled && reads.some((r) => r.isPending), have: people.filter((_, i) => (reads[i]?.data ?? []).some((d) => d.source === "formatted")) };
}

export function BatchFormat({ people: chosen, onClose }: { people: BatchPerson[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const already = useFormattedAlready(chosen, chosen.length <= BATCH_MAX); // more cannot be sent: nobody's files are read
  // Some have a formatted CV already: asked whether to format those again too (1.161.0).
  const [asking, setAsking] = useState(false);
  const [skip, setSkip] = useState<string[]>([]);
  const people = chosen.filter((p) => !skip.includes(p.candidateId));
  const [form, setForm] = useState({ blind: false, neutralGender: false, correctLanguage: true, alignment: "left" as "left" | "justify" });
  const [summary, setSummary] = useState(loadSummaryChoice);
  const start = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/studio-cvs/batch", {
      body: {
        candidateIds: people.map((p) => p.candidateId),
        blind: form.blind, neutralGender: form.blind && form.neutralGender, correctLanguage: form.correctLanguage, alignment: form.alignment,
        summary: summary.write ? summary.length : "none",
        ...(summary.write ? { summaryFocus: summary.focus, ...(summary.direction.trim() ? { summaryDirection: summary.direction.trim() } : {}) } : {}),
      },
    })),
    onSuccess: async (out) => {
      saveSummaryChoice(summary);
      await Promise.all(out.items.filter((i) => i.started).map((i) => queryClient.invalidateQueries({ queryKey: studioCvsKey(i.candidateId) })));
    },
  });
  const nameOf = (id: string) => people.find((p) => p.candidateId === id)?.name ?? "A candidate";

  if (start.data) return <BatchResult items={start.data.items} nameOf={nameOf} onClose={onClose} />;
  const tooMany = people.length > BATCH_MAX;
  const none = people.length === 0; // the selection was cleared meanwhile
  return (
    <section className="panel batch-format" aria-label="Format CVs">
      <div className="row spread">
        <h3>Format {people.length} CV{people.length === 1 ? "" : "s"} CV Studio&apos;s way</h3>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
      <p className="muted small">
        Each candidate&apos;s newest CV they sent (PDF or Word) is formatted with these options, in the background. Anyone who cannot be
        formatted now (no CV, one being made already, no room for another formatted CV, 8 files already) is listed afterwards with the reason.
      </p>
      <p className="small batch-names">{people.map((p) => p.name).join(", ")}</p>
      <form className="form-grid" onSubmit={(e) => {
        e.preventDefault();
        if (tooMany || none) return;
        if (already.have.length > 0 && skip.length === 0 && !asking) { setAsking(true); return; }
        start.mutate();
      }}>
        <label className="row full">
          <input type="checkbox" checked={form.correctLanguage} onChange={(e) => { setForm({ ...form, correctLanguage: e.target.checked }); }} />{" "}
          Correct spelling, punctuation and capitals (never the meaning, numbers or dates)
        </label>
        <label className="row full">
          <input type="checkbox" checked={form.blind} onChange={(e) => { setForm({ ...form, blind: e.target.checked }); }} />{" "}
          Blind CVs (no name or contact details; employers and schools described, not named)
        </label>
        {form.blind && (
          <label className="row full">
            <input type="checkbox" checked={form.neutralGender} onChange={(e) => { setForm({ ...form, neutralGender: e.target.checked }); }} />{" "}
            &ldquo;The candidate&rdquo; instead of he or she
          </label>
        )}
        <SummaryOptions choice={summary} onChange={setSummary} error={fieldErrors(start.error).summaryDirection} />
        <label className="field">Paragraphs
          <select value={form.alignment} onChange={(e) => { setForm({ ...form, alignment: e.target.value === "justify" ? "justify" : "left" }); }}>
            <option value="left">Aligned left</option>
            <option value="justify">Justified</option>
          </select>
        </label>
        <ErrorMessage error={fieldErrors(start.error).summaryDirection ? null : start.error} />
        {asking && <FormattedAlready have={already.have} all={chosen.length} pending={start.isPending}
          onAll={() => { setAsking(false); start.mutate(); }}
          onWithout={() => { setAsking(false); setSkip(already.have.map((p) => p.candidateId)); }}
          onCancel={() => { setAsking(false); }} />}
        {skip.length > 0 && <p className="muted small full">Leaving out {skip.length} with a formatted CV already.{" "}
          <button type="button" className="link small" onClick={() => { setSkip([]); }}>Format them too</button></p>}
        <div className="row full">
          <button type="submit" className="primary" disabled={start.isPending || tooMany || none || asking || already.pending}>
            {start.isPending ? "Starting…" : `Format ${people.length} CV${people.length === 1 ? "" : "s"}`}
          </button>
          {tooMany && <span className="warning small">At most {BATCH_MAX} at a time.</span>}
          {none && <span className="warning small">Choose the candidates again: none are chosen now.</span>}
        </div>
      </form>
    </section>
  );
}

/** Some of those chosen have a formatted CV already: format them again too, only the others, or not yet. */
function FormattedAlready({ have, all, pending, onAll, onWithout, onCancel }: {
  have: BatchPerson[]; all: number; pending: boolean; onAll: () => void; onWithout: () => void; onCancel: () => void;
}) {
  const others = all - have.length;
  return (
    <div className="warning full format-already" role="alertdialog" aria-label="Some have a formatted CV already">
      <p><strong>{have.length === all ? (all === 1 ? "They have a formatted CV already" : "They all have a formatted CV already")
        : `${String(have.length)} of them ${have.length === 1 ? "has" : "have"} a formatted CV already`}</strong>: {have.map((p) => p.name).join(", ")}. Format another one for them?</p>
      <div className="row">
        <button type="button" className="doc-btn primary" disabled={pending} autoFocus onClick={onAll}>Format all {all}</button>
        {others > 0 && <button type="button" className="doc-btn" disabled={pending} onClick={onWithout}>Only the {others} without one</button>}
        <button type="button" className="link" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function BatchResult({ items, nameOf, onClose }: { items: Schemas["StudioCvBatchItem"][]; nameOf: (id: string) => string; onClose: () => void }) {
  const started = items.filter((i) => i.started);
  const skipped = items.filter((i) => !i.started);
  return (
    <section className="panel batch-format" aria-label="CVs being formatted">
      <h3>{started.length} CV{started.length === 1 ? " is" : "s are"} being formatted</h3>
      {started.length > 0 && (
        <p className="muted small">
          They are made one after another in the background; each appears under CVs on the candidate&apos;s page when ready.
          {" "}{started.map((i) => nameOf(i.candidateId)).join(", ")}.
        </p>
      )}
      {skipped.length > 0 && (
        <>
          <p><strong>Not formatted ({skipped.length}):</strong></p>
          <ul className="batch-skipped">
            {skipped.map((i) => (
              <li key={i.candidateId}>
                <a href={`#/candidates/${i.candidateId}`}>{nameOf(i.candidateId)}</a>: {i.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" onClick={onClose}>Done</button>
    </section>
  );
}

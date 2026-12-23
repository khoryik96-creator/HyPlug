// Candidates › Possible duplicates (1.192.0): pairs of candidates who look
// like one person, side by side with why (what matches is marked). Merge one
// into the other, which can be undone for 30 days, or say they are not the
// same person, which is remembered so the pair never comes back.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { ErrorMessage } from "../components/ErrorMessage";
import { mergeDay } from "../components/UndoMerge";

type Pair = Schemas["CandidateDuplicatePair"];
type Side = Schemas["CandidateDuplicateSide"];

/** Why two candidates may be one, in words. */
const REASON: Record<Schemas["CandidateDuplicateReason"], string> = {
  same_phone: "same phone", same_email: "same email", same_linkedin: "same LinkedIn", same_name: "same name", similar_name: "similar name",
};
/** How the newer one came in, when the duplicate check put the pair here to review. */
const VIA: Record<string, string> = {
  cv_import: "from a CV import", careers: "from an application", add_candidate: "with Add candidate", spreadsheet: "from a spreadsheet",
  jobadder: "from the JobAdder archive",
};

const phoneKey = (v: string) => v.replace(/\D/g, "").slice(-9);
const linkKey = (v: string) => (/linkedin\.com\/in\/([^/?#]+)/i.exec(v)?.[1] ?? v).toLowerCase();
const keys = (vs: (string | null | undefined)[], key: (v: string) => string) => new Set(vs.filter((v): v is string => !!v).map(key));

/** Each field shown for a side, and whether the other side has it too. */
function fieldsOf(side: Side, other: Side) {
  const same = (mine: (string | null | undefined)[], theirs: (string | null | undefined)[], key: (v: string) => string) => {
    const t = keys(theirs, key);
    return [...keys(mine, key)].some((k) => k !== "" && t.has(k));
  };
  const lower = (v: string) => v.trim().toLowerCase();
  return [
    { label: "Email", value: [side.email, side.altEmail].filter(Boolean).join(", "), same: same([side.email, side.altEmail], [other.email, other.altEmail], lower) },
    { label: "Phone", value: [side.phone, side.altPhone].filter(Boolean).join(", "), same: same([side.phone, side.altPhone], [other.phone, other.altPhone], phoneKey) },
    { label: "LinkedIn", value: side.linkedinUrl?.replace(/^https?:\/\/(www\.)?/, "") ?? "", same: same([side.linkedinUrl], [other.linkedinUrl], linkKey) },
    { label: "Location", value: side.location ?? "", same: false },
    { label: "Added", value: mergeDay(side.createdAt), same: false },
  ];
}

const nameKey = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

function SideCard({ side, other, onKeep, busy }: { side: Side; other: Side; onKeep: () => void; busy: boolean }) {
  const sameName = nameKey(side.fullName) === nameKey(other.fullName);
  const work = [side.currentTitle, side.currentCompany].filter(Boolean).join(" · ");
  return (
    <div className="dupe-side">
      <a className={sameName ? "dupe-name dupe-same" : "dupe-name"} href={`#/candidates/${side.id}`}>{side.fullName}</a>
      {work && <div className="muted small">{work}</div>}
      <dl className="dupe-fields">
        {fieldsOf(side, other).map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd className={f.same ? "dupe-same" : undefined}>{f.value || <span className="muted">—</span>}{f.same && <span className="visually-hidden"> (the same)</span>}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="doc-btn" disabled={busy} onClick={onKeep}>Merge into this one</button>
    </div>
  );
}

function PairCard({ pair, onMerged }: { pair: Pair; onMerged: (kept: Side, dup: Side) => void }) {
  const queryClient = useQueryClient();
  const merge = useMutation({
    mutationFn: async ({ keep, dup }: { keep: Side; dup: Side }) => unwrap(await api.POST("/v1/candidates/{candidateId}/merge", {
      params: { path: { candidateId: keep.id } }, body: { duplicateId: dup.id, version: keep.version },
    })),
    onSuccess: async (_, { keep, dup }) => {
      onMerged(keep, dup);
      await queryClient.invalidateQueries(); // both candidates, their CVs, jobs and notes, and the lists changed
    },
  });
  const apart = useMutation({
    mutationFn: async () => { unwrap(await api.POST("/v1/candidates/duplicates/not-same", { body: { candidateId: pair.a.id, otherId: pair.b.id } })); },
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: ["candidates", "duplicates"] }); },
  });
  const keep = (k: Side, d: Side) => {
    if (window.confirm(`Merge ${d.fullName} into ${k.fullName}? Their CVs, jobs and notes move to ${k.fullName}, and empty fields there are filled from theirs. You can undo this for 30 days.`)) {
      merge.mutate({ keep: k, dup: d });
    }
  };
  const busy = merge.isPending || apart.isPending;
  return (
    <li className="panel dupe-pair">
      <div className="dupe-pair-head">
        <span className="dupe-why">{pair.reasons.map((r) => (r === "same_email" && pair.via === "jobadder" ? "same email in JobAdder" : REASON[r])).join(", ")}</span>
        {pair.via && <span className="muted small">Flagged when {pair.b.fullName} was added {VIA[pair.via] ?? ""}</span>}
      </div>
      <div className="dupe-sides">
        <SideCard side={pair.a} other={pair.b} busy={busy} onKeep={() => { keep(pair.a, pair.b); }} />
        <SideCard side={pair.b} other={pair.a} busy={busy} onKeep={() => { keep(pair.b, pair.a); }} />
      </div>
      <div className="dupe-pair-foot">
        <button type="button" className="link" disabled={busy} onClick={() => { apart.mutate(); }}>Not the same person</button>
      </div>
      <ErrorMessage error={merge.error ?? apart.error} />
    </li>
  );
}

export function CandidateDuplicates() {
  const pairs = useQuery({
    queryKey: ["candidates", "duplicates"],
    queryFn: async () => unwrap(await api.GET("/v1/candidates/duplicates")).items,
  });
  const [merged, setMerged] = useState<{ kept: Side; dup: Side } | null>(null);
  return (
    <main className="roomy">
      <p><a href="#/candidates">← Candidates</a></p>
      <h2>Possible duplicates</h2>
      <p className="muted">
        Candidates with the same phone, email or LinkedIn profile, or a name alike. Choose <strong>Merge into this one</strong> on
        the one to keep: a merge can be undone for 30 days (<a href="#/merged-candidates">Merged candidates</a>).
        {" "}<strong>Not the same person</strong> takes the pair off this list for good.
      </p>
      {merged && (
        <p role="status" className="dupe-done">
          {merged.dup.fullName} was merged into <a href={`#/candidates/${merged.kept.id}`}>{merged.kept.fullName}</a>. Undo it from their history, or
          from <a href="#/merged-candidates">Merged candidates</a>, within 30 days.
        </p>
      )}
      <ErrorMessage error={pairs.error} />
      {pairs.isPending && <p className="muted">Looking…</p>}
      {pairs.data?.length === 0 && <p className="muted">No possible duplicates among your candidates.</p>}
      {pairs.data && pairs.data.length > 0 && (
        <ul className="dupe-groups">
          {pairs.data.map((p) => <PairCard key={`${p.a.id} ${p.b.id}`} pair={p} onMerged={(kept, dup) => { setMerged({ kept, dup }); }} />)}
        </ul>
      )}
    </main>
  );
}

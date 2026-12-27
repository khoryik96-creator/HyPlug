// Candidates who could be sent to a contact: those the AI's check of a job says
// fit, on the jobs open at their company. Only what is known already: opening a
// contact starts no check.
import { useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { Permission } from "../../api/client";
import { initials } from "../../components/candidateColumns";
import { Folk } from "../../components/list/beside/Folk";
import { useOpenJobs } from "../../components/list/beside/OpenJobs";
import { maySuggest, suggestionsQuery } from "../../components/possible/suggestions";

/** The jobs looked at, and the people shown. */
const JOBS = 3, SHOWN = 5;
/** Asked for once someone rests on a contact, not for each one passed on the way. */
const REST_MS = 600;
function useResting(): boolean {
  const [resting, setResting] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => { setResting(true); }, REST_MS);
    return () => { clearTimeout(timer); };
  }, []);
  return resting;
}

/** Drawn anew for each contact (its card is). */
export function CouldSend({ companyId, permissions }: { companyId: string; permissions: readonly Permission[] }) {
  const may = maySuggest(permissions), resting = useResting();
  const jobs = useOpenJobs(companyId, permissions).jobs?.filter((j) => j.status === "open").slice(0, JOBS) ?? [];
  const found = useQueries({
    queries: jobs.map((j) => ({ ...suggestionsQuery(j.id), enabled: may && resting, staleTime: 600_000, refetchOnWindowFocus: false })),
  });
  // The best first; someone who fits several jobs, for the one they fit best.
  const all = found.flatMap((q, i) => (q.data?.items ?? []).flatMap((s) => (s.scope?.verdict === "strong" ? [{ ...s, fit: s.scope.fit, job: jobs[i]?.title ?? "" }] : [])))
    .sort((a, b) => b.fit - a.fit);
  const fits = all.filter((s, i) => all.findIndex((x) => x.candidateId === s.candidateId) === i);
  if (fits.length === 0) return null;
  return (
    <section>
      <h4>Candidates you could send them</h4>
      <Folk people={fits.slice(0, SHOWN).map((s) => ({
        id: s.candidateId, href: `#/candidates/${s.candidateId}`, name: s.candidateName, under: [s.currentTitle, `fits ${s.job}`].filter(Boolean).join(", "),
        letters: initials(s.candidateName), fill: "var(--accent-soft)", edge: "var(--accent)",
      }))} />
      {fits.length > SHOWN && <p className="cvs-more">and {fits.length - SHOWN} more: each job lists its own under Possible candidates.</p>}
    </section>
  );
}

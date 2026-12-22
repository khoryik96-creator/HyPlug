// A benefits document dropped on a company's Documents (1.252.3) is also read by
// Bola into the agency's benefits template, as one dropped on Bola is: the
// company's Benefits form then opens filled in, each change marked, and nothing
// is saved until the recruiter presses Save there. The file is kept either way.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, unwrap } from "../api/client";
import { AiError, ended } from "./AiError";
import { foundWords } from "./bola/benefitsIntent";
import { offerFill } from "./bola/bolaFill";

/** How long the page waits for a reading before it stops asking. */
export const DROP_READING_PATIENCE_MS = 5 * 60_000;

export function BenefitsDropReading({ companyId, companyName, readingId, fileName }: {
  companyId: string; companyName: string; readingId: string; fileName: string;
}) {
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setGaveUp(true); }, DROP_READING_PATIENCE_MS); return () => { clearTimeout(t); }; }, []);
  const reading = useQuery({
    queryKey: ["company", companyId, "benefits-reading", readingId],
    queryFn: async () => unwrap(await api.GET("/v1/companies/{companyId}/benefits/readings/{readingId}", { params: { path: { companyId, readingId } } })),
    refetchInterval: (q) => (q.state.data?.status === "reading" && !gaveUp ? 1000 : false),
  });
  const r = reading.data;
  // Read: handed to the Benefits form once, which opens in edit mode with it filled in.
  const handed = useRef(false);
  useEffect(() => {
    if (r?.status === "done" && r.found > 0 && !handed.current) { handed.current = true; offerFill(r); }
  }, [r]);
  if (reading.error) return <p className="warning">{reading.error instanceof Error ? reading.error.message : "Bola could not read this file."}</p>;
  if (!r || r.status === "reading") {
    return gaveUp
      ? <p className="warning">Bola has been reading {fileName} for five minutes and has not finished, so it has stopped waiting. The file is kept.</p>
      : <p className="small muted" role="status">Bola is reading the benefits in {fileName}…</p>;
  }
  if (r.status === "failed") return <p className="warning">Bola could not read the benefits in {fileName}: <AiError text={ended(r.error ?? "it did not say why")} /> The file is kept.</p>;
  return (
    <div className="small" role="status">
      <p><strong>{foundWords(r, companyName)}</strong>{r.found > 0 && ": the Benefits form above is filled in for you to check. Nothing is saved until you press Save."}</p>
      {r.notPlaced.length > 0 && (
        <div><span className="muted">Not placed (not saved anywhere):</span>
          <ul className="bola-not-placed">{r.notPlaced.map((n) => <li key={n}>{n}</li>)}</ul></div>
      )}
    </div>
  );
}

// Signed terms dropped on a company's Documents (1.270.0) are also read by Bola
// into the Terms form above, as a benefits document is into the Benefits form:
// it opens filled in, each change marked, and nothing is saved until the
// recruiter presses Save terms there. The file is kept either way.
import { useEffect, useRef } from "react";

import { api, unwrap } from "../api/client";
import type { DropReadingProps } from "./BenefitsDropReading";
import { offerTerms, useTermsOver } from "./bola/bolaFill";
import { ReadingLists } from "./bola/ReadingLists";
import { DropReadingState } from "./DropReadingState";
import { anyTerms, foundTerms } from "./termsFill";
import { useReading } from "./useReading";

export function TermsDropReading({ companyId, companyName, readingId, fileName }: DropReadingProps) {
  const read = useReading(["company", companyId, "terms-reading", readingId],
    async () => unwrap(await api.GET("/v1/companies/{companyId}/terms/readings/{readingId}", { params: { path: { companyId, readingId } } })));
  const r = read.reading;
  const handed = useRef(false);
  useEffect(() => {
    if (r?.status === "done" && anyTerms(r) && !handed.current) { handed.current = true; offerTerms(r); }
  }, [r]);
  const over = useTermsOver(companyId, readingId); // as for benefits
  if (r?.status !== "done") return <DropReadingState read={read} what="terms" fileName={fileName} />;
  if (over && r.checkThese.length === 0) return null;
  return (
    <div className="small" role="status">
      <p><strong>{foundTerms(r, companyName)}</strong>{anyTerms(r) && !over && ". The form above is filled in for you to check. Nothing is saved until you press Save terms."}</p>
      <ReadingLists checkThese={r.checkThese} notPlaced={[]} over={over} />
    </div>
  );
}

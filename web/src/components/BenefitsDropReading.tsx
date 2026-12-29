// A benefits document dropped on a company's Documents (1.252.3) is also read by
// Bola into the agency's benefits template, as one dropped on Bola is: the
// company's Benefits form then opens filled in, each change marked, and nothing
// is saved until the recruiter presses Save there. The file is kept either way.
import { useEffect, useRef } from "react";

import { api, unwrap } from "../api/client";
import { foundWords } from "./bola/benefitsIntent";
import { offerFill, useFillOver } from "./bola/bolaFill";
import { ReadingLists } from "./bola/ReadingLists";
import { DropReadingState } from "./DropReadingState";
import { useReading } from "./useReading";

/** onBusy: told whether Bola is still reading it. */
export type DropReadingProps = { companyId: string; companyName: string; readingId: string; fileName: string; onBusy: (busy: boolean) => void };

export function BenefitsDropReading({ companyId, companyName, readingId, fileName, onBusy }: DropReadingProps) {
  const read = useReading(["company", companyId, "benefits-reading", readingId],
    async () => unwrap(await api.GET("/v1/companies/{companyId}/benefits/readings/{readingId}", { params: { path: { companyId, readingId } } })), onBusy);
  const r = read.reading;
  // Read: handed to the Benefits form once, which opens in edit mode with it filled in.
  const handed = useRef(false);
  useEffect(() => {
    if (r?.status === "done" && r.found > 0 && !handed.current) { handed.current = true; offerFill(r); }
  }, [r]);
  const over = useFillOver(companyId, readingId); // saved or put aside: only what is left to look at stays (1.299.0)
  if (r?.status !== "done") return <DropReadingState read={read} what="benefits" fileName={fileName} />;
  if (over && r.checkThese.length + r.notPlaced.length === 0) return null;
  return (
    <div className="small" role="status">
      <p><strong>{foundWords(r, companyName)}</strong>{r.found > 0 && !over && ": check them in the Benefits form above. Nothing is saved until you press Save."}</p>
      <ReadingLists checkThese={r.checkThese} notPlaced={r.notPlaced} over={over} />
    </div>
  );
}

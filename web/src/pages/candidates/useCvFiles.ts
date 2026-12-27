// Which of a candidate's CVs is read beside the list: one they sent, or one
// formatted with HyPlug. The side chosen is kept from person to person; for
// someone with nothing on that side, the other is shown.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type { Document } from "../../api/client";
import { cvListQuery, usePdfCopy } from "../../components/cvList";
import { latestCv } from "../../components/CvPane";
import { isReferenceFile } from "../../components/referenceFiles";

export type CvSide = "theirs" | "formatted";
export type CvFiles = ReturnType<typeof useCvFiles>;

/** Their CVs by side, newest first; a referee's file is no CV. */
export function bySide(files: readonly Document[]): Record<CvSide, Document[]> {
  const cvs = files.filter((d) => !isReferenceFile(d)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { theirs: cvs.filter((d) => d.source !== "formatted"), formatted: cvs.filter((d) => d.source === "formatted") };
}

export function useCvFiles(candidateId: string, enabled: boolean) {
  const list = useQuery({ ...cvListQuery(candidateId), enabled });
  const [chosen, setChosen] = useState<{ side: CvSide; by: string } | null>(null);
  const [picked, setPicked] = useState<Readonly<Record<string, string>>>({}); // by person and side
  const sides = bySide(list.data ?? []);
  // Until a side is chosen: where the CV their profile opens with is (the main one, else the newest they sent).
  const own: CvSide = latestCv([...sides.theirs, ...sides.formatted])?.source === "formatted" ? "formatted" : "theirs";
  const side = chosen && (chosen.by === candidateId || sides[chosen.side].length > 0) ? chosen.side : own;
  const files = sides[side];
  const doc = files.find((d) => d.id === picked[`${candidateId} ${side}`]) ?? latestCv(files);
  usePdfCopy(candidateId, doc);
  return {
    list, sides, side,
    /** Those of the side shown, and the one read. */
    files, doc,
    choose: (next: CvSide) => { setChosen({ side: next, by: candidateId }); },
    pick: (id: string) => { setPicked((cur) => ({ ...cur, [`${candidateId} ${side}`]: id })); },
  };
}

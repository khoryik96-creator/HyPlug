// The words of a search marked on a CV's own pages: which of them the server
// found in it, where they stand once its pages are read, and the place gone to.
import { useState } from "react";

import { markedWords, useHighlights } from "../cvMarking";
import type { Marks } from "./CvPages";

const NO_PLACE = { at: -1, asked: 0 };

/**
 * file: which file it is (another one starts anew). documentId: left out while its pages are not what is shown.
 * boolean: the search ("" for none).
 */
export function useMarkedPlaces(file: string, documentId: string | undefined, boolean: string) {
  const inText = useHighlights(documentId, boolean);
  const words = boolean ? markedWords(inText.data?.parts ?? []).words : [];
  const of = `${file} ${words.map((w) => w.key).join("\n")}`;
  const [seen, setSeen] = useState<{ of: string; marks: Marks }>();
  const marks = words.length > 0 && seen?.of === of ? seen.marks : undefined; // not those of the words searched for before
  // asked: how often a place was gone to, so the same one again is brought back into view.
  const [place, setPlace] = useState({ of: "", ...NO_PLACE });
  const { at, asked } = place.of === of ? place : NO_PLACE;
  const order = marks?.places ?? [];
  return {
    /** What the server found in the CV's text. */
    inText,
    /** What was found on its pages, once they are read. */
    marks,
    /** For the pages (CvPages). */
    pages: { words: words.map((w) => w.key), at, asked, onMarks: (found: Marks) => { setSeen({ of, marks: found }); } },
    /** For the bar (MarkingBar). */
    bar: {
      words: words.map((w) => ({ ...w, count: order.filter((p) => p === w.key).length })).filter((w) => w.count > 0),
      order, at, onGo: (to: number) => { setPlace({ of, at: to, asked: asked + 1 }); },
    },
  };
}

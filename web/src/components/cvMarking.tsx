// The words a search found in a CV: which they are, the bar to go from one to
// the next, and the CV's text with them marked. Marked on the CV's own pages:
// cvPages/useMarkedPlaces.ts.
import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";

import { api, type Document, unwrap } from "../api/client";
import { ErrorMessage } from "./ErrorMessage";

/** What was found of a search's words in a CV: each word to go to its next place, the next place of any, and no more marking. */
export function MarkingBar({ says, words, order, at, onGo, onStop, children }: {
  /** How many places there are, and of what. */
  says: ReactNode;
  words: readonly { key: string; shown: string; count: number }[];
  /** The word at each place, in reading order. */
  order: readonly string[];
  /** The place last gone to (-1: none yet). */
  at: number;
  onGo: (place: number) => void;
  onStop: () => void;
  children?: ReactNode;
}) {
  // A word's next place after the one shown (round to its first).
  const jump = (word: string) => {
    const places = order.flatMap((w, i) => (w === word ? [i] : []));
    onGo(places.find((i) => i > at) ?? places[0] ?? -1);
  };
  return (
    <div className="marking" role="status">
      <span>{says}</span>
      {words.map((w) => (
        <button key={w.key} type="button" className="kw" title={`Go to the next "${w.shown}"`} onClick={() => { jump(w.key); }}>
          {w.shown} <i>{String(w.count)}</i>
        </button>
      ))}
      {children}
      {order.length > 0 && (
        <button type="button" className="link" onClick={() => { onGo((at + 1) % order.length); }}>
          {at < 0 ? "Go to the first" : `Next place (${String(at + 1)} of ${String(order.length)})`}
        </button>
      )}
      <button type="button" className="link" onClick={onStop}>Stop marking</button>
    </div>
  );
}

/** Where a CV has the words of a boolean search: its text in parts, those found marked. */
export function useHighlights(documentId: string | undefined, boolean: string) {
  return useQuery({
    queryKey: ["document-highlights", documentId, boolean],
    enabled: Boolean(documentId) && boolean !== "",
    queryFn: async () => unwrap(await api.GET("/v1/documents/{documentId}/highlights", { params: { path: { documentId: documentId ?? "" }, query: { boolean } } })),
  });
}

/** The CV's text with the search's words marked: how many places, each word to jump to. */
export function Marked({ doc, boolean, onClear }: { doc: Document; boolean: string; onClear: () => void }) {
  const hl = useHighlights(doc.id, boolean);
  const marks = useRef<HTMLElement[]>([]);
  const [at, setAt] = useState(-1); // the place last jumped to
  const parts = hl.data?.parts ?? [];
  const found = markedWords(parts);
  const go = (i: number) => {
    const el = marks.current[i];
    if (!el) return;
    setAt(i);
    if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <>
      <MarkingBar words={found.words} order={found.order} at={at} onGo={go} onStop={onClear} says={<>
        {hl.data ? (hl.data.matches === 0 ? "None of the words of" : `${String(hl.data.matches)} place${hl.data.matches === 1 ? "" : "s"} for`) : "Marking"}
        {" "}<code>{boolean}</code>
      </>} />
      <ErrorMessage error={hl.error} />
      <pre className="extracted">
        {hl.data ? parts.map((p, i) => {
          if (!p.match) return <span key={i}>{p.text}</span>;
          const n = found.placeOf[i] ?? -1;
          return <mark key={i} className={n === at ? "cur" : undefined} ref={(el) => { if (el) marks.current[n] = el; }}>{p.text}</mark>;
        }) : doc.extractedText}
      </pre>
    </>
  );
}

/**
 * The marked words of a text: each word once (as first written, with how many
 * places), the word at each place in order, and each marked part's place.
 */
export function markedWords(parts: { text: string; match: boolean }[]) {
  const words = new Map<string, { key: string; shown: string; count: number }>();
  const order: string[] = [];
  const placeOf: Record<number, number> = {};
  parts.forEach((p, i) => {
    if (!p.match) return;
    const key = p.text.trim().toLowerCase();
    const word = words.get(key) ?? { key, shown: p.text.trim(), count: 0 };
    words.set(key, { ...word, count: word.count + 1 });
    placeOf[i] = order.length;
    order.push(key);
  });
  return { words: [...words.values()], order, placeOf };
}

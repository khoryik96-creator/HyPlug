// What Review details tells the server about a CV's reading (1.183.0): a
// detail the rules and the AI read differently, shown amber with both
// readings to choose from; the details it ticked that the recruiter
// unticked; and "This was read wrong". Each is kept with the CV, its
// reader, who and when (never the values), for "CV readings corrected" in
// Settings › System and hp cv-recheck.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Document, unwrap } from "../api/client";
import type { Suggestion, SuggestionKey } from "./cvSuggestions";
import { ErrorMessage } from "./ErrorMessage";

/** Tells the server the details Review details ticked that the recruiter unticked (a failure loses nothing they saved). */
export async function sendUnticked(documentId: string, unticked: SuggestionKey[]) {
  if (unticked.length === 0) return;
  try {
    await api.POST("/v1/documents/{documentId}/reading-feedback", { params: { path: { documentId } }, body: { unticked } });
  } catch { /* only feedback: the details are saved */ }
}

/**
 * A detail read two ways (name, email or phone): amber, "Read two ways:
 * check", with the rules' reading and the AI's to choose from. Choosing one
 * ticks it.
 */
export function TwoWayDetail({ row, ticked, ai, onTick, onPick }: {
  row: Suggestion & { other: NonNullable<Suggestion["other"]> };
  ticked: boolean;
  /** The AI's reading is the one chosen. */
  ai: boolean;
  onTick: () => void;
  onPick: (ai: boolean) => void;
}) {
  const readings = [
    { ai: false, by: "read by the rules", value: row.value, quote: row.quote },
    { ai: true, by: "read by the AI", value: row.other.value, quote: row.other.quote },
  ];
  return (
    <div className={`cv-detail two-ways${ticked ? " on" : ""}`} role="group" aria-label={`${row.label}: read two ways`}>
      <label className="cv-detail-head">
        <input type="checkbox" aria-label={`Use ${row.label}`} checked={ticked} onChange={onTick} />
        <span className="cv-detail-name">{row.label}</span>
        <span className="two-ways-tag">Read two ways: check</span>
      </label>
      <div className="cv-detail-value">
        <span className="two-ways-choices">
          {readings.map((r) => (
            <label key={r.by} className="two-ways-choice">
              <input type="radio" name={`two-ways-${row.key}`} checked={ai === r.ai} onChange={() => { onPick(r.ai); }} />
              <span>
                {r.value} <span className="muted small">· {r.by}</span>
                {r.quote !== r.value && <span className="muted small cv-detail-quote">CV says: “{r.quote}”</span>}
              </span>
            </label>
          ))}
        </span>
        <span className="muted small">Now: {row.current ?? "—"}</span>
      </div>
    </div>
  );
}

/**
 * "This was read wrong": flags the CV's reading for checking when the CV
 * reader is improved (owners see it in Settings › System); Undo takes the
 * flag off.
 */
export function ReadWrong({ documentId, flagged }: { documentId: string; flagged: boolean }) {
  const queryClient = useQueryClient();
  const flag = useMutation({
    mutationFn: async (readWrong: boolean) =>
      unwrap(await api.POST("/v1/documents/{documentId}/reading-feedback", { params: { path: { documentId } }, body: { readWrong } })),
    // The answer has no details read: only the flag is taken from it.
    onSuccess: (doc) => { queryClient.setQueryData<Document>(["document", documentId], (old) => old && { ...old, readWrong: doc.readWrong }); },
  });
  return (
    <>
      {flagged ? (
        <span className="small read-wrong-on" role="status">
          Flagged as read wrong{" "}
          <button type="button" className="link" disabled={flag.isPending} onClick={() => { flag.mutate(false); }}>Undo</button>
        </span>
      ) : (
        <button type="button" className="doc-btn" disabled={flag.isPending}
          title="Flags this CV so the CV reader can be checked on it when it is improved (Settings › System)"
          onClick={() => { flag.mutate(true); }}>
          This was read wrong
        </button>
      )}
      <ErrorMessage error={flag.error} />
    </>
  );
}

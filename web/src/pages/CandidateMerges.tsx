// Settings › Merged candidates (1.192.0): the candidates merged in the last
// 30 days, with Undo merge. After 30 days the duplicate is deleted for good.
import { useState } from "react";

import { ErrorMessage } from "../components/ErrorMessage";
import { mergeDay, UndoMerge, useUndoableMerges } from "../components/UndoMerge";

export function CandidateMerges() {
  const merges = useUndoableMerges(null, true);
  const [back, setBack] = useState<{ id: string; name: string } | null>(null);
  const items = merges.data ?? [];
  return (
    <main className="roomy">
      <h2>Merged candidates</h2>
      <p className="muted">
        Candidates merged in the last 30 days. <strong>Undo merge</strong> puts the duplicate back with their own CVs, notes, jobs and links,
        unless something changed since. After 30 days the duplicate is deleted for good. To find more, see <a href="#/candidates/duplicates">Possible duplicates</a>.
      </p>
      {back && <p role="status" className="dupe-done"><a href={`#/candidates/${back.id}`}>{back.name}</a> is back.</p>}
      <ErrorMessage error={merges.error} />
      {merges.data && items.length === 0 && <p className="muted">No merges in the last 30 days.</p>}
      {items.length > 0 && (
        <ul className="dupe-groups">
          {items.map((m) => (
            <li key={m.id} className="panel merge-row">
              <div className="merge-what">
                <strong>{m.duplicateName}</strong> <span className="muted">merged into</span> <a href={`#/candidates/${m.keptId}`}><strong>{m.keptName}</strong></a>
                <div className="muted small">By {m.mergedByName} on {mergeDay(m.mergedAt)} · can be undone until {mergeDay(m.undoUntil)}</div>
              </div>
              <UndoMerge merge={m} onUndone={(id) => { setBack({ id, name: m.duplicateName }); }} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

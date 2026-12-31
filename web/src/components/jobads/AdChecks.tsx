// What to check in a blind ad the AI wrote (a tool named in the original that
// may be missing, wording still close to it), opened from its step.
export function AdChecks({ id, open, things, onRewrite }: { id: string; open: boolean; things: string[]; onRewrite?: () => void }) {
  if (!open || things.length === 0) return null;
  return (
    <div className="posting-note" id={id}>
      <ul>{things.map((t) => <li key={t}>{t}</li>)}</ul>
      {onRewrite && <button type="button" className="link" onClick={onRewrite}>Write it again with AI</button>}
    </div>
  );
}

// What a benefits reading leaves for the recruiter to look at (1.254.1): what
// Bola's own check of its reading found in the client's text but not in what it
// read, or cut short, and whether it read a picture ("Check these"), beside the
// facts that fit no item ("Not placed"). Shown in Bola's answer and under a benefits file dropped on
// Documents. Neither is saved anywhere.

export function ReadingLists({ checkThese = [], notPlaced }: { checkThese?: readonly string[]; notPlaced: readonly string[] }) {
  if (checkThese.length === 0 && notPlaced.length === 0) return null;
  return (
    <div className="reading-lists small">
      {checkThese.length > 0 && (
        <section className="reading-check" aria-label="Check these">
          <strong>Check these</strong>
          <span className="muted"> (in the client&apos;s text but not found whole in what Bola read, or hard to read: compare them with the form before you save):</span>
          <ul>{checkThese.map((c) => <li key={c}>{c}</li>)}</ul>
        </section>
      )}
      {notPlaced.length > 0 && (
        <section aria-label="Not placed">
          <span className="muted">Not placed (not saved anywhere):</span>
          <ul className="bola-not-placed">{notPlaced.map((n) => <li key={n}>{n}</li>)}</ul>
        </section>
      )}
    </div>
  );
}

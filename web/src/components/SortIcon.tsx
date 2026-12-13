// The mark beside a sortable column's name: two arrows, up and down, big
// enough to see at a glance. The list's order lights up its arrow: up for
// A to Z, shortest, lowest or oldest first; down for the other way.
export function SortIcon({ way }: { way: "ascending" | "descending" | undefined }) {
  return (
    <svg className="sort-arrow" viewBox="0 0 10 16" width="10" height="16" aria-hidden="true" data-way={way ?? "none"}>
      <path className={way === "ascending" ? "lit" : undefined} d="M5 1.5 9.2 6.8H.8z" />
      <path className={way === "descending" ? "lit" : undefined} d="M5 14.5.8 9.2h8.4z" />
    </svg>
  );
}

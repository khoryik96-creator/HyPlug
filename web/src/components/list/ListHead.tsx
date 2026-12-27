// The top of a list: its name with how many it shows, the search, its filters
// and adding one.
import type { ReactNode } from "react";

import "./list-look.css";

export function ListHead({ title, count, more = false, what, children }: {
  title: string;
  /** How many are shown (undefined: not known yet), and what they are: ["person", "people"]. */
  count: number | undefined;
  /** There are more than those shown. */
  more?: boolean;
  what: readonly [one: string, many: string];
  /** The search, the filters and what adds one. */
  children: ReactNode;
}) {
  return (
    <div className="list-head">
      <h2 className="list-title">
        {title}
        {/* Said by the list's own status line to those who hear the page. */}
        {count !== undefined && <span className="list-count" aria-hidden="true">{`${count.toLocaleString("en-US")}${more ? "+" : ""} ${what[count === 1 && !more ? 0 : 1]}`}</span>}
      </h2>
      <div className="list-top">{children}</div>
    </div>
  );
}

/** Under a list: how many are shown, and the next of them. */
export function ListFoot({ shown, more, loading, onMore }: { shown: number; more: boolean; loading: boolean; onMore: () => void }) {
  if (shown === 0) return null;
  return (
    <div className="list-foot">
      <span>{more ? `The first ${shown.toLocaleString("en-US")}` : `All ${shown.toLocaleString("en-US")}`} shown</span>
      {more && <button type="button" className="ghost-btn" disabled={loading} onClick={onMore}>{loading ? "Loading…" : "Show more"}</button>}
    </div>
  );
}

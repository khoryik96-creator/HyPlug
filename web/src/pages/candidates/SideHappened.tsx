import { useState } from "react";

import type { Permission } from "../../api/client";
import { ErrorMessage } from "../../components/ErrorMessage";
import { fullWhen } from "../../components/when";
import { timeAgo } from "../../labels";
import { useHappened } from "./theirs";

/** The Activity tab beside a CV: who changed what on them, and where they moved on their jobs. */
export function SideHappened({ candidateId, permissions }: { candidateId: string; permissions: Permission[] }) {
  const [now] = useState(() => Date.now());
  const { items, ready, error } = useHappened(candidateId, permissions);
  return (
    <>
      <ErrorMessage error={error} />
      {items.length === 0 && !error && <p className="cvs-more">{ready ? "Nothing yet." : "Loading…"}</p>}
      <ul className="cvs-lately" aria-label="What happened, the latest first">
        {items.map((h) => <li key={h.key}>{h.who} {h.what}<time dateTime={h.at} title={fullWhen(h.at)}>{timeAgo(h.at, now)}</time></li>)}
      </ul>
      <a className="small" href={`#/candidates/${candidateId}?tab=activity`}>Notes and activity on their profile</a>
    </>
  );
}

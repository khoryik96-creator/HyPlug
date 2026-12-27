import { useState } from "react";

import type { Permission, Schemas } from "../../../api/client";
import { ErrorMessage } from "../../ErrorMessage";
import { fullWhen } from "../../when";
import { timeAgo } from "../../../labels";
import { useHappened } from "./happened";
import { pageOf } from "./pageOf";

/** The Activity tab beside a list: who changed what on the one open, and where a candidate moved on their jobs. */
export function SideHappened({ kind, id, permissions }: { kind: Schemas["NoteSubjectType"]; id: string; permissions: Permission[] }) {
  const [now] = useState(() => Date.now());
  const { items, ready, error } = useHappened(kind, id, permissions);
  return (
    <>
      <ErrorMessage error={error} />
      {items.length === 0 && !error && <p className="cvs-more">{ready ? "Nothing yet." : "Loading…"}</p>}
      <ul className="cvs-lately" aria-label="What happened, the latest first">
        {items.map((h) => <li key={h.key}>{h.who} {h.what}<time dateTime={h.at} title={fullWhen(h.at)}>{timeAgo(h.at, now)}</time></li>)}
      </ul>
      <a className="small" href={`${pageOf(kind, id)}?tab=activity`}>Notes and activity on {kind === "candidate" ? "their profile" : kind === "contact" ? "their page" : "its page"}</a>
    </>
  );
}

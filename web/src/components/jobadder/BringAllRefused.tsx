// Who Bring in everyone did not bring in, and why (1.262.0): a page at a
// time, read only once opened. Their names open their archive page, where one
// person can be brought in after what was wrong is put right.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { ErrorMessage } from "../ErrorMessage";
import { type BringRun, bringRefusedKey, getBringRefused, num } from "./bringEveryone";
import { archiveHref } from "./jobadder";

export function BringAllRefused({ run, open: first = false }: { run: BringRun; open?: boolean }) {
  const [open, setOpen] = useState(first);
  const list = useInfiniteQuery({
    queryKey: bringRefusedKey(run.id),
    initialPageParam: "",
    queryFn: ({ pageParam }) => getBringRefused(run.id, pageParam),
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: open,
  });
  // More are refused while it is open, and those that failed are tried again at the end.
  const { refetch } = list;
  const [readAt, setReadAt] = useState(run.refused);
  if (!open && readAt !== run.refused) setReadAt(run.refused);
  useEffect(() => {
    if (!open || readAt === run.refused) return;
    void refetch().then(() => { setReadAt(run.refused); });
  }, [open, readAt, run.refused, refetch]);
  const people = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <details className="bring-all-refused" open={open} onToggle={(e) => { setOpen(e.currentTarget.open); }}>
      <summary>Who was not brought in, and why ({num(run.refused)})</summary>
      {open && (
        <>
          {list.isPending && <p className="muted small">Loading…</p>}
          <ErrorMessage error={list.error} />
          {people.length > 0 && (
            <ul className="archive-refused" aria-label="Not brought in">
              {people.map((p) => (
                <li key={p.id}>
                  <a href={archiveHref(p.personId)}>{p.fullName}</a>: {p.message}
                  {p.candidateId && <> <a className="small" href={`#/candidates/${p.candidateId}`}>See the candidate</a></>}
                </li>
              ))}
            </ul>
          )}
          {list.hasNextPage && (
            <p className="row">
              <button type="button" className="small" disabled={list.isFetchingNextPage} onClick={() => { void list.fetchNextPage(); }}>{list.isFetchingNextPage ? "Loading…" : "Show more"}</button>
              <span className="muted small">{num(people.length)} of {num(run.refused)} shown</span>
            </p>
          )}
        </>
      )}
    </details>
  );
}

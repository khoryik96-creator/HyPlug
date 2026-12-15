// One group of the archive's CV check (1.206.0): its people, JobAdder's value
// beside their CV's, and Accept or Skip for each, or Accept all. A fix in use
// is undone (Undo) while they are still in the archive; once brought in, what
// was used stays (they leave the group).
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { jobadderKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { archiveHref } from "./jobadder";
import { type CvFix, type CvGroup, cvCheckKey, decideCvFixes, fieldLabel, groupLabel, listCvFixes, REASONS } from "./cvCheck";

/** What a row's buttons do in a group: accept the CV's value, or keep JobAdder's. */
function actions(g: CvGroup): { accept?: string; skip?: string; all?: string } {
  if (g.kind === "conflict" && g.state === "pending") return { accept: "Accept", skip: "Skip", all: "Accept all" };
  if (g.state === "accepted") return { skip: "Undo", all: "Undo all" };
  return { accept: "Accept", all: "Accept all" };
}

/** A value as the table shows it: none is a dash. */
const shown = (v: string | null | undefined) => (v && v.trim() ? v : "—");

export function CvCheckGroup({ group, startOpen }: { group: CvGroup; startOpen: boolean }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(startOpen);
  const keyOf = [...cvCheckKey, "fixes", group.field, group.kind, group.state] as const;
  const fixes = useInfiniteQuery({
    queryKey: keyOf,
    queryFn: ({ pageParam }) => listCvFixes(group, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.more ? last.items.at(-1)?.personId : undefined),
    enabled: open,
  });
  const decide = useMutation({
    mutationFn: ({ accept, people }: { accept: boolean; people?: string[] }) =>
      decideCvFixes({ field: group.field, kind: group.kind, state: group.state, accept, personIds: people }),
    // The archive's list and pages too: who someone is in HyPlug goes by what their CV fixed (1.206.2).
    onSuccess: () => client.invalidateQueries({ queryKey: jobadderKey }),
  });
  const how = actions(group);
  const rows: CvFix[] = fixes.data?.pages.flatMap((p) => p.items) ?? [];
  const label = groupLabel(group);
  const allAccept = how.accept !== undefined;
  // A name's group: JobAdder's name is the person (one column, a link to them).
  const byName = group.field === "name";
  return (
    <details className="panel cv-check-group" open={open} aria-label={label} onToggle={(e) => { setOpen(e.currentTarget.open); }}>
      <summary>
        <strong>{label}</strong>
        {how.all && (
          <button type="button" className="small" disabled={decide.isPending}
            onClick={(e) => { e.preventDefault(); decide.mutate({ accept: allAccept }); }}>
            {how.all}
          </button>
        )}
      </summary>
      {decide.error && <ErrorMessage error={decide.error} />}
      {fixes.error && <ErrorMessage error={fixes.error} />}
      {open && !fixes.data && !fixes.error && <p className="muted">Loading…</p>}
      {rows.length > 0 && (
        <table className="cv-check-table">
          <thead>
            <tr>{!byName && <th>Person</th>}<th>JobAdder&apos;s {fieldLabel(group.field).toLowerCase()}</th><th>Their CV&apos;s</th><th>Why</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f.personId}>
                {!byName && <td><a href={archiveHref(f.personId)}>{f.jobadderName}</a></td>}
                <td className={group.state === "accepted" ? "cv-check-old" : undefined}>
                  {byName ? <a href={archiveHref(f.personId)}>{shown(f.jobadderValue ?? f.jobadderName)}</a> : shown(f.jobadderValue)}
                </td>
                <td className={group.state === "skipped" ? "cv-check-old" : "cv-check-new"}>{f.cvValue}</td>
                <td className="muted small">{REASONS[f.reason]}</td>
                <td className="cv-check-actions">
                  {how.accept && (
                    <button type="button" className="small" disabled={decide.isPending}
                      onClick={() => { decide.mutate({ accept: true, people: [f.personId] }); }}>{how.accept}</button>
                  )}
                  {how.skip && (
                    <button type="button" className="small" disabled={decide.isPending}
                      onClick={() => { decide.mutate({ accept: false, people: [f.personId] }); }}>{how.skip}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {fixes.hasNextPage && (
        <button type="button" className="link" disabled={fixes.isFetchingNextPage} onClick={() => { void fixes.fetchNextPage(); }}>
          {fixes.isFetchingNextPage ? "Loading…" : "Show more"}
        </button>
      )}
    </details>
  );
}

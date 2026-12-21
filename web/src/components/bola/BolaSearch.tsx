// Who Bola's search found (1.250.0), run as the recruiter through the
// Candidates page's own search: "Found 23; top 10:", each a name opening
// their record, their title and company and why; Open in search to refine it
// there; and Save to folder, done only on their confirm. Never a file.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, unwrap } from "../../api/client";
import { candidatesKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { type Saved, SavedLine, SaveToFolder } from "./BolaSaveFolder";
import { type BolaSearchSpec, foundSummary, giveAgain, searchBody, searchHref, SHOWN, titleLine, whyLine } from "./bolaFound";
import "./bolaShortlist.css";

export function BolaSearch({ spec, name, named, done, folderId, permissions, onSaved }: {
  spec: BolaSearchSpec; name: string;
  /** A folder of theirs the recruiter named ("my Q1 Finance folder"). */
  named?: string | null;
  /** Saved already (on any device): what was saved, and to which folder. */
  done?: string | null; folderId?: string | null;
  permissions: Permission[];
  onSaved: (s: Saved) => Promise<void> | void;
}) {
  const mayRead = permissions.includes("candidates:read");
  const found = useQuery({
    queryKey: [...candidatesKey, "bola-search", spec.boolean ?? "", spec.location ?? ""],
    enabled: mayRead,
    queryFn: async () => unwrap(await api.POST("/v1/candidates/search", { body: searchBody(spec) })).items,
    staleTime: 60_000,
  });
  const [saved, setSaved] = useState<Saved | null>(null);
  const said = done ?? saved?.said;
  const what = [spec.boolean, spec.location ? `in ${spec.location}` : ""].filter(Boolean).join(" ");
  if (!mayRead) return <p className="muted small">Your role cannot search candidates.</p>;
  const hits = found.data ?? [];
  return (
    <div className="bola-search" aria-label="Who Bola found">
      <p className="bola-search-head">
        {found.isPending ? <span role="status">Searching HyPlug…</span> : <strong>{foundSummary(hits.length)}</strong>}
        <a href={searchHref(spec)} onClick={() => { giveAgain(searchHref(spec)); }} title={`Opens the Candidates page searching ${what}`}>Open in search</a>
      </p>
      {hits.length > 0 && (
        <ol className="bola-search-hits">
          {hits.slice(0, SHOWN).map((h) => {
            const line = titleLine(h.candidate), why = whyLine(h);
            return (
              <li key={h.candidate.id}>
                <a href={`#/candidates/${h.candidate.id}`}>{h.candidate.fullName}</a>
                {line && <span className="muted"> · {line}</span>}
                {why && <span className="bola-search-why" title={h.cvSnippet?.replace(/\[\[|\]\]/g, "") ?? undefined}>{why}</span>}
              </li>
            );
          })}
        </ol>
      )}
      {said ? <SavedLine said={said} folderId={folderId ?? saved?.folderId} />
        : hits.length === 0 ? null
          : permissions.includes("folders:use")
            ? <SaveToFolder ids={hits.map((h) => h.candidate.id)} name={name} named={named} onSaved={async (s) => { setSaved(s); await onSaved(s); }} />
            : <p className="muted small">Your role cannot use folders, so these cannot be saved to one.</p>}
      <ErrorMessage error={found.error} />
    </div>
  );
}

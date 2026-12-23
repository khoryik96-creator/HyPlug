// Who Bola's search found (1.250.0), run as the recruiter through the
// Candidates page's own search, best for the role asked for first (1.254.4):
// "Found 23 for business analyst; top 10:", each a name opening their record,
// their title and company and why; those far more senior or junior, or in
// another role, folded in one line below; Open in search to refine it there;
// and Save to folder, done only on their confirm. Never a file.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Permission, type Schemas, unwrap } from "../../api/client";
import { candidatesKey } from "../../api/keys";
import { ErrorMessage } from "../ErrorMessage";
import { apartLine, runSearch } from "../search/roleFit";
import { type Saved, SavedLine, SaveToFolder } from "./BolaSaveFolder";
import { type BolaSearchSpec, foundSummary, giveAgain, roleLine, searchBody, searchHref, SHOWN, titleLine } from "./bolaFound";
import "./bolaShortlist.css";

type Hit = Schemas["CandidateSearchHit"];

export function BolaSearch({ turn, spec, name, named, done, folderId, permissions, onSaved }: {
  /** The answer it is in: asked again, the same words are searched again. */
  turn: string;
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
    queryKey: [...candidatesKey, "bola-search", turn, spec.boolean ?? "", spec.location ?? "", spec.role ?? ""],
    enabled: mayRead,
    queryFn: () => runSearch(searchBody(spec)),
    // An answer's list stays as it was read: it never moves while the recruiter reads or presses it.
    staleTime: Infinity, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const [saved, setSaved] = useState<Saved | null>(null);
  const said = done ?? saved?.said;
  if (!mayRead) return <p className="muted small">Your role cannot search candidates.</p>;
  const all = found.data?.items ?? [];
  const ranking = found.data?.ranking;
  const hits = all.filter((h) => !h.fit?.apart), apart = all.filter((h) => h.fit?.apart);
  const nobodyFits = ranking?.fits === 0;
  const open: BolaSearchSpec = { ...spec, role: ranking?.role ?? spec.role }; // the role it was ranked for, also when worked out
  const what = [spec.boolean, spec.location ? `in ${spec.location}` : ""].filter(Boolean).join(" ");
  const go = () => {
    // Shown before meaning had read the role: put in the order the page will have, now they leave it.
    if (ranking?.meaning === "reading") void found.refetch();
    giveAgain(searchHref(open));
  };
  return (
    <div className="bola-search" aria-label="Who Bola found">
      <p className="bola-search-head">
        {found.isPending ? <span role="status">Searching HyPlug…</span> : found.data && <strong>{foundSummary(all.length, ranking)}</strong>}
        <a href={searchHref(open)} onClick={go} title={`Opens the Candidates page searching ${what}`}>Open in search</a>
      </p>
      {hits.length > 0 && <Hits hits={hits} />}
      {ranking && ranking.apart > 0 && <Apart turn={turn} spec={open} ranking={ranking} loaded={apart} shown={nobodyFits} />}
      {said ? <SavedLine said={said} folderId={folderId ?? saved?.folderId} />
        : hits.length === 0 ? null
          : permissions.includes("folders:use")
            ? <SaveToFolder ids={hits.map((h) => h.candidate.id)} total={ranking && !ranking.more ? ranking.fits : hits.length} ranked={!!ranking} name={name} named={named}
              onSaved={async (s) => { setSaved(s); await onSaved(s); }} />
            : <p className="muted small">Your role cannot use folders, so these cannot be saved to one.</p>}
      <ErrorMessage error={found.error} />
    </div>
  );
}

function Hits({ hits, label }: { hits: Hit[]; label?: string }) {
  return (
    <ol className="bola-search-hits" aria-label={label}>
      {hits.slice(0, SHOWN).map((h) => {
        const line = titleLine(h.candidate), why = roleLine(h);
        return (
          <li key={h.candidate.id}>
            <a href={`#/candidates/${h.candidate.id}`}>{h.candidate.fullName}</a>
            {line && <span className="muted"> · {line}</span>}
            {why && <span className="bola-search-why" title={h.cvSnippet?.replace(/\[\[|\]\]/g, "") ?? undefined}>{why}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Those found but far from the role: said in one line, listed when pressed
 * (or at once, when nobody fits), each with why; never saved to a folder.
 */
function Apart({ turn, spec, ranking, loaded, shown }: { turn: string; spec: BolaSearchSpec; ranking: Schemas["CandidateRanking"]; loaded: Hit[]; shown: boolean }) {
  const [open, setOpen] = useState(shown);
  const some = Math.min(SHOWN, ranking.apart);
  const missing = loaded.length < some; // more fits came with the search than it brings at once
  const rest = useQuery({
    queryKey: [...candidatesKey, "bola-search", turn, spec.boolean ?? "", spec.location ?? "", spec.role ?? "", "apart", ranking.fits],
    enabled: open && missing,
    queryFn: async () => unwrap(await api.POST("/v1/candidates/search", { body: { ...searchBody(spec), offset: ranking.fits, limit: SHOWN } })).items,
    staleTime: Infinity, refetchOnWindowFocus: false,
  });
  const hits = missing ? (rest.data ?? []) : loaded;
  const line = apartLine(ranking.apart, hits.map((h) => h.fit));
  return (
    <div className="bola-search-apart">
      {shown ? <p className="muted">{line}:</p> : (
        <button type="button" className="link small" aria-expanded={open} onClick={() => { setOpen(!open); }}>{line}: {open ? "hide" : "show"}</button>
      )}
      {open && (missing && rest.isPending ? <p className="muted small" role="status">Fetching them…</p> : <Hits hits={hits} label="At another level or in another role" />)}
      {open && ranking.apart > some && <p className="muted small">and {String(ranking.apart - some)} more in Open in search, after everyone else.</p>}
      <ErrorMessage error={rest.error} />
    </div>
  );
}

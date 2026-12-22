// "LinkedIn changed <read>" (1.207.0), for owners and admins in Settings ›
// LinkedIn companion and on Problems: a read that failed sent a private page
// sample (no names, no numbers). "Copy page sample" copies it as HTML for a
// developer; "Suggest a fix" asks the agency's AI for new selectors, which
// HyPlug checks against the sample before showing them ("Find HR result
// cards: 0 found → 10 found in the sample"). Apply puts them over the
// server's page locations for every companion of the agency; Undo takes them
// back. When no selector can fix it, it says so. The newest failure comes first,
// marked Latest; those of companions older than the newest one in use are folded
// below, as updating those companions comes before copying or fixing them, but
// never one with a fix in force or to decide on: it works on every companion (1.254.1).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { companionAtLeast } from "../companion";
import { copyText } from "../components/CopyButton";
import { formatWhen, timeAgo } from "../labels";
import { companionActionsKey, companionActionsQuery, placeName, readName, sampleHtml } from "./companionReads";
import "./linkedin-changed.css";

type Fix = Schemas["CompanionFix"];
type Read = Schemas["CompanionReadCount"];

/** A fix still to show: being suggested, to decide on, with nothing to apply, or applied (to undo). */
const SHOWN = new Set<Fix["status"]>(["suggesting", "ready", "no_fix", "failed", "applied"]);

const NO_SAFE_FIX = "No safe fix found — copy the page sample for a developer.";

interface Changed { read: string; version: string; count?: Read; fixes: Fix[] }

/** When it last failed, or a fix for it was last asked for. */
const lastSeen = (c: Changed) => Date.parse(c.count?.lastFailedAt ?? c.count?.sampleAt ?? c.fixes[0]?.askedAt ?? "") || 0;

/** Each read and companion version that failed with a sample kept, or has a fix to show: the latest failure first, each with its newest fix first. */
export function changedReads(data: Schemas["CompanionActions"]): Changed[] {
  const byKey = new Map<string, Changed>();
  const of = (read: string, version: string) => {
    const key = `${read}\u0000${version}`;
    let c = byKey.get(key);
    if (!c) { c = { read, version, fixes: [] }; byKey.set(key, c); }
    return c;
  };
  for (const r of data.reads) if (r.sampleAt && r.failed > 0) of(r.read, r.companionVersion).count = r;
  for (const f of data.fixes) if (SHOWN.has(f.status)) of(f.read, f.companionVersion).fixes.push(f);
  for (const c of byKey.values()) {
    c.count ??= data.reads.find((r) => r.read === c.read && r.companionVersion === c.version);
    c.fixes.sort((a, b) => b.askedAt.localeCompare(a.askedAt));
  }
  return [...byKey.values()].sort((a, b) => lastSeen(b) - lastSeen(a));
}

/** A fix in force, being suggested or waiting for Apply: never folded away, whatever companion it was made on. */
const fixOpen = (c: Changed) => c.fixes.some((f) => f.status === "suggesting" || f.status === "ready" || f.status === "applied");

/** The newer of two companion versions. */
const newer = (a: string, b: string) => (companionAtLeast(b, a) ? b : a);

/** The panel, or nothing when LinkedIn changed nothing lately. latest: the companion this HyPlug came with. */
export function LinkedInChanged({ latest = __COMPANION_VERSION__ }: { latest?: string }) {
  const overview = useQuery(companionActionsQuery);
  if (!overview.data) return null;
  const { reads } = overview.data;
  const changed = changedReads(overview.data);
  if (changed.length === 0) return null;
  // The newest companion somebody read with in the last 7 days: until one runs the latest, its failures are the ones that matter.
  const inUse = (reads.length > 0 ? reads.map((r) => r.companionVersion) : changed.map((c) => c.version)).reduce(newer);
  const old = changed.filter((c) => !companionAtLeast(c.version, inUse) && !fixOpen(c));
  const current = changed.filter((c) => !old.includes(c));
  const newestFailure = current.find((c) => (c.count?.failed ?? 0) > 0);
  const failedOnNewest = reads.some((r) => r.failed > 0 && companionAtLeast(r.companionVersion, inUse));
  return (
    <section className="panel linkedin-changed" aria-labelledby="linkedin-changed">
      <h3 id="linkedin-changed">LinkedIn changed a page</h3>
      <p className="muted small">
        A read that failed sent a private sample of the page: no names, no numbers, only LinkedIn&apos;s own words and the page&apos;s
        shape. The AI can suggest new places to look, checked against the sample before you see them.
      </p>
      {!companionAtLeast(inUse, latest) && (
        <p className="small">
          <strong>Companion {latest} is out.</strong> Update to it first (Settings › LinkedIn companion; from the Chrome Web Store it updates
          itself), then try again: it may be fixed already.
        </p>
      )}
      {!current.some((c) => companionAtLeast(c.version, inUse)) && (
        <p className="small">
          {failedOnNewest
            ? `Reads failed on companion ${inUse} too, the newest in use, with no page sample kept to copy.`
            : `Nothing has failed on companion ${inUse}, the newest in use, in the last 7 days.`}
        </p>
      )}
      {current.map((c) => <ChangedRead key={`${c.read}-${c.version}`} changed={c} newest={c === newestFailure} />)}
      {old.length > 0 && (
        <details className="linkedin-changed-old">
          <summary>From older companions ({old.length})</summary>
          <p className="muted small">
            Update these companions to {newer(inUse, latest)} first (Settings › LinkedIn companion; from the Chrome Web Store it updates itself),
            then try again: it may be fixed already, so these need no copying.
          </p>
          {old.map((c) => <ChangedRead key={`${c.read}-${c.version}`} changed={c} />)}
        </details>
      )}
    </section>
  );
}

function ChangedRead({ changed, newest = false }: { changed: Changed; newest?: boolean }) {
  const queryClient = useQueryClient();
  const [said, setSaid] = useState<string | null>(null);
  const { read, version, count, fixes } = changed;
  const suggest = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/companion/fixes", { body: { read, companionVersion: version } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: companionActionsKey }),
  });
  const copy = async () => {
    try {
      const sample = unwrap(await api.GET("/v1/companion/samples/{read}", { params: { path: { read }, query: { companionVersion: version } } }));
      setSaid(await copyText(sampleHtml(sample)) ? "Copied: paste it in your message to the developer." : "Could not copy. Try again.");
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "The page sample could not be loaded.");
    }
  };
  const busy = fixes.some((f) => f.status === "suggesting" || f.status === "ready") || suggest.isPending;
  const hasSample = Boolean(count?.sampleAt);
  return (
    <article className="linkedin-changed-read" aria-label={`LinkedIn changed ${readName(read)}`}>
      <h4>
        {newest && <span className="badge latest">Latest</span>}LinkedIn changed {readName(read)} <span className="muted small">companion {version}</span>
      </h4>
      {count && (
        <p className="small">
          {count.failed} of the last {count.worked + count.failed} reads failed
          {count.lastFailedAt && <>, the last on {formatWhen(count.lastFailedAt)}</>}
          {count.sampleAt && <>; page sample kept <span title={formatWhen(count.sampleAt)}>{timeAgo(count.sampleAt)}</span></>}.
        </p>
      )}
      <p className="linkedin-changed-buttons">
        {hasSample && <button type="button" className={newest ? "primary" : undefined} onClick={() => { void copy(); }}>Copy page sample</button>}
        {hasSample && !busy && <button type="button" onClick={() => { suggest.mutate(); }}>
          {fixes.length > 0 ? "Suggest another fix" : "Suggest a fix"}
        </button>}
        {said && <span className="small muted" role="status">{said}</span>}
      </p>
      {suggest.isError && <p className="error" role="alert">{suggest.error.message}</p>}
      {fixes.map((f) => <FixView key={f.id} fix={f} />)}
    </article>
  );
}

function FixView({ fix }: { fix: Fix }) {
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: async (decision: Schemas["CompanionFixDecision"]["decision"]) =>
      unwrap(await api.POST("/v1/companion/fixes/{fixId}/decision", { params: { path: { fixId: fix.id } }, body: { decision } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: companionActionsKey }),
  });
  const buttons = (...which: { decision: Schemas["CompanionFixDecision"]["decision"]; label: string }[]) => (
    <p className="linkedin-changed-buttons">
      {which.map((b) => (
        <button key={b.decision} type="button" className={b.decision === "apply" ? "primary" : undefined} disabled={decide.isPending} onClick={() => { decide.mutate(b.decision); }}>{b.label}</button>
      ))}
    </p>
  );
  const error = decide.isError && <p className="error" role="alert">{decide.error.message}</p>;
  switch (fix.status) {
    case "suggesting":
      return <p className="muted" role="status">The AI is looking for a fix, checked against the page sample…</p>;
    case "ready":
      return (
        <div className="linkedin-fix">
          <p><strong>Suggested fix</strong>, checked against the page sample:</p>
          <Changes changes={fix.changes} />
          {buttons({ decision: "apply", label: "Apply" }, { decision: "dismiss", label: "Dismiss" })}
          {error}
        </div>
      );
    case "applied":
      return (
        <div className="linkedin-fix applied">
          <p>
            <strong>Fix applied</strong>{fix.decidedAt && <> on {formatWhen(fix.decidedAt)}</>}: every companion of the agency uses it within the
            hour. If a read still fails, undo it.
          </p>
          <Changes changes={fix.changes} />
          {buttons({ decision: "undo", label: "Undo" })}
          {error}
        </div>
      );
    case "no_fix":
    case "failed":
    case "dismissed":
    case "undone":
      return (
        <div className="linkedin-fix none">
          <p className="warning"><strong>{fix.status === "failed" ? "The AI could not suggest a fix." : NO_SAFE_FIX}</strong></p>
          {fix.reason && <p className="small muted">{fix.reason}</p>}
          {buttons({ decision: "dismiss", label: "Dismiss" })}
          {error}
        </div>
      );
  }
}

/** "Find HR result cards: 0 found → 10 found in the sample", with the selectors folded for a developer. */
function Changes({ changes }: { changes: Schemas["CompanionFixChange"][] }) {
  return (
    <ul className="linkedin-fix-changes">
      {changes.map((c) => (
        <li key={c.key}>
          {placeName(c.key)}: {c.foundBefore} found → <strong>{c.foundAfter} found</strong> in the sample
          <details className="small">
            <summary>Where it looks</summary>
            <p className="muted">Now: {c.before.map((s) => <code key={s}>{s}</code>)}</p>
            <p>Suggested: {c.after.map((s) => <code key={s}>{s}</code>)}</p>
          </details>
        </li>
      ))}
    </ul>
  );
}

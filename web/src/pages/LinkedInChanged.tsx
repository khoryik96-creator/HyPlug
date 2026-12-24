// "LinkedIn changed <read>" (1.207.0), for owners and admins in Settings ›
// LinkedIn companion and on Problems: a read that failed sent a private page
// sample (no names, no numbers). "Copy page sample" copies it as HTML for a
// developer; "Suggest a fix" has HyPlug find a new way to read the page,
// checked on every page kept of that read before it is shown ("Find HR
// result cards: 0 found → 10 found"). Apply gives it to every companion of
// the agency; Undo takes it back. Since 1.264.0 HyPlug also looks for a fix by
// itself and tries a sure one (SelfHealSetting.tsx): the trial is shown with
// its reads, to keep now or stop, and what became of it. When nothing can fix
// it, it says so. The newest failure comes first, marked Latest; those of
// companions older than the newest one in use are folded below, as updating
// those companions comes before copying or fixing them, but never one with a fix
// in force, being tried or to decide on: it works on every companion (1.254.1).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, type ReactNode, useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { companionAtLeast } from "../companion";
import { AiError } from "../components/AiError";
import { copyText } from "../components/CopyButton";
import { formatWhen, timeAgo } from "../labels";
import { companionActionsKey, companionActionsQuery, readName, sampleHtml } from "./companionReads";
import { Changes, FixEvidence } from "./FixEvidence";
import "./linkedin-changed.css";

type Fix = Schemas["CompanionFix"];
type Read = Schemas["CompanionReadCount"];

/** A fix still to show: being suggested or tried, to decide on, with nothing to apply, or applied (to undo). */
const SHOWN = new Set<Fix["status"]>(["suggesting", "ready", "trial", "no_fix", "failed", "applied"]);
/** One HyPlug took back by itself (it has a reason) is said for a week, not one a newer fix replaced. */
const SAID_FOR = 7 * 86_400_000;

function shown(f: Fix): boolean {
  if (SHOWN.has(f.status)) return true;
  const takenBack = f.status === "rolled_back" || (f.status === "undone" && Boolean(f.reason) && !f.reason?.startsWith("Replaced"));
  return takenBack && Boolean(f.decidedAt) && Date.now() - new Date(f.decidedAt ?? "").getTime() < SAID_FOR;
}

/** At least one time in 5: some people see a change first; one slow page among many is not one. */
const often = (failed: number, worked: number) => failed > 0 && failed * 5 >= worked + failed;
/** A read LinkedIn's change broke, with a sample kept: in the last 7 days, or today and yesterday (a week of good reads does not hide it). */
const broken = (r: Read) => Boolean(r.sampleAt) && (often(r.failed, r.worked) || often(r.recentFailed, r.recentWorked));

const NO_SAFE_FIX = "No safe fix found — copy the page sample for a developer.";
/** Only an older companion trips over the page (the server's ReasonCompanion): nothing for a developer. */
const forTheCompanion = (f: Fix) => f.reason?.startsWith("An older LinkedIn companion") ?? false;
const whyNone = (f: Fix) => (f.status === "failed" ? "The AI could not suggest a fix." : forTheCompanion(f) ? "Update the LinkedIn companion." : NO_SAFE_FIX);

/** How often it failed: in the week, or since yesterday when only that says something is wrong. */
const failedOften = (r: Read) => (often(r.failed, r.worked) || !often(r.recentFailed, r.recentWorked)
  ? `${String(r.failed)} of the last ${String(r.worked + r.failed)} reads failed`
  : `${String(r.recentFailed)} of the ${String(r.recentWorked + r.recentFailed)} reads since yesterday failed`);

interface Changed { read: string; version: string; count?: Read; fixes: Fix[] }

/** When it last failed, or a fix for it was last asked for. */
const lastSeen = (c: Changed) => Date.parse(c.count?.lastFailedAt ?? c.count?.sampleAt ?? c.fixes[0]?.askedAt ?? "") || 0;

/** Each read and companion version LinkedIn's change broke, or with a fix to show: the latest failure first, each with its newest fix first. */
export function changedReads(data: Schemas["CompanionActions"]): Changed[] {
  const byKey = new Map<string, Changed>();
  const of = (read: string, version: string) => {
    const key = `${read}\u0000${version}`;
    let c = byKey.get(key);
    if (!c) { c = { read, version, fixes: [] }; byKey.set(key, c); }
    return c;
  };
  for (const r of data.reads) if (broken(r)) of(r.read, r.companionVersion).count = r;
  for (const f of data.fixes) if (shown(f)) of(f.read, f.companionVersion).fixes.push(f);
  for (const c of byKey.values()) {
    c.count ??= data.reads.find((r) => r.read === c.read && r.companionVersion === c.version);
    c.fixes.sort((a, b) => b.askedAt.localeCompare(a.askedAt));
  }
  return [...byKey.values()].sort((a, b) => lastSeen(b) - lastSeen(a));
}

/** A fix in force, being tried, suggested or waiting for Apply: never folded away, whatever companion it was made on. */
const OPEN = new Set<Fix["status"]>(["suggesting", "ready", "trial", "applied"]);
const fixOpen = (c: Changed) => c.fixes.some((f) => OPEN.has(f.status));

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
  const failedOnNewest = reads.filter((r) => r.failed > 0 && companionAtLeast(r.companionVersion, inUse));
  return (
    <section className="panel linkedin-changed" aria-labelledby="linkedin-changed">
      <h3 id="linkedin-changed">LinkedIn changed a page</h3>
      <p className="muted small">
        A read that failed sent a private sample of the page: no names, no numbers, only LinkedIn&apos;s own words and the page&apos;s
        shape. HyPlug finds a new way to read it and checks it on every page kept before you see it.
      </p>
      {!companionAtLeast(inUse, latest) && (
        <p className="small">
          <strong>Companion {latest} is out.</strong> Update to it first (Settings › LinkedIn companion; from the Chrome Web Store it updates
          itself), then try again: it may be fixed already.
        </p>
      )}
      {!current.some((c) => companionAtLeast(c.version, inUse)) && (
        <p className="small">
          {failedOnNewest.length === 0
            ? `Nothing has failed on companion ${inUse}, the newest in use, in the last 7 days.`
            : failedOnNewest.every((r) => r.sampleAt)
              ? `On companion ${inUse}, the newest in use, a read fails only now and then.`
              : `Reads failed on companion ${inUse} too, the newest in use, with no page sample kept to copy.`}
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
  const busy = fixes.some((f) => f.status === "suggesting" || f.status === "ready" || f.status === "trial") || suggest.isPending;
  const hasSample = Boolean(count?.sampleAt);
  return (
    <article className="linkedin-changed-read" aria-label={`LinkedIn changed ${readName(read)}`}>
      <h4>
        {newest && <span className="badge latest">Latest</span>}LinkedIn changed {readName(read)} <span className="muted small">companion {version}</span>
      </h4>
      {count && (
        <p className="small">
          {failedOften(count)}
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

/** "10:20" today, else with the day. */
const since = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()
  ? new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : formatWhen(iso);

/** "14 reads worked, 1 failed" with the fix, of the read it is for. */
function readsWith(fix: Fix): string {
  const r = fix.trial?.reads.find((x) => x.read === fix.read);
  if (!r || r.worked + r.failed + r.fellBack === 0) return "no reads yet";
  const bad = r.failed + r.fellBack;
  return `${String(r.worked)} ${r.worked === 1 ? "read" : "reads"} worked, ${String(bad)} failed`;
}

type Decision = Schemas["CompanionFixDecision"]["decision"];

function FixView({ fix }: { fix: Fix }) {
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: async (decision: Decision) =>
      unwrap(await api.POST("/v1/companion/fixes/{fixId}/decision", { params: { path: { fixId: fix.id } }, body: { decision } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: companionActionsKey }),
  });
  const button = (decision: Decision, label: string) => (
    <button key={decision} type="button" className={decision === "apply" ? "primary" : undefined} disabled={decide.isPending}
      onClick={() => { decide.mutate(decision); }}>{label}</button>
  );
  const mine = fix.origin === "auto" && <> <span className="badge linkedin-fix-auto">Found by HyPlug</span></>;
  const box = (tone: string, ...children: ReactNode[]) => (
    <div className={`linkedin-fix ${tone}`}>
      {children.map((c, i) => <Fragment key={i}>{c}</Fragment>)}
      {decide.isError && <p className="error" role="alert">{decide.error.message}</p>}
    </div>
  );
  switch (fix.status) {
    case "suggesting":
      return <p className="muted" role="status">Looking for a fix, checked on every page kept of this read…{mine}</p>;
    case "ready":
      return box("ready",
        <p><strong>Suggested fix</strong>{mine}</p>,
        <FixEvidence fix={fix} />,
        fix.note && <p className="linkedin-fix-note">{fix.note}</p>,
        <Changes changes={fix.changes} />,
        <p className="linkedin-changed-buttons">{button("apply", "Apply")}{button("dismiss", "Dismiss")}</p>);
    case "trial":
      return box("trial",
        <p>
          <strong>Being tried{fix.trial && <> since <span title={formatWhen(fix.trial.startedAt)}>{since(fix.trial.startedAt)}</span></>}</strong> · {readsWith(fix)}{mine}
        </p>,
        <p className="small muted">Kept by itself once the read has worked with it for an hour, taken back if it does not.</p>,
        <FixEvidence fix={fix} />,
        <Changes changes={fix.changes} />,
        <p className="linkedin-changed-buttons">{button("apply", "Keep it now")}{button("undo", "Stop")}</p>);
    case "applied":
      return box("applied",
        <p>
          <strong>{fix.origin === "auto" && fix.trial ? "Fix kept" : "Fix applied"}</strong>{fix.decidedAt && <> on {formatWhen(fix.decidedAt)}</>}: every companion of the agency uses it within the
          hour. If a read still fails, undo it.{mine}
        </p>,
        <FixEvidence fix={fix} />,
        <Changes changes={fix.changes} />,
        <p className="linkedin-changed-buttons">{button("undo", "Undo")}</p>);
    case "rolled_back":
    case "undone":
      return box("none",
        <p>
          <strong>{fix.status === "undone" ? "Fix taken back" : `Fix stopped (${readsWith(fix)})`}</strong>{fix.decidedAt && <> on {formatWhen(fix.decidedAt)}</>}: the
          companion reads the page as before.{mine}
        </p>,
        fix.reason && <p className="small muted">{fix.reason}</p>);
    case "no_fix":
    case "failed":
    case "dismissed":
      return box("none",
        <p className="warning"><strong>{whyNone(fix)}</strong></p>,
        fix.reason && <p className="small muted"><AiError text={fix.reason} /></p>,
        <p className="linkedin-changed-buttons">{button("dismiss", "Dismiss")}</p>);
  }
}

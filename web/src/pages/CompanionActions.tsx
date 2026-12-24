// Settings › LinkedIn companion, for owners and admins (1.187.0): turn a
// companion action off for everyone in the agency while LinkedIn has changed
// a page and it does not work (the companion then says "Turned off by your
// HyPlug admin for now."), and see how its LinkedIn reads went lately (counts
// only). A read that failed with a private page sample shows "LinkedIn
// changed <read>" with a fix the AI can suggest (LinkedInChanged.tsx, 1.207.0);
// an older companion's failed page has only an outline, no text, to copy.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { formatWhen, timeAgo } from "../labels";
import { companionActionsKey, companionActionsQuery, readName } from "./companionReads";
import { LinkedInChanged } from "./LinkedInChanged";
import { SelfHealSetting } from "./SelfHealSetting";

type Action = Schemas["CompanionAction"];

/** The companion's actions, as its side panel and buttons name them. */
export const ACTION: Record<Action, string> = {
  connect: "Connect + note",
  add_to_hyplug: "Add to HyPlug",
  whatsapp_import: "Import CV and Create job on WhatsApp Web",
  linkedin_messages: "Import CV and Create job in LinkedIn messages",
  save_job_ad: "Save this job ad",
};

export function CompanionActions() {
  const queryClient = useQueryClient();
  const actions = useQuery(companionActionsQuery);
  const set = useMutation({
    mutationFn: async ({ action, off }: { action: Action; off: boolean }) =>
      unwrap(await api.PUT("/v1/companion/actions/{action}", { params: { path: { action } }, body: { off } })),
    onSuccess: (data) => { queryClient.setQueryData(companionActionsKey, data); },
  });
  if (actions.isError) return <section className="panel"><p className="error" role="alert">The companion&apos;s actions could not be loaded.</p></section>;
  if (!actions.data) return <section className="panel"><p className="muted">Loading…</p></section>;
  const data = actions.data;
  return (
    <>
      <section className="panel" aria-labelledby="companion-actions">
        <h3 id="companion-actions">Actions, for everyone in the agency</h3>
        <p className="muted small">
          When LinkedIn changes a page and an action stops working, turn it off here: the companion then shows
          “Turned off by your HyPlug admin for now.” to everyone, until you turn it on again.
        </p>
        {data.actions.map((a) => (
          <label key={a.action} className="switch-row">
            <input type="checkbox" role="switch" checked={!a.off} disabled={set.isPending}
              onChange={(e) => { set.mutate({ action: a.action, off: !e.target.checked }); }} />
            <span>
              <strong>{ACTION[a.action]}</strong>{" "}
              {a.off ? <span className="muted">Off{a.offAt ? ` since ${formatWhen(a.offAt)}` : ""}</span> : <span className="muted">On</span>}
            </span>
          </label>
        ))}
        {set.isError && <p className="error" role="alert">{set.error.message}</p>}
      </section>
      <LinkedInChanged />
      <SelfHealSetting />
      <Reads reads={data.reads} version={data.pageLocationsVersion} />
    </>
  );
}

/** How the companion's reads went in the last 7 days. */
function Reads({ reads, version }: { reads: Schemas["CompanionReadCount"][]; version: number }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (r: Schemas["CompanionReadCount"]) => {
    const key = `${r.read}-${r.companionVersion}`;
    void navigator.clipboard.writeText(JSON.stringify(r.outline, null, 1)).then(() => { setCopied(key); }, () => { setCopied(null); });
  };
  return (
    <section className="panel" aria-labelledby="companion-reads">
      <h3 id="companion-reads">How its LinkedIn reads went (last 7 days)</h3>
      <p className="muted small">
        Counts only, from everyone&apos;s companion. A read that keeps failing means LinkedIn changed that page: HyPlug fixes it as
        chosen above, or whoever runs this server fixes the page locations it serves (version {version}), and every companion uses
        them, with no new companion. Coped: it worked only by the companion&apos;s own second way of looking, so the page has changed.
        Unsure: it worked, but what was read did not look right.
      </p>
      {reads.length === 0 ? <p className="muted">No reads reported yet.</p> : (
        <div className="table-wrap">
          <table className="companion-reads">
            <thead><tr><th>Read</th><th>Worked</th><th>Coped</th><th>Unsure</th><th>Failed</th><th>Companion</th><th>Last failed</th><th><span className="visually-hidden">Page outline</span></th></tr></thead>
            <tbody>
              {reads.map((r) => {
                const key = `${r.read}-${r.companionVersion}`;
                const failing = r.failed > 0 && r.failed > r.worked;
                return (
                  <tr key={key} className={failing ? "failing" : undefined}>
                    <td>{readName(r.read)}</td>
                    <td>{r.worked}</td>
                    <td>{r.rescued || "—"}</td>
                    <td>{r.doubted || "—"}</td>
                    <td>{r.failed}{failing && <span className="companion-failing"> · failing</span>}</td>
                    <td>{r.companionVersion}</td>
                    <td>{r.lastFailedAt ? <span title={formatWhen(r.lastFailedAt)}>{timeAgo(r.lastFailedAt)}</span> : "—"}</td>
                    <td>{!r.sampleAt && r.outline && r.outline.length > 0 && (
                      <button type="button" className="link" onClick={() => { copy(r); }}>
                        {copied === key ? "Copied" : "Copy page outline"}
                      </button>
                    )}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

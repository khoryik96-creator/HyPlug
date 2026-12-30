// Settings › JobAdder import (1.250.0): MigratorX's Send to HyPlug. An owner
// or admin makes a code here and pastes it into MigratorX with the address;
// MigratorX sends only the files HyPlug does not hold yet, and HyPlug
// imports them by itself (into the JobAdder archive, held until made live).
// The contacts' sorting and the release run from here too, on the job
// queue, with their progress, and the Waiting list (1.254.0) shows what a
// release would make live, to correct or leave out of it.
// jobadder.transfer:manage (owners and admins).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { IconButton, NotForThisIcon } from "../components/ActionIcons";
import { CopyButton } from "../components/CopyButton";
import { ErrorMessage } from "../components/ErrorMessage";
import { BUCKET, BUCKETS } from "../components/jobadder/buckets";
import { MakeLive } from "../components/jobadder/MakeLive";
import { NoPaidAi } from "../components/jobadder/NoPaidAi";
import { WaitingList } from "../components/jobadder/WaitingList";
import { transferKey } from "../components/jobadder/waitingQuery";
import { formatWhen } from "../labels";
import { fileSize } from "./Backups";
import "./jobadder-import.css";

type Run = Schemas["JobadderTransferRun"];

export const RUN_ACTION: Record<Schemas["JobadderTransferAction"], string> = {
  import: "Import", score_contacts: "Sort contacts", release: "Make live",
};
const RUN_STATUS: Record<Schemas["JobadderTransferRunStatus"], string> = {
  queued: "Waiting to start", running: "Running", done: "Done", failed: "Failed",
};

const active = (runs: Run[] | undefined) => runs?.some((r) => r.status === "queued" || r.status === "running") ?? false;

export function JobAdderImport() {
  const client = useQueryClient();
  const page = useQuery({
    queryKey: transferKey,
    queryFn: async () => unwrap(await api.GET("/v1/jobadder/transfer")),
    refetchInterval: (q) => (active(q.state.data?.runs) ? 3000 : false),
  });
  const refresh = async () => { await client.invalidateQueries({ queryKey: transferKey }); };
  const [newCode, setNewCode] = useState<string | null>(null);
  const makeCode = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/jobadder/transfer/codes")),
    onSuccess: async (made) => { setNewCode(made.code); await refresh(); },
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => { unwrap(await api.DELETE("/v1/jobadder/transfer/codes/{codeId}", { params: { path: { codeId: id } } })); },
    onSettled: refresh,
  });
  const start = useMutation({
    mutationFn: async (body: Schemas["JobadderTransferRunIn"]) => unwrap(await api.POST("/v1/jobadder/transfer/runs", { body })),
    onSettled: refresh,
  });
  const drop = useMutation({
    mutationFn: async () => { unwrap(await api.DELETE("/v1/jobadder/transfer")); },
    onSettled: refresh,
  });
  const t = page.data;
  const running = active(t?.runs);
  return (
    <main className="jobadder-import">
      <h2>JobAdder import</h2>
      <ErrorMessage error={page.error} />
      {t && (
        <>
          <section className="panel" aria-label="Send from MigratorX">
            <h3>Send from MigratorX</h3>
            {!t.enabled && (
              <p className="warning" role="status">This server has no folder for exports sent from MigratorX yet. Ask whoever runs HyPlug to set <code>HP_JOBADDER_TRANSFER_DIR</code>.</p>
            )}
            <ol className="jobadder-import-steps">
              <li>Make a code below.</li>
              <li>In MigratorX, open <b>Send to HyPlug</b>, paste this address and the code, and press <b>Send</b>.</li>
              <li>MigratorX sends only what HyPlug does not have yet, then HyPlug imports it by itself. Its progress shows under <b>Runs</b>.</li>
            </ol>
            <p className="jobadder-import-address">Address: <code>{t.address}</code> <CopyButton text={t.address} what="address" /></p>
            {newCode && (
              <div className="warning" role="status">
                <p>Copy this code now: it is not shown again. It can only send the export, and stops working in 30 days.</p>
                <code className="secret">{newCode}</code> <CopyButton text={newCode} what="code" />{" "}
                <button type="button" onClick={() => { setNewCode(null); }}>Done</button>
              </div>
            )}
            {t.codes.length > 0 && (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Code</th><th>Made by</th><th>Works until</th><th>Last used</th><th /></tr></thead>
                  <tbody>
                    {t.codes.map((c) => (
                      <tr key={c.id}>
                        <td><code>{c.prefix}…</code></td><td>{c.createdByName ?? ""}</td><td>{formatWhen(c.expiresAt)}</td>
                        <td>{c.lastUsedAt ? formatWhen(c.lastUsedAt) : "Never"}</td>
                        <td>
                          <IconButton label={`Revoke ${c.prefix}`} tip="Revoke" icon={<NotForThisIcon />} className="icon-outline" danger disabled={revoke.isPending}
                            onClick={() => { if (window.confirm("Revoke this code? MigratorX can no longer send with it.")) revoke.mutate(c.id); }} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <button type="button" disabled={makeCode.isPending} onClick={() => { makeCode.mutate(); }}>Make a code</button>
            <ErrorMessage error={makeCode.error ?? revoke.error} />
          </section>

          <section className="panel" aria-label="What HyPlug holds">
            <h3>What HyPlug holds</h3>
            {t.parts + t.manifests === 0 ? <p className="muted">Nothing sent yet.</p> : (
              <dl className="jobadder-import-facts">
                <dt>Newest export</dt><dd>{t.newestExport ? `made in MigratorX ${formatWhen(t.newestExport)}` : "still arriving"}</dd>
                <dt>Files</dt><dd>{t.parts} {t.parts === 1 ? "part" : "parts"}, {fileSize(t.partsBytes)}</dd>
              </dl>
            )}
            {t.freeBytes >= 0 && <p className="muted small">Free space on the server: {fileSize(t.freeBytes)}</p>}
            <div className="row">
              <button type="button" disabled={running || !t.newestExport || start.isPending} onClick={() => { start.mutate({ action: "import" }); }}>Import again</button>
              <button type="button" className="danger" disabled={running || t.parts + t.manifests === 0 || drop.isPending}
                onClick={() => { if (window.confirm("Delete the export MigratorX sent? What was imported stays. Do this once the migration is done.")) drop.mutate(); }}>
                Delete the export sent
              </button>
            </div>
          </section>

          <WaitingList running={running} holding={t.holding} />

          <section className="panel" aria-label="Make it live">
            <h3>Make it live</h3>
            <NoPaidAi />
            <p className="small">People come in from the <a href="#/jobadder">JobAdder archive</a>: some of them, or everyone at once.</p>
            <MakeLive holding={t.holding} busy={running || start.isPending} onStart={(run) => { start.mutate(run); }} />
            <ErrorMessage error={start.error ?? drop.error} />
          </section>

          <section className="panel" aria-label="Runs">
            <h3>Runs</h3>
            {t.runs.length === 0 ? <p className="muted">None yet.</p> : (
              <ul className="jobadder-import-runs">{t.runs.map((r) => <RunRow key={r.id} run={r} />)}</ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function RunRow({ run }: { run: Run }) {
  const when = run.finishedAt ?? run.startedAt ?? run.createdAt;
  return (
    <li className={`jobadder-import-run ${run.status}`}>
      <span className="jobadder-import-run-what"><b>{RUN_ACTION[run.action]}</b>{run.chosen ? ` (${String(run.chosen)} chosen)` : ""} · {RUN_STATUS[run.status]}</span>
      <span className="muted small"> {formatWhen(when)}</span>
      {run.status === "running" && run.progress && <p className="small">{run.progress}</p>}
      {run.error && <p className="error small">{run.error}</p>}
      {run.status === "done" && <p className="small">{runSummary(run)}</p>}
    </li>
  );
}

/** Left in the archive: it, or what it hangs off, is in HyPlug's Bin. */
const IN_BIN: [string, string] = ["inBin", "left in the archive (in HyPlug’s Bin)"];

/** Left out themselves: only an import reads those (Make it live says how many there are). */
const LEFT_OUT: [string, string] = ["leftOut", "left out"];
/** Kept waiting: what it hangs off was left out of Make live. */
const leftOutWith = (what: string): [string, string] => ["leftOutWith", `left in the archive (their ${what} is left out)`];

type Counts = Record<string, number | undefined>;

/** What a run did, in a line: "People: 3 added, 1 updated · Companies: 2 waiting" (and what it left in the archive, and why). */
export function runSummary(run: Run): string {
  const s = run.summary as Record<string, unknown>;
  const part = (label: string, key: string, words: [string, string, string?][]) => { // the last: said of one
    const c = s[key] as Counts | undefined;
    if (!c) return "";
    const said = words.filter(([k]) => (c[k] ?? 0) > 0).map(([k, w, one]) => `${c[k]} ${c[k] === 1 && one ? one : w}`);
    return said.length ? `${label}: ${said.join(", ")}` : "";
  };
  if (run.action === "score_contacts") {
    const b = (s.buckets ?? {}) as Counts;
    return `${Number(s.scored ?? 0)} contacts sorted: ` + BUCKETS.map((k) => `${b[k] ?? 0} ${BUCKET[k].label.toLowerCase()}`).join(", ");
  }
  const lines = [
    part("People", "people", [["added", "added"], ["updated", "updated"], ["unchanged", "unchanged"]]),
    part("Notes", "notes", [["added", "added"], ["updated", "updated"]]),
    part("Files", "files", [["added", "added"]]),
    part("People already in HyPlug", "later", [["filled", "profiles filled in", "profile filled in"], ["notes", "notes added", "note added"], ["cvs", "CVs added", "CV added"],
      ["cvsLeft", "CVs only on their JobAdder page (no room, or a kind HyPlug does not take)", "CV only on their JobAdder page (no room, or a kind HyPlug does not take)"], ["inBin", "in HyPlug’s Bin (they get theirs once restored)"],
      ["failed", "not given theirs (the next import tries again)"]]),
    part("Companies", "companies", [["added", "made"], ["matched", "found in HyPlug"], ["held", "waiting"], LEFT_OUT, IN_BIN]),
    part("Companies’ details", "companyDetails", [["filled", "filled in"], ["categories", "given a category"], ["files", "files added"], ["filesNotPlaced", "files not taken (empty, too large or with a virus)"]]),
    part("Contacts", "contacts", [["added", "made"], ["matched", "found in HyPlug"], ["held", "waiting"], ["triaged", "left in the archive"],
      ["noCompany", "left in the archive with no company"], LEFT_OUT, leftOutWith("company"), IN_BIN]),
    part("Jobs", "jobs", [["added", "made"], ["updated", "updated"], ["held", "waiting"], ["noCompany", "left in the archive with no company"], LEFT_OUT, leftOutWith("company"), IN_BIN]),
    part("Placements", "placements", [["added", "made"], ["updated", "updated"], ["held", "waiting"], ["noJob", "left in the archive with no job"],
      ["noStartDate", "left in the archive with no start date"], LEFT_OUT, leftOutWith("company or job"), IN_BIN]),
    part("Files of contacts, jobs and placements", "recordFilesGiven", [["contacts", "put with contacts", "put with its contact"], ["jobs", "put with jobs", "put with its job"], ["placements", "put with placements", "put with its placement"],
      ["filesNotPlaced", "not taken (empty, too large or with a virus)"]]),
    part("Job applications", "applications", [["added", "added to the archive"], ["updated", "updated there"], ["put", "on their job in HyPlug"], ["moved", "moved on, as in JobAdder"],
      ["held", "moved on in JobAdder (the import after Make live brings it)"], ["inBin", "moved on in JobAdder but in HyPlug’s Bin (the import after they are restored brings it)"], ["failed", "people not put on their jobs (the next import tries again)", "person not put on their jobs (the next import tries again)"]]),
  ].filter(Boolean);
  return lines.length ? lines.join(" · ") : "Nothing new.";
}

// Settings > System: the server's own checks, for the agency that runs the
// server. Whether the background worker, the AI worker and the reader of
// recorded calls run, and on this version (one left on the old version after
// an update shows here); whether files can be kept and opened; the disk; how
// fast recorded calls are read; and what the alert emails report.
// Each instance of a worker (a replica) is a row of its own; one stopped for
// good (removed from the server) can be forgotten, so it stops alerting.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../api/client";
import { formatWhen } from "../labels";
import { IconButton, TrashIcon } from "./ActionIcons";
import { ErrorMessage } from "./ErrorMessage";

type Checks = Schemas["ServerChecks"];
type Process = Schemas["ServerProcess"];

const NAMES: Record<Process["name"], string> = { worker: "Background worker", "ai-worker": "AI worker", speech: "Recorded calls reader" };
const WORK: Record<Process["name"], string> = {
  worker: "emails, calendar updates, reminders and automations wait",
  "ai-worker": "CVs and job descriptions are not read, and AI work waits",
  speech: "the AI worker reads recorded calls meanwhile, fewer at the same time",
};

type Look = "ok" | "warn" | "bad";

function processRow(p: Process, version: string): { look: Look; state: string; detail: string } {
  switch (p.state) {
    case "running":
      return { look: "ok", state: "Running", detail: `Version ${p.version ?? "?"}, started ${p.startedAt ? formatWhen(p.startedAt) : "?"}.` };
    case "old_version":
      return { look: "bad", state: "Old version", detail: `Runs ${p.version ?? "?"}, the rest of HyPlug ${version}: restart it after the update.` };
    case "stopped":
      return { look: "bad", state: "Stopped", detail: `Last checked in ${p.seenAt ? formatWhen(p.seenAt) : "?"}: ${WORK[p.name]}. If it was removed for good, forget it.` };
    case "replaced":
      return { look: "ok", state: "Replaced", detail: `Stopped ${p.seenAt ? formatWhen(p.seenAt) : "?"} as a new one started (a restart): nothing to do. Listed for a week.` };
    case "never_seen":
      return { look: "warn", state: "Not seen", detail: "It has never checked in: it is not running here, or runs a version before 1.52.0." };
  }
}

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`;

function diskRow(free: number | null, total: number | null): { look: Look; state: string; detail: string } {
  if (free === null || total === null) return { look: "warn", state: "Unknown", detail: "The server could not tell its free space." };
  const low = free < total / 10 || free < 2 * 1024 ** 3;
  return { look: low ? "bad" : "ok", state: low ? "Nearly full" : "OK", detail: `${gb(free)} free of ${gb(total)}.` };
}

const count = (n: number, one: string) => `${String(n)} ${one}${n === 1 ? "" : "s"}`;
/** "2 s", "3 min 10 s". */
const took = (seconds: number) => {
  const s = Math.round(seconds);
  return s < 60 ? `${String(s)} s` : `${String(Math.floor(s / 60))} min${s % 60 ? ` ${String(s % 60)} s` : ""}`;
};
/** "18 times faster than speech", "0.9 times as fast as speech". */
const faster = (times: number) => {
  const n = times < 10 ? times.toFixed(1).replace(/\.0$/, "") : String(Math.round(times));
  return times > 1 ? `${n} times faster than speech` : `${n} times as fast as speech`;
};

/** How fast speech is read into words, by which reader (the credit its licence asks for beside it). */
function speechRow(s: Checks["speech"]): { look: Look; state: string; detail: string } {
  if (s === null) return { look: "warn", state: "Unknown", detail: "The server could not tell how fast recordings are read." };
  const said: string[] = [];
  if (s.waiting > 0) said.push(`${count(s.waiting, "piece")} waiting over 90 s now.`);
  if (s.pieces === 0) said.push("No speech in the last hour.");
  else if (s.wordsAfterSeconds === null) said.push(`${count(s.pieces, "piece")} in the last hour.`);
  else {
    const slowest = s.slowestSeconds !== null && Math.round(s.slowestSeconds) > Math.round(s.wordsAfterSeconds) ? ` (slowest ${took(s.slowestSeconds)})` : "";
    said.push(`${count(s.pieces, "piece")} in the last hour, words back after ${took(s.wordsAfterSeconds)}${slowest}.`);
  }
  const byFast = s.parakeetPieces + s.readAgain > 0;
  if (byFast) {
    said.push(`Read by NVIDIA Parakeet (CC BY 4.0) with small readers of Malay and Chinese${s.parakeetTimesFaster === null ? "" : `, ${faster(s.parakeetTimesFaster)}`}`
      + `${s.readAgain > 0 ? `; ${count(s.readAgain, "piece")} read again by Whisper` : ""}.`);
  } else if (s.whisperTimesFaster !== null) said.push(`Whisper reads ${faster(s.whisperTimesFaster)}.`);
  const inOthers = s.whisperPieces - s.englishByWhisper;
  if (!byFast && s.englishByWhisper > 0) {
    said.push("Whisper reads everything: the fast readers are off or failed their check (see the AI worker’s log).");
  } else if (inOthers > 0) said.push(`${count(inOthers, "Malay or Chinese piece")} read by Whisper alone, which is slower.`);
  return { look: s.behind ? "bad" : "ok", state: s.behind ? "Falling behind" : "Keeping up", detail: said.join(" ") };
}

const BADGE: Record<Look, string> = { ok: "badge check-ok", warn: "badge check-warn", bad: "badge check-bad" };

export function ServerChecks({ checks, statusKey }: { checks: Checks; statusKey: readonly unknown[] }) {
  const queryClient = useQueryClient();
  const forget = useMutation({
    mutationFn: async (p: Process) => unwrap(await api.POST("/v1/settings/system/processes/forget", {
      body: { name: p.name, instance: p.instance ?? "" },
    })),
    onSuccess: (st) => { queryClient.setQueryData(statusKey, st); },
  });
  const several = (name: Process["name"]) => checks.processes.filter((p) => p.name === name).length > 1;
  const rows = [
    ...checks.processes.map((p) => ({
      key: `${p.name}/${p.instance ?? ""}`,
      name: NAMES[p.name] + (several(p.name) && p.instance ? ` (${p.instance})` : ""),
      process: p.state === "stopped" || p.state === "replaced" ? p : null,
      ...processRow(p, checks.version),
    })),
    checks.files === null
      ? { key: "files", name: "Files folder", process: null, look: "ok" as Look, state: "OK", detail: "Files can be saved and opened." }
      : { key: "files", name: "Files folder", process: null, look: "bad" as Look, state: "Problem", detail: `Files cannot be saved or opened: ${checks.files}` },
    { key: "disk", name: "Disk", process: null, ...diskRow(checks.freeBytes, checks.totalBytes) },
    { key: "speech", name: "Speech reading", process: null, ...speechRow(checks.speech) },
  ];
  const allWell = checks.problems.length === 0 && rows.every((r) => r.look === "ok");
  return (
    <section className="panel server-checks" aria-label="Server checks">
      <h3>Server checks</h3>
      <p className={allWell ? "muted" : "warning"} role="status">
        {allWell ? `All is well. HyPlug ${checks.version}.` : `Something needs looking at. HyPlug ${checks.version}.`}
      </p>
      <ErrorMessage error={forget.error} />
      <div className="table-scroll">
        <table>
          <thead><tr><th>Check</th><th>State</th><th>Details</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.name}</td>
                <td><span className={BADGE[r.look]}>{r.state}</span></td>
                <td className="muted">{r.detail}</td>
                <td>
                  {r.process && ((p) => (
                    <IconButton label={`Forget ${r.name}`} tip="Forget this worker" icon={<TrashIcon />} className="icon-outline" danger disabled={forget.isPending}
                      onClick={() => {
                        if (window.confirm(`Forget ${r.name}? Do this only if it was removed from the server for good: one still running shows again within a minute.`)) forget.mutate(p);
                      }} />
                  ))(r.process)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {checks.problems.length > 0 && (
        <>
          <h4>What the alert emails report now</h4>
          <ul className="server-problems">
            {checks.problems.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </>
      )}
    </section>
  );
}

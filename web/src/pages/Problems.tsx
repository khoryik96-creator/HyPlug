// Settings › System › Problems (1.185.0): the errors people hit in HyPlug,
// kept 30 days for the helpers, those new since the version the server runs
// first. The server cleaned every text before keeping it (no emails, phone
// numbers, amounts, salaries or query strings); "Copy for the helper" copies
// them as plain text, to paste in a message to whoever fixes HyPlug. Owners
// and admins also see when LinkedIn changed a page the companion reads, with
// a fix to suggest (LinkedInChanged.tsx, 1.207.0).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { copyText } from "../components/CopyButton";
import { ErrorMessage } from "../components/ErrorMessage";
import { formatWhen } from "../labels";
import { LinkedInChanged } from "./LinkedInChanged";

type Problem = Schemas["Problem"];
type ProblemList = Schemas["ProblemList"];

/** What each kind of problem is, in plain words. */
export const KIND_LABELS: Record<Schemas["ProblemKind"], string> = {
  page_crash: "Page could not be shown",
  page_error: "Error on a page",
  promise_rejection: "Error in the background",
  server_error: "Server error",
  companion: "LinkedIn companion",
};

/** Each problem's fold with where in the code it happened (not a part of the page to search for); a server error's is its request. */
const WHERE = "Where in the code";
const REQUEST = "Request to find in the logs";

/** "13 Dec, 04:28" in the table (everything is under 30 days old); the full date shows on hover. */
const seen = (iso: string) => (
  <time dateTime={iso} title={formatWhen(iso)}>
    {new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
  </time>
);

/** A page or server route that may wrap after each "/" (not the "#/" it starts with) but never inside a word. */
const breakable = (route: string) =>
  route.split("/").map((part, i, all) =>
    i === 0 ? part : <span key={i}>/{i === 1 && all[0] === "#" ? null : <wbr />}{part}</span>);

const plural = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** The problems as plain text for the helper: new ones first, each with what, where, how often and since when. */
export function helperReport(list: ProblemList, copiedAt: Date = new Date()): string {
  const newOnes = list.items.filter((p) => p.isNew);
  const before = list.items.filter((p) => !p.isNew);
  const lines = [
    `HyPlug problems (version ${list.version}), copied ${formatWhen(copiedAt.toISOString())}`,
    `New since ${list.version}: ${plural(list.newProblems, "problem", "problems")}, ${plural(list.newPeople, "person", "people")}`,
  ];
  const block = (title: string, items: Problem[]) => {
    if (items.length === 0) return;
    lines.push("", `${title} (${String(items.length)}):`);
    items.forEach((p, i) => {
      lines.push(`${String(i + 1)}. ${KIND_LABELS[p.kind]} on ${p.route} (version ${p.version})`, `   ${p.message}`,
        `   ${plural(p.times, "time", "times")}, ${plural(p.people, "person", "people")}; first seen ${formatWhen(p.firstSeen)}, last seen ${formatWhen(p.lastSeen)}`);
      for (const w of (p.where ?? "").split("\n").filter(Boolean)) lines.push(`   ${w}`);
    });
  };
  block(`New since ${list.version}`, newOnes);
  block("Seen before", before);
  if (list.items.length === 0) lines.push("", "No problems in the last 30 days.");
  return lines.join("\n");
}

/** canFixLinkedIn: an owner or admin, who may apply a fix for a LinkedIn page that changed. */
export function Problems({ canFixLinkedIn = false }: { canFixLinkedIn?: boolean }) {
  const problems = useQuery({
    queryKey: ["problems"],
    queryFn: async () => unwrap(await api.GET("/v1/problems")),
    refetchInterval: 60_000,
  });
  const list = problems.data;
  return (
    <main className="problems">
      <h2>Problems</h2>
      <p className="muted">Errors people hit in HyPlug reach the helpers from here, kept 30 days. Emails, phone numbers, amounts
        and salaries are taken out before anything is kept.</p>
      <ErrorMessage error={problems.error} />
      {canFixLinkedIn && <LinkedInChanged />}
      {list && (
        <>
          <section className="panel problems-new" aria-label={`New since ${list.version}`}>
            <div className="problems-head">
              <h3>New since {list.version}</h3>
              <CopyForHelper list={list} />
            </div>
            <p className={list.newProblems > 0 ? "warning" : "muted"}>
              {list.newProblems > 0
                ? `${plural(list.newProblems, "problem", "problems")}, ${plural(list.newPeople, "person", "people")}`
                : `Nothing new since ${list.version}.`}
            </p>
            <ProblemTable items={list.items.filter((p) => p.isNew)} label={`New since ${list.version}`} />
          </section>
          <section className="panel" aria-label="Seen before">
            <h3>Seen before</h3>
            {list.items.some((p) => !p.isNew)
              ? <ProblemTable items={list.items.filter((p) => !p.isNew)} label="Seen before" />
              : <p className="muted">No other problems in the last 30 days.</p>}
          </section>
        </>
      )}
    </main>
  );
}

function CopyForHelper({ list }: { list: ProblemList }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <span className="problems-copy">
      <button type="button" onClick={() => {
        void copyText(helperReport(list)).then((ok) => { setSaid(ok ? "Copied: paste it in your message to the helper." : "Could not copy. Try again."); });
      }}>Copy for the helper</button>
      {said && <span className="small muted" role="status">{said}</span>}
    </span>
  );
}

function ProblemTable({ items, label }: { items: Problem[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <div className="table-scroll" tabIndex={0} role="region" aria-label={`${label} table`}>
      <table>
        <thead><tr><th>Problem</th><th>Page</th><th>Version</th><th>Times</th><th>People</th><th>First seen</th><th>Last seen</th></tr></thead>
        <tbody>
          {items.map((p) => (
            <tr key={p.id}>
              <td className="problem-what">
                <span className={p.kind === "server_error" || p.kind === "page_crash" ? "badge failed" : "badge queued"}>{KIND_LABELS[p.kind]}</span>
                <span className="problem-message">{p.message}</span>
                {p.where && <details className="small problem-where">
                  <summary>{p.kind === "server_error" ? REQUEST : WHERE}</summary><pre>{p.where}</pre>
                </details>}
              </td>
              <td data-label="Page"><code>{breakable(p.route)}</code></td>
              <td data-label="Version">{p.version}</td>
              <td data-label="Times">{p.times}</td>
              <td data-label="People">{p.people}</td>
              <td data-label="First seen" className="muted problem-seen">{seen(p.firstSeen)}</td>
              <td data-label="Last seen" className="muted problem-seen">{seen(p.lastSeen)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

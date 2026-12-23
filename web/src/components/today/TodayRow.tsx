// One row of the Today list: its coloured tag, what and why, the dashed
// hint when a draft is ready, its one main button (where the old dashboard
// blocks' links went), the small Later / Stop / Not a fit it offers, and
// Done: on every row, last, in the same place (1.259.0).
import { useState } from "react";

import { CallNumbers, whose } from "./CallNumbers";
import { pressOnce } from "./nextDone";
import type { Composing } from "./TodayCompose";
import { TodayMenu } from "./TodayMenu";
import { draftHint, type Gone, leadsOwn, plainTitle, tag, type TodayItem, tone } from "./todayModel";
import type { Choice, LaterWhen } from "./useToday";

export type May = { email: boolean; whatsapp: boolean };

const LATER: { label: string; when: LaterWhen }[] = [
  { label: "Later today", when: "later_today" }, { label: "Tomorrow", when: "tomorrow" }, { label: "Next week", when: "next_week" },
];

export function TodayRow({ it, now, zone, may, busy, onChoose, onCompose }: {
  it: TodayItem; now: number; zone?: string; may: May; busy: boolean;
  onChoose: (c: Choice) => void; onCompose: (c: Composing) => void;
}) {
  const [calling, setCalling] = useState(false);
  const named = plainTitle(it);
  const hint = draftHint(it);
  const lead = leadsOwn(it);
  const choose = (gone: Gone, later?: LaterWhen) => { onChoose({ it, gone, later }); };
  const callee = it.action.kind === "call" ? whose(it) : null;
  const only = it.action.kind === "done"; // nothing to open (a task on no record): Done is its main button too
  return (
    <li className="td-row" aria-label={named}>
      <span className={`td-kind k-${tone(it)}`}>{tag(it, now, zone)}</span>
      <div className="td-what">
        <div><Words title={it.title} /></div>
        <div className="td-why">{it.why}</div>
        {hint && <span className="td-draft">{hint}</span>}
      </div>
      <div className="td-act">
        {!only && <Main it={it} may={may} calling={calling} onCall={callee ? () => { setCalling(!calling); } : undefined} onCompose={onCompose} />}
        {it.choices.filter((c) => c !== "done").map((c) => {
          if (c === "later" && lead) {
            return <button key={c} type="button" className="td-sm" disabled={busy} title="Follow up in 2 days" aria-label={`Later: ${named}`}
              onClick={() => { choose("later"); }}>In 2 days</button>;
          }
          if (c === "later") {
            return <TodayMenu key={c} label="Later ▾" aria={`Later: ${named}`} disabled={busy}
              items={LATER.map((l) => ({ label: l.label, onPick: () => { choose("later", l.when); } }))} />;
          }
          const words = c === "stop" ? "Stop" : "Not a fit";
          const tip = c === "stop" ? (lead ? "No more follow-ups" : "No more chasers for this") : "Close the application: not qualified";
          return <button key={c} type="button" className="td-sm" disabled={busy} title={tip} aria-label={`${words}: ${named}`}
            onClick={() => { choose(c); }}>{words}</button>;
        })}
        <button type="button" className={only ? "td-main td-finish" : "td-sm td-finish"} disabled={busy} aria-label={`Done: ${named}`}
          title={lead ? "Done: the follow-up counts as sent" : "Done: off your list, into the Archive"} onKeyDown={pressOnce}
          onClick={(e) => { onChoose({ it, gone: "done", byKey: e.detail === 0 }); }}>Done</button>
      </div>
      {calling && callee && <CallNumbers who={callee} href={it.action.href} onClose={() => { setCalling(false); }} />}
    </li>
  );
}

/** A title's words, what matters in bold. */
export const Words = ({ title }: { title: TodayItem["title"] }) =>
  title.map((t, i) => (t.strong ? <b key={i}>{t.text}</b> : <span key={i}>{t.text}</span>));

/** The main button: Call shows the numbers, Tell and Send chaser open the draft; the rest open the record. */
function Main({ it, may, calling, onCall, onCompose }: {
  it: TodayItem; may: May; calling: boolean; onCall?: () => void; onCompose: (c: Composing) => void;
}) {
  const a = it.action;
  if (a.kind === "call" && onCall) {
    return <button type="button" className="td-main" aria-expanded={calling} onClick={onCall}>{a.label}</button>;
  }
  if (a.kind === "tell" && it.draft && may.email) {
    if (!may.whatsapp || !it.refs.candidateId) {
      return <button type="button" className="td-main" onClick={() => { onCompose({ it, via: "email" }); }}>{a.label}</button>;
    }
    return <TodayMenu label={`${a.label} ▾`} aria={a.label} className="td-main" items={[
      { label: "By email", onPick: () => { onCompose({ it, via: "email" }); } },
      { label: "On WhatsApp", onPick: () => { onCompose({ it, via: "whatsapp" }); } },
    ]} />;
  }
  if (a.kind === "send_chaser" && it.draft?.contactId && may.email) {
    return <button type="button" className="td-main" onClick={() => { onCompose({ it, via: "email" }); }}>{a.label}</button>;
  }
  const label = a.kind === "send_chaser" || a.kind === "tell" ? "Open" : a.label; // nothing to send it with: the record
  return <a className="td-main" href={a.href}>{label}</a>;
}

// One row of the Today list: its coloured tag, what and why, the dashed
// hint when a draft is ready, its one main button (where the old dashboard
// blocks' links went) and the small Done / Later / Stop / Not a fit it offers.
import { useState } from "react";

import { CallNumbers, whose } from "./CallNumbers";
import type { Composing } from "./TodayCompose";
import { TodayMenu } from "./TodayMenu";
import { draftHint, tag, type TodayItem, tone } from "./todayModel";
import type { Choice, LaterWhen } from "./useToday";

export type May = { email: boolean; whatsapp: boolean };

/** The row's words in one line (its name for screen readers). */
export const plainTitle = (it: TodayItem) => it.title.map((t) => t.text).join("");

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
  const lead = it.kind === "lead_follow_up";
  const choose = (gone: Choice["gone"], later?: LaterWhen) => { onChoose({ it, gone, later }); };
  const callee = it.action.kind === "call" ? whose(it) : null;
  return (
    <li className="td-row" aria-label={named}>
      <span className={`td-kind k-${tone(it)}`}>{tag(it, now, zone)}</span>
      <div className="td-what">
        <div>{it.title.map((t, i) => (t.strong ? <b key={i}>{t.text}</b> : <span key={i}>{t.text}</span>))}</div>
        <div className="td-why">{it.why}</div>
        {hint && <span className="td-draft">{hint}</span>}
      </div>
      <div className="td-act">
        <Main it={it} may={may} busy={busy} calling={calling} onCall={callee ? () => { setCalling(!calling); } : undefined}
          onDone={() => { choose("done"); }} onCompose={onCompose} />
        {/* A task on no record: its main button is Done already, so no second one beside it. */}
        {it.choices.filter((c) => !(c === "done" && it.action.kind === "done")).map((c) => {
          if (c === "later" && lead) {
            return <button key={c} type="button" className="td-sm" disabled={busy} title="Follow up in 2 days" aria-label={`Later: ${named}`}
              onClick={() => { choose("later"); }}>In 2 days</button>;
          }
          if (c === "later") {
            return <TodayMenu key={c} label="Later ▾" aria={`Later: ${named}`} disabled={busy}
              items={LATER.map((l) => ({ label: l.label, onPick: () => { choose("later", l.when); } }))} />;
          }
          const words = { done: lead ? "Sent" : "Done", stop: "Stop", not_a_fit: "Not a fit" }[c];
          const tip = { done: lead ? "You sent the follow-up" : "Done: off the list", stop: lead ? "No more follow-ups" : "No more chasers for this",
            not_a_fit: "Close the application: not qualified" }[c];
          return <button key={c} type="button" className="td-sm" disabled={busy} title={tip} aria-label={`${words}: ${named}`}
            onClick={() => { choose(c === "not_a_fit" ? "closed" : c); }}>{words}</button>;
        })}
      </div>
      {calling && callee && <CallNumbers who={callee} href={it.action.href} onClose={() => { setCalling(false); }} />}
    </li>
  );
}

/** The main button: Call shows the numbers, Tell and Send chaser open the draft, Done marks it; the rest open the record. */
function Main({ it, may, busy, calling, onCall, onDone, onCompose }: {
  it: TodayItem; may: May; busy: boolean; calling: boolean;
  onCall?: () => void; onDone: () => void; onCompose: (c: Composing) => void;
}) {
  const a = it.action;
  if (a.kind === "call" && onCall) {
    return <button type="button" className="td-main" aria-expanded={calling} onClick={onCall}>{a.label}</button>;
  }
  if (a.kind === "done") return <button type="button" className="td-main" disabled={busy} onClick={onDone}>{a.label}</button>;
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

// The dashboard's list of formatted CVs made before 1.254.14 that showed the
// candidate's contact details (HyPlug checks them once by itself): which, what
// kind of detail, cleaned or to do by hand, and which client had it. Only there
// while there is one; a row goes for everyone once marked done.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { api, type Schemas, unwrap } from "../api/client";
import { added } from "./documentLabels";
import { ErrorMessage } from "./ErrorMessage";
import "./contact-leaks.css";

type Leak = Schemas["CvContactLeak"];

const KIND: Record<Schemas["CvContactKind"], string> = { phone: "phone", email: "email", linkedin: "LinkedIn", messaging: "messaging or profile link", personal: "personal details or a blanked contact line" };
const STATUS: Record<Schemas["CvContactLeakStatus"], string> = { by_hand: "To do by hand", cleaning: "Being cleaned", cleaned: "Cleaned", deleted: "Deleted since" };
const SHOWN = 5;

const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}` : (words[0] ?? ""));

/** "Client link to Northwind Trading, 3 Dec 2026: opened 4 Dec 2026". */
function sentText(l: Leak, s: Schemas["CvSentOut"]): string {
  if (s.how === "email") return `Emailed to ${s.to}, ${added(s.at)}`;
  return `Client link to ${s.to}, ${added(s.at)}: ${s.openedAt ? `opened ${added(s.openedAt)}` : UNOPENED[l.formatAgain ? "cleaned" : l.status]}`;
}

/** A link not opened while the CV on it showed the details (whether it was since is no matter). */
const UNOPENED: Record<Schemas["CvContactLeakStatus"], string> = {
  by_hand: "not opened yet", cleaning: "not opened yet", cleaned: "not opened before it was cleaned, so it shows the clean CV", deleted: "not opened before it was deleted",
};

/** Cleaned before the client opened their link, so they never had the details. */
const inTime = (l: Leak, s: Schemas["CvSentOut"]) => (l.status === "cleaned" || l.formatAgain) && s.how === "link" && !s.openedAt;

export function ContactLeaks() {
  const queryClient = useQueryClient();
  const [all, setAll] = useState(false);
  const leaks = useQuery({
    queryKey: ["cv-contact-leaks"],
    queryFn: async () => unwrap(await api.GET("/v1/formatted-cvs/contact-leaks")).items,
    refetchInterval: (q) => (q.state.data?.some((l) => l.status === "cleaning") ? 30_000 : false),
  });
  const done = useMutation({
    mutationFn: async (documentIds: string[]) => { unwrap(await api.POST("/v1/formatted-cvs/contact-leaks/done", { body: { documentIds } })); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["cv-contact-leaks"] }),
  });
  const items = leaks.data ?? [];
  if (items.length === 0) return null;
  // Cleaned, and no client had it: nothing for anyone to do.
  const settled = items.filter((l) => l.status === "cleaned" && l.sent.every((s) => inTime(l, s))).map((l) => l.documentId);
  const byHand = items.some((l) => l.status === "by_hand");

  return (
    <section className="panel leaks" aria-labelledby="leaks-title">
      <h3 id="leaks-title">Formatted CVs that showed contact details <span className="badge">{items.length}</span></h3>
      <p className="muted leaks-about">
        HyPlug checked the formatted CVs made before this update and took the details out where it could.
        {byHand && " One uploaded, edited in Word or made long ago, or with a number that may not be a phone, is left to you: open it and take out what is theirs, or format the CV again."}
        {" "}Emails written in Outlook are not known here, so look there too.
      </p>
      <ul className="leaks-rows">
        {(all ? items : items.slice(0, SHOWN)).map((l) => <Row key={l.documentId} leak={l} busy={done.isPending} onDone={() => { done.mutate([l.documentId]); }} />)}
      </ul>
      <div className="row leaks-foot">
        {items.length > SHOWN && <button type="button" className="link" onClick={() => { setAll(!all); }}>{all ? "Show fewer" : `Show all ${String(items.length)}`}</button>}
        {settled.length > 1 && (
          <button type="button" className="link" disabled={done.isPending} onClick={() => { done.mutate(settled.slice(0, 500)); }}>
            Clear the {settled.length} cleaned with no client known
          </button>
        )}
      </div>
      <ErrorMessage error={done.error} />
    </section>
  );
}

function Row({ leak: l, busy, onDone }: { leak: Leak; busy: boolean; onDone: () => void }) {
  return (
    <li className="leaks-row">
      <span className={`leaks-status ${l.status}`}>{STATUS[l.status]}</span>
      <div className="leaks-what">
        <a href={`#/candidates/${l.candidateId}?tab=cv`}><strong>{l.candidateName}</strong></a> <span className="leaks-file">{l.fileName}</span>
        <div className="muted small">Showed their {listed(l.shows.map((k) => KIND[k]))}</div>
        {l.formatAgain && <div className="small">The details are out, but no job is left in it: format the CV again.</div>}
        {l.sent.length > 0
          ? <ul className="leaks-sent small">{l.sent.map((s) => <li key={`${s.how}${s.at}${s.to}`} className={inTime(l, s) ? "muted" : undefined}>{sentText(l, s)}</li>)}</ul>
          : <div className="muted small">No client link or email known</div>}
      </div>
      {l.status !== "cleaning" && <button type="button" className="small-button" disabled={busy} aria-label={`Done with ${l.fileName}`} onClick={onDone}>Done</button>}
    </li>
  );
}

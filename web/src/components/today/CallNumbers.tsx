// A row's Call: the person's numbers, the first copied at once to paste in
// a phone or softphone (nothing dials from here), each copyable, with
// WhatsApp beside them as on their page.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { api, unwrap } from "../../api/client";
import { candidateKey, companyKey, contactKey } from "../../api/keys";
import { CloseIcon, IconButton } from "../ActionIcons";
import { copyText, CopyText } from "../CopyButton";
import { ErrorMessage } from "../ErrorMessage";
import { WhatsAppButton } from "../WhatsApp";
import type { TodayItem } from "./todayModel";

type Whose = { kind: "candidate" | "contact" | "company"; id: string };
type Numbers = { name: string; numbers: { text: string; what: string }[] };

/** Whose numbers a row's Call is for: its candidate, else its contact, else its company. */
export function whose(it: TodayItem): Whose | null {
  const r = it.refs;
  if (r.candidateId) return { kind: "candidate", id: r.candidateId };
  if (r.contactId) return { kind: "contact", id: r.contactId };
  if (r.companyId) return { kind: "company", id: r.companyId };
  return null;
}

async function load(w: Whose): Promise<Numbers> {
  const list = (pairs: [string | null | undefined, string][]) => pairs.flatMap(([text, what]) => (text ? [{ text, what }] : []));
  if (w.kind === "candidate") {
    const c = unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: w.id } } }));
    return { name: c.fullName, numbers: list([[c.phone, "phone number"], [c.altPhone, "alternate phone number"]]) };
  }
  if (w.kind === "contact") {
    const c = unwrap(await api.GET("/v1/contacts/{contactId}", { params: { path: { contactId: w.id } } }));
    return { name: c.fullName, numbers: list([[c.mobile, "mobile number"], [c.phone, "office phone number"]]) };
  }
  const c = unwrap(await api.GET("/v1/companies/{companyId}", { params: { path: { companyId: w.id } } }));
  return { name: c.name, numbers: list([[c.phone, "phone number"]]) };
}

const keyOf = (w: Whose) => (w.kind === "candidate" ? candidateKey(w.id) : w.kind === "contact" ? contactKey(w.id) : companyKey(w.id));

export function CallNumbers({ who, href, onClose }: { who: Whose; href: string; onClose: () => void }) {
  const found = useQuery({ queryKey: [...keyOf(who), "numbers"], queryFn: () => load(who) });
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const first = found.data?.numbers[0]?.text;
  const once = useRef(false);
  useEffect(() => { // the first number copied as soon as it is known
    if (!first || once.current) return;
    once.current = true;
    void copyText(first).then((ok) => { setCopied(ok ? "yes" : "no"); });
  }, [first]);
  const d = found.data;
  return (
    <div className="td-call" role="group" aria-label={d ? `Numbers for ${d.name}` : "Numbers"}>
      <ErrorMessage error={found.error} />
      {!d && !found.error && <span className="muted small">Finding their numbers…</span>}
      {d && d.numbers.length === 0 && <span className="small">No number for {d.name} yet: <a href={href}>add one on their page</a>.</span>}
      {d && d.numbers.length > 0 && (
        <>
          <span className="small td-call-copied" role="status">
            {copied === "yes" ? "Copied: paste it in your phone" : copied === "no" ? "Click a number to copy it" : ""}
          </span>
          {d.numbers.map((n) => <CopyText key={n.text} text={n.text} what={n.what} />)}
          {who.kind !== "company" && <WhatsAppButton subject={{ kind: who.kind, id: who.id, name: d.name }} hasNumber />}
        </>
      )}
      <IconButton label="Close numbers" icon={<CloseIcon />} className="td-call-close" onClick={onClose} />
    </div>
  );
}

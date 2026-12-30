// A row's draft, opened in the usual email composer (to the candidate, or
// the client's contact for a chaser) or the candidate's WhatsApp window.
// Nothing is sent from the list: the person reads, changes and sends it
// there, where consent and do-not-contact apply as always.
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { api, unwrap } from "../../api/client";
import { candidateKey } from "../../api/keys";
import { CloseIcon, IconButton } from "../ActionIcons";
import { EmailComposer } from "../EmailComposer";
import { ErrorMessage } from "../ErrorMessage";
import { ownCancel } from "../ownCancel";
import { WhatsAppDialog } from "../WhatsApp";
import type { TodayItem } from "./todayModel";

export type Composing = { it: TodayItem; via: "email" | "whatsapp" };

/** The candidate's name, from the row's title ("Maju Foods approved Farid Hassan …": its second bold part). */
const candidateName = (it: TodayItem) => it.title.filter((t) => t.strong)[it.kind === "client_answer" ? 1 : 0]?.text ?? "";

export function TodayCompose({ composing: { it, via }, onSent, onClose }: { composing: Composing; onSent: () => void; onClose: () => void }) {
  const draft = it.draft;
  if (!draft) return null;
  if (via === "whatsapp" && it.refs.candidateId) {
    return createPortal(<WhatsAppDialog subject={{ kind: "candidate", id: it.refs.candidateId, name: candidateName(it) }} start={draft.body}
      applicationId={it.refs.applicationId} onClose={onClose} />, document.body);
  }
  return createPortal(<ByEmail it={it} onSent={onSent} onClose={onClose} />, document.body);
}

function ByEmail({ it, onSent, onClose }: { it: TodayItem; onSent: () => void; onClose: () => void }) {
  const draft = it.draft ?? { subject: "", body: "" };
  const toContact = it.kind !== "client_answer" && !!draft.contactId;
  const candidateId = toContact ? undefined : it.refs.candidateId;
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const candidate = useQuery({
    queryKey: candidateKey(candidateId ?? ""),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: candidateId ?? "" } } })),
    enabled: !!candidateId,
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<(() => void) | null>(null); // closing keeps what was written, as the composer's Cancel does
  const close = () => { (closeRef.current ?? onClose)(); };
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);
  const permissions = me.data?.permissions ?? [];
  const to = toContact ? draft.contactName ?? "the client" : candidate.data?.fullName ?? candidateName(it);
  const ready = me.data && (toContact || candidate.data);
  return (
    <dialog ref={dialog} className="panel td-compose" aria-labelledby="td-compose-title" onCancel={(e) => { if (ownCancel(e)) close(); }}>
      <div className="row spread"><h3 id="td-compose-title">Email {to}</h3><IconButton label="Close" icon={<CloseIcon />} onClick={close} /></div>
      <ErrorMessage error={candidate.error ?? me.error} />
      {ready && (
        <EmailComposer permissions={permissions} {...(toContact ? { contactId: draft.contactId, defaultTo: draft.to ?? "" } : {
          candidateId, defaultTo: candidate.data?.email ?? "",
          applications: it.refs.applicationId ? [{ id: it.refs.applicationId, label: "", jobId: it.refs.jobId }] : [], applicationId: it.refs.applicationId,
        })}
          start={{ subject: draft.subject, body: draft.body }} onSent={onSent}
          canManageTemplates={permissions.includes("emails.templates:manage")} canCreateTemplates={permissions.includes("emails.templates:create")}
          canBook={permissions.includes("scheduling:use")} onDone={onClose} closeRef={closeRef} />
      )}
    </dialog>
  );
}

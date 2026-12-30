// "Tell <candidate>" on a client's approval or rejection in the bell
// (1.184.0): the candidate's usual email composer or WhatsApp window, with
// a short message filled in. Nothing is sent another way: an email to
// someone who withdrew consent is refused as always, and the bell offers
// neither for them (the notification has no tell).
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { api, type Schemas, unwrap } from "../../api/client";
import { candidateKey } from "../../api/keys";
import { CloseIcon, IconButton } from "../ActionIcons";
import { EmailComposer } from "../EmailComposer";
import { ErrorMessage } from "../ErrorMessage";
import { ownCancel } from "../ownCancel";
import { useCan } from "../useCan";
import { WhatsAppDialog } from "../WhatsApp";

type Tell = Schemas["TellCandidate"];
export type Telling = { tell: Tell; via: "email" | "whatsapp" };

/** The bell's "Tell Farid: Email · WhatsApp", for those who may send them. */
export function TellActions({ tell, onTell }: { tell: Tell; onTell: (via: Telling["via"]) => void }) {
  const canSend = useCan("emails:send");
  const canNote = useCan("notes:create"); // a WhatsApp is kept as a note
  if (!canSend) return null;
  const first = tell.candidateName.split(/\s+/)[0] || tell.candidateName;
  return (
    <div className="bell-tell">
      <span className="small">Tell {first}:</span>
      <button type="button" className="link" aria-label={`Tell ${tell.candidateName} by email`} onClick={() => { onTell("email"); }}>Email</button>
      {canNote && <button type="button" className="link" aria-label={`Tell ${tell.candidateName} on WhatsApp`} onClick={() => { onTell("whatsapp"); }}>WhatsApp</button>}
    </div>
  );
}

/** The window, over the page (the bell has closed). */
export function TellCandidate({ telling: { tell, via }, onClose }: { telling: Telling; onClose: () => void }) {
  return createPortal(via === "whatsapp"
    ? <WhatsAppDialog subject={{ kind: "candidate", id: tell.candidateId, name: tell.candidateName }} start={tell.message} applicationId={tell.applicationId} onClose={onClose} />
    : <TellByEmail tell={tell} onClose={onClose} />, document.body);
}

function TellByEmail({ tell, onClose }: { tell: Tell; onClose: () => void }) {
  const me = useQuery({ queryKey: ["me"], queryFn: async () => unwrap(await api.GET("/v1/me")), staleTime: 60_000 });
  const candidate = useQuery({
    queryKey: candidateKey(tell.candidateId),
    queryFn: async () => unwrap(await api.GET("/v1/candidates/{candidateId}", { params: { path: { candidateId: tell.candidateId } } })),
  });
  const dialog = useRef<HTMLDialogElement>(null);
  // Closing keeps what was written (in Outlook's Drafts, or here), as the composer's Cancel does.
  const closeRef = useRef<(() => void) | null>(null);
  const close = () => { (closeRef.current ?? onClose)(); };
  useLayoutEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => { node?.close(); };
  }, []);
  const permissions = me.data?.permissions ?? [];
  return (
    <dialog ref={dialog} className="panel tell-dialog" aria-labelledby="tell-title" onCancel={(e) => { if (ownCancel(e)) close(); }}>
      <div className="row spread"><h3 id="tell-title">Email {tell.candidateName}</h3><IconButton label="Close" icon={<CloseIcon />} onClick={close} /></div>
      <ErrorMessage error={candidate.error ?? me.error} />
      {candidate.data && me.data && (
        <EmailComposer permissions={permissions} candidateId={tell.candidateId} defaultTo={candidate.data.email ?? ""}
          applications={[{ id: tell.applicationId, label: "", jobId: tell.jobId }]} applicationId={tell.applicationId}
          start={{ subject: tell.subject, body: tell.message }}
          canManageTemplates={permissions.includes("emails.templates:manage")} canCreateTemplates={permissions.includes("emails.templates:create")}
          canBook={permissions.includes("scheduling:use")} onDone={onClose} closeRef={closeRef} />
      )}
    </dialog>
  );
}

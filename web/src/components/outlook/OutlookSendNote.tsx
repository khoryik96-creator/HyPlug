// The line Outlook Mail shows after a draft is sent or scheduled. "Send now"
// only queues the send (PUT …/send answers 202): the line says it is being
// sent, watches the send under Scheduled, and says "Sent." once Outlook
// confirms it went, or why it did not.
import { useQuery } from "@tanstack/react-query";

import { api, type Schemas, unwrap } from "../../api/client";
import { outlookScheduledKey } from "./OutlookDraftEditor";

type Send = Schemas["OutlookScheduledSend"];

/** How often a send just queued is checked until Outlook settles it. */
export const SEND_WATCH_MS = 3000;

const unsettled = (send: Send | null | undefined) => !send || send.status === "scheduled" || send.status === "confirming";

export function OutlookSendNote({ operation, sendId, onDismiss }: {
  operation: "send" | "schedule"; sendId?: string; onDismiss: () => void;
}) {
  const watch = operation === "send" && !!sendId;
  const send = useQuery({
    queryKey: [...outlookScheduledKey, "watch", sendId],
    enabled: watch,
    // Newest first: one just queued is on the first page.
    queryFn: async () => unwrap(await api.GET("/v1/outlook/scheduled", { params: { query: { offset: 0 } } }))
      .items.find((item) => item.id === sendId) ?? null,
    refetchInterval: (q) => (unsettled(q.state.data) ? SEND_WATCH_MS : false),
  });
  const ok = <>{" "}<button type="button" className="link" onClick={onDismiss}>OK</button></>;
  if (operation === "schedule") {
    return <p className="muted outlook-sent-note" role="status">
      Scheduled: it is under Scheduled (the clock), where it can be changed until it goes.{ok}
    </p>;
  }
  const item = send.data;
  if (item?.status === "sent") return <p className="muted outlook-sent-note" role="status">Sent.{ok}</p>;
  if (!watch || unsettled(item)) {
    return <p className="muted outlook-sent-note" role="status">
      Sending… It is under Scheduled (the clock) until Outlook confirms it went.{ok}
    </p>;
  }
  const why = item?.error ?? (item?.status === "cancelled" ? "The send was cancelled." : "Outlook did not confirm it.");
  return <p className="warning outlook-sent-note" role="alert">
    {item?.status === "uncertain" ? "Not confirmed: " : "Not sent: "}{why} See Scheduled (the clock).{ok}
  </p>;
}

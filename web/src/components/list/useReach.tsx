// How someone is reached from their row: call them, WhatsApp them, email them.
import { type ReactNode, useState } from "react";

import { MailIcon, PhoneIcon } from "../ActionIcons";
import { CallMenu, type Calls } from "../CallMenu";
import type { Person } from "../SeparateEmail";
import { useCan } from "../useCan";
import { WhatsAppDialog, WhatsAppIcon } from "../WhatsApp";
import { RowAct } from "./Cells";

export function useReach(kind: "candidate" | "contact", { onEmail, writing }: {
  /** Opens an email to them; left out for who may not send one. */
  onEmail?: (to: Person) => void;
  /** An email is being written on the page: it is finished or closed first. */
  writing: boolean;
}): { ways: (who: { id: string; name: string; email: string | null | undefined; calls: Calls }) => ReactNode; dialog: ReactNode } {
  const canSend = useCan("emails:send"), canNote = useCan("notes:create"); // a WhatsApp message is kept as a note
  const [to, setTo] = useState<{ id: string; name: string } | null>(null);
  return {
    ways: ({ id, name, email, calls }) => {
      const number = calls.numbers.some(Boolean);
      const cannot = !email ? `${name} has no email address here` : writing ? "Send or close the email you are writing first" : undefined;
      return (
        <>
          <CallMenu {...calls} className="row-act" label={<PhoneIcon />} ariaLabel={`Call ${name}`} />
          {canSend && canNote && <RowAct label={`WhatsApp ${name}`} icon={<WhatsAppIcon />} disabled={!number}
            title={number ? undefined : "Add their phone number, with the country code (+60...), to WhatsApp them"} onClick={() => { setTo({ id, name }); }} />}
          {onEmail && <RowAct label={`Email ${name}`} icon={<MailIcon />} disabled={cannot !== undefined} title={cannot}
            onClick={() => { onEmail({ [kind === "candidate" ? "candidateId" : "contactId"]: id, name, email }); }} />}
        </>
      );
    },
    dialog: to && <WhatsAppDialog subject={{ kind, ...to }} onClose={() => { setTo(null); }} />,
  };
}

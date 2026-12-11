import { useRef } from "react";

import type { Permission } from "../../api/client";
import { CloseIcon, IconButton } from "../ActionIcons";
import { EmailComposer } from "../EmailComposer";
import { OutlookDialog } from "./OutlookDialog";
import type { OutlookProfile } from "./OutlookProfileMail";

export function OutlookATSComposer({ profile, permissions, onClose }: {
  profile?: OutlookProfile; permissions: Permission[]; onClose: () => void;
}) {
  const close = useRef<(() => void) | null>(null); // the composer's: keeps what was written (1.174.0)
  const closing = () => { (close.current ?? onClose)(); };
  return <OutlookDialog className="outlook-draft-dialog outlook-ats-compose" labelledBy="outlook-ats-heading" onCancel={closing}>
    <div className="row spread outlook-draft-head">
      <h3 id="outlook-ats-heading">Write with HyPlug</h3>
      <IconButton label="Close" icon={<CloseIcon />} onClick={closing} />
    </div>
    <EmailComposer {...profile} iconTools permissions={permissions} canManageTemplates={permissions.includes("emails.templates:manage")}
      canCreateTemplates={permissions.includes("emails.templates:create")} canBook={permissions.includes("scheduling:use")}
      onDone={onClose} closeRef={close} />
  </OutlookDialog>;
}

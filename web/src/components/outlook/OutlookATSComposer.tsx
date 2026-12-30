import { useRef } from "react";

import type { Permission } from "../../api/client";
import { CloseIcon, IconButton } from "../ActionIcons";
import { EmailComposer } from "../EmailComposer";
import { OutlookDialog, useOutlookDock, useWhenGone } from "./OutlookDialog";
import type { OutlookProfile } from "./OutlookProfileMail";

export function OutlookATSComposer({ profile, permissions, onClose, inDock = false }: {
  profile?: OutlookProfile; permissions: Permission[]; onClose: () => void;
  /** Opened from the docked mail: docked too, in its place (1.302.0). */
  inDock?: boolean;
}) {
  const close = useRef<(() => void) | null>(null); // the composer's: keeps what was written (1.174.0)
  const over = useRef(false); // sent, or closed here: nothing left to keep
  const done = () => { over.current = true; onClose(); };
  const closing = () => { (close.current ?? done)(); };
  const { docked, button } = useOutlookDock(inDock);
  useWhenGone(() => { if (inDock && !over.current) close.current?.(); });
  return <OutlookDialog className="outlook-draft-dialog outlook-ats-compose" labelledBy="outlook-ats-heading" onCancel={closing} docked={inDock && docked} inDock={inDock}>
    <div className="row spread outlook-draft-head">
      <h3 id="outlook-ats-heading">Write with HyPlug</h3>
      <span className="row">{inDock && button}<IconButton label="Close" icon={<CloseIcon />} onClick={closing} /></span>
    </div>
    <EmailComposer {...profile} iconTools permissions={permissions} canManageTemplates={permissions.includes("emails.templates:manage")}
      canCreateTemplates={permissions.includes("emails.templates:create")} canBook={permissions.includes("scheduling:use")}
      onDone={done} closeRef={close} />
  </OutlookDialog>;
}

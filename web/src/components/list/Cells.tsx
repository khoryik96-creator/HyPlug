// The cells the three lists share: a value with a quiet line under it, when a
// record was last in touch, the initials a chosen row's tick shows on, and the
// actions at a row's end.
import type { InputHTMLAttributes, ReactNode } from "react";

import type { Schemas } from "../../api/client";
import { timeAgo } from "../../labels";
import { companyInitials } from "../ColourDisc";
import { CheckIcon, MailIcon, MeetingIcon, PhoneIcon, TextIcon } from "../ActionIcons";
import type { ColumnWidths } from "../useColumnWidths";
import { WhatsAppIcon } from "../WhatsApp";
import { fullWhen } from "../when";
import type { LastContact } from "./useByIds";
import "./list-look.css";

/** A value and, under it, a quiet line that says more of it. */
export function Two({ children, under }: { children: ReactNode; under?: ReactNode }) {
  return <span className="cell-two"><span>{children}</span>{under && <small>{under}</small>}</span>;
}

type How = Schemas["LastContactHow"];
const HOW: Record<How, { said: string; icon: () => ReactNode }> = {
  general: { said: "Note", icon: TextIcon },
  screening: { said: "Screening call", icon: PhoneIcon },
  call: { said: "Call", icon: PhoneIcon },
  bd_call: { said: "BD call", icon: PhoneIcon },
  update_call: { said: "Update call", icon: PhoneIcon },
  whatsapp: { said: "WhatsApp", icon: WhatsAppIcon },
  interview: { said: "Interview", icon: MeetingIcon },
  internal_interview: { said: "Internal interview", icon: MeetingIcon },
  client_meeting: { said: "Meeting", icon: MeetingIcon },
  email: { said: "Email", icon: MailIcon },
};

/** Not in touch for longer than this: shown in amber. */
export const QUIET_DAYS = 60;
const isQuiet = (at: string, now = Date.now()) => now - Date.parse(at) > QUIET_DAYS * 86_400_000;

/** When a record was last in touch, and how: nothing while it is not known. */
export function LastContactCell({ last, now }: { last: LastContact | null | undefined; now?: number }) {
  if (last === undefined) return null;
  if (last === null) return <span className="last-contact never">Not yet</span>;
  const { said, icon: Icon } = HOW[last.how];
  const ago = timeAgo(last.at, now);
  return (
    <span className={isQuiet(last.at, now) ? "last-contact quiet" : "last-contact"} title={`${said}, ${fullWhen(last.at)}`}>
      <span className="last-how" aria-hidden="true"><Icon /></span>
      <span>{ago.charAt(0).toUpperCase() + ago.slice(1)}<span className="visually-hidden"> ({said})</span></span>
    </span>
  );
}

/** A company's initials in a tile, before its name in another record's row. */
export const CompanyTile = ({ name }: { name: string }) => <span className="co-tile" aria-hidden="true">{companyInitials(name)}</span>;

/**
 * A row's initials where rows can be chosen (useRowPicking): a click anywhere on the row chooses it, and its initials
 * turn into a tick. There is no box to aim at: the one here is for the keyboard and screen readers.
 */
export function PickDisc({ name, children, ...rest }: { name: string; children: ReactNode } & Pick<InputHTMLAttributes<HTMLInputElement>, "checked" | "onChange">) {
  return (
    <span className="pick-disc" title={`Click anywhere on the row to choose ${name}`}>
      {children}
      <input type="checkbox" className="pick-box" aria-label={`Choose ${name}`} {...rest} />
      <span className="pick-mark" aria-hidden="true"><CheckIcon /></span>
    </span>
  );
}

/** The actions' column: it has no heading to see. */
export const ACTS = "acts";
export const ActsHead = ({ widths }: { widths: ColumnWidths }) => <th {...widths.head(ACTS, "Actions")} className="col-acts" />;
export const ActsCell = ({ children }: { children: ReactNode }) => <td className="col-acts"><span className="row-acts">{children}</span></td>;

/** One action at a row's end: an icon that says what it does. */
export function RowAct({ label, icon, href, onClick, title, disabled }: {
  /** With whose it is: "Email Dana Lim". */
  label: string;
  icon: ReactNode;
  href?: string;
  onClick?: () => void;
  /** Why it cannot be pressed, when it cannot. */
  title?: string;
  disabled?: boolean;
}) {
  if (href) return <a className="row-act" href={href} aria-label={label} title={title ?? label}>{icon}</a>;
  return <button type="button" className="row-act" aria-label={label} title={title ?? label} disabled={disabled} onClick={onClick}>{icon}</button>;
}

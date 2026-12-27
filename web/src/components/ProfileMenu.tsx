// The person's menu in the top bar: their name opens it, with their
// account, Settings, Help and Sign out (they had places of their own in the
// top bar). Marked while open; choosing, a click elsewhere or 30 seconds
// closes it. On a phone it shows in the opened menu, as a list.
import { type ReactNode, useRef } from "react";

import { PersonIcon } from "./ActionIcons";
import { useTopbarPanel } from "./topbarPanel";

const Svg = ({ children }: { children: ReactNode }) => (
  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

const SettingsIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </Svg>
);
const HelpIcon = () => <Svg><circle cx="12" cy="12" r="9.5" /><path d="M9.2 9.3a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.5-2.8 4.2" /><path d="M12 17.6h.01" /></Svg>;
const SignOutIcon = () => <Svg><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" /><path d="M15 16l4-4-4-4" /><path d="M19 12H9" /></Svg>;
const Chevron = () => <svg aria-hidden="true" className="profile-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>;

export function ProfileMenu({ name, detail, initials, current, onSignOut }: {
  name: string;
  /** Their role and company, under their name. */
  detail: string;
  initials: string;
  /** The page shown: its item is marked. */
  current: "account" | "settings" | "help" | null;
  onSignOut: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const { open, track } = useTopbarPanel(menu);
  const close = () => { if (menu.current) menu.current.open = false; };
  const item = (page: "account" | "settings" | "help", label: string, icon: ReactNode) => (
    <a href={`#/${page}`} aria-current={current === page ? "page" : undefined} onClick={close}>{icon}<span>{label}</span></a>
  );
  return (
    <details ref={menu} className="who profile-menu" onToggle={track}
      onKeyDown={(e) => { if (e.key === "Escape" && menu.current?.open) { e.preventDefault(); close(); menu.current.querySelector("summary")?.focus(); } }}>
      <summary className="profile-button" aria-expanded={open}>
        <span className="avatar" aria-hidden="true">{initials}</span>
        <span className="visually-hidden">Your account: </span>
        <span className="name"><strong>{name}</strong><small>{detail}</small></span>
        <Chevron />
      </summary>
      <div className="profile-list" role="group" aria-label="Your account">
        {item("account", "Your account", <PersonIcon />)}
        {item("settings", "Settings", <SettingsIcon />)}
        {item("help", "Help", <HelpIcon />)}
        <hr />
        <button type="button" onClick={() => { close(); onSignOut(); }}><SignOutIcon /><span>Sign out</span></button>
      </div>
    </details>
  );
}

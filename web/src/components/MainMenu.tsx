// The top bar's pages (routes.tsx says which), each by its name, or by its
// icon when it has one (the Dashboard's house, 1.199.2): the name is then the
// link's name and tooltip, and shows beside the icon in the phone menu.
import type { Route } from "../routes";
import { Menu } from "./Menu";

/** The top bar's pages; the less used ones (Leads, Reports, Import) under "More". */
export function MainMenu({ routes, current }: { routes: Route[]; current: string }) {
  const link = (r: Route, close?: () => void) => (
    <a key={r.section} href={r.menu?.href} aria-current={current === r.section ? "page" : undefined} onClick={close}
      className={r.menu?.icon ? "nav-icon" : undefined} aria-label={r.menu?.icon ? r.menu.label : undefined} title={r.menu?.icon ? r.menu.label : undefined}>
      {r.menu?.icon}{r.menu?.icon ? <span className="nav-icon-label">{r.menu.label}</span> : r.menu?.label}</a>
  );
  const more = routes.filter((r) => r.menu?.more);
  const open = more.find((r) => r.section === current);
  return (
    <nav id="topbar-menu" aria-label="Main">
      {routes.filter((r) => !r.menu?.more).map((r) => link(r))}
      {more.length > 0 && (
        <Menu label={<>{open?.menu?.label ?? "More"} <span aria-hidden="true">▾</span></>} ariaLabel={open?.menu ? `More pages: ${open.menu.label}` : "More pages"}
          className={open ? "more-pages here" : "more-pages"}>
          {(close) => more.map((r) => link(r, close))}
        </Menu>
      )}
    </nav>
  );
}

import { useQuery } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";

import { api, type Permission, unwrap } from "../api/client";
import { fieldSettingsKey } from "../api/keys";
import type { Route } from "../routes";
import { groupSettings, searchSettings, settingsSearchEntries } from "./settingsNavigation";
import { focusCurrentSetting, useRevealSetting } from "./useSettingsAnchor";
import "./settings-shell.css";

export function SettingsLayout({ section, pages, permissions, children }: {
  section: string; pages: Route[]; permissions: readonly Permission[]; children: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const groups = groupSettings(pages);
  const searching = Boolean(query.trim());
  const body = useRef<HTMLDivElement>(null);
  useRevealSetting(body);
  // The company's own dropdowns are searched too, by name and option, once
  // someone searches and may edit them (1.143.0).
  const editsLists = pages.some((route) => route.section === "settings-lists");
  const fields = useQuery({ queryKey: fieldSettingsKey, queryFn: async () => unwrap(await api.GET("/v1/settings/fields")), enabled: searching && editsLists });
  const matches = searchSettings(settingsSearchEntries(groups, permissions, editsLists ? fields.data?.lists : []), query);

  return (
    <div className="settings-layout">
      <div className="settings-header">
        <h1>Settings</h1>
        <form role="search" aria-label="Settings and features" onSubmit={(e) => {
          e.preventDefault();
          const first = matches[0];
          if (first) {
            setQuery("");
            if (window.location.hash === first.href) focusCurrentSetting(body.current ?? document);
            else window.location.hash = first.href;
          }
        }}>
          <label className="settings-search">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" />
            </svg>
            <input type="search" aria-label="Search settings and features" placeholder="Search settings and features"
              value={query} onChange={(e) => { setQuery(e.target.value); }} onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.stopPropagation();
                  setQuery("");
                }
              }} />
          </label>
        </form>
      </div>
      <div className="settings-search-results" hidden={!searching}>
        <p role="status">
          {matches.length ? `${String(matches.length)} ${matches.length === 1 ? "result" : "results"}` : "No matching settings or features"}
        </p>
        {matches.length > 0 && <ul className="search-hits" aria-label="Settings and feature results">
          {matches.map((item) => (
            <li key={item.href}>
              <a href={item.href} onClick={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                setQuery("");
                if (window.location.hash === item.href) focusCurrentSetting(body.current ?? document);
              }}>
                <span className="search-name">{item.label}</span>
                <span className="search-detail">{item.group}</span>
              </a>
            </li>
          ))}
        </ul>}
      </div>
      <div className="settings-columns">
        <nav className="settings-nav" aria-label="Settings">
          {groups.map((group) => (
            <details key={group.label} open={group.pages.some((route) => section === route.section)}>
              <summary>{group.label}</summary>
              <div className="settings-links">
                {group.pages.map((route) => (
                  <a key={route.section} href={route.menu?.href} aria-current={section === route.section ? "page" : undefined}>{route.menu?.label}</a>
                ))}
              </div>
            </details>
          ))}
        </nav>
        <div className="settings-body" ref={body}>{children}</div>
      </div>
    </div>
  );
}

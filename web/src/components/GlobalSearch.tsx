// One search box in the top bar for everything (1.123.0): candidates,
// contacts, companies and jobs at once, by the dashboard's own rules
// (searchSources.ts: a name, an email or a whole phone number in any way it
// is written, "name - company", several at once split by commas; names alike
// for typos). Results show grouped as you type, each group with its full
// list; only the kinds the person may read are searched. Ctrl+K (or /) goes
// to it from anywhere; the arrows move through the results, Enter opens one,
// Escape closes them.
import { useQueries } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { Permission } from "../api/client";
import { JOB_STATUS } from "../labels";
import { BOXES, type Hit, SHOWN, useSettled } from "./searchSources";
import "./global-search.css";

/** A result as listed: the hit, and whether it came as a name alike (not the words typed). */
type Row = Hit & { alike: boolean };

/** Whether a key press is typing (in a box, or a part of the page that takes text). */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Goes to a page of the app. */
function openAt(href: string) { window.location.hash = href; }

export function GlobalSearch({ permissions }: { permissions: Permission[] }) {
  const boxes = BOXES.filter((b) => permissions.includes(b.permission)).map((b) => b.box);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const q = useSettled(text.trim());
  const found = useQueries({
    queries: boxes.map((box) => ({ queryKey: [...box.key, "quick", q], queryFn: () => box.find(q), enabled: open && q !== "" })),
  });

  // Ctrl+K (or Cmd+K), or / when not typing: to the search from anywhere.
  useEffect(() => {
    const go = (e: KeyboardEvent) => {
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !typing(e.target))) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", go);
    return () => { window.removeEventListener("keydown", go); };
  }, []);
  // A click elsewhere closes the results.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => { document.removeEventListener("mousedown", away); };
  }, [open]);

  if (boxes.length === 0) return null;
  const groups = boxes.map((box, i) => {
    const data = found[i]?.data;
    const rows: Row[] = (data?.blocks ?? []).flatMap((b) => [
      ...b.hits.map((h) => ({ ...h, alike: false })),
      ...(b.hits.length === 0 ? b.similar.map((h) => ({ ...h, alike: true })) : []),
    ]).slice(0, SHOWN);
    return { box, rows, pending: found[i]?.isPending === true && q !== "", failed: found[i]?.isError === true };
  });
  const rows = groups.flatMap((g) => g.rows);
  const go = (href: string) => {
    openAt(href);
    setOpen(false);
    setText("");
    input.current?.blur();
  };
  const searching = groups.some((g) => g.pending);
  const shown = open && q !== "";

  return (
    <div className="global-search" ref={wrap}>
      <form role="search" aria-label="Search everything" onMouseDown={(e) => {
        // The magnifier alone (a laptop's bar): a click on it opens the box.
        if (e.target !== input.current) { e.preventDefault(); input.current?.focus(); }
      }} onSubmit={(e) => {
        e.preventDefault();
        const pick = rows[active] ?? (rows.length > 0 ? rows[0] : undefined);
        if (pick) go(pick.href);
      }}>
        <svg className="global-search-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
        </svg>
        <input ref={input} type="search" value={text} aria-label="Search everything" placeholder="Search names, phones, companies, jobs…"
          role="combobox" aria-expanded={shown} aria-controls="global-search-results" aria-autocomplete="list"
          aria-activedescendant={shown && active >= 0 ? `global-search-${String(active)}` : undefined}
          onFocus={() => { setOpen(true); }}
          onChange={(e) => { setText(e.target.value); setActive(-1); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { setOpen(false); input.current?.blur(); return; }
            if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); setActive((a) => (a + 1) % rows.length); }
            if (e.key === "ArrowUp" && rows.length) { e.preventDefault(); setActive((a) => (a <= 0 ? rows.length - 1 : a - 1)); }
          }} />
        <kbd className="global-search-key" aria-hidden="true">Ctrl K</kbd>
      </form>
      {shown && (
        <div className="global-search-results" id="global-search-results" role="listbox" aria-label="Results">
          {searching && rows.length === 0 && <p className="muted small global-search-note">Searching…</p>}
          {!searching && rows.length === 0 && <p className="muted small global-search-note">Nothing matches “{q}”.</p>}
          {groups.filter((g) => g.rows.length > 0 || g.failed).map((g) => (
            <section key={g.box.label} className="global-search-group" aria-label={g.box.label}>
              <header className="global-search-group-head">
                <span>{g.box.label}</span>
                <a href={`${g.box.list}?q=${encodeURIComponent(text.trim())}`} onClick={() => { setOpen(false); }}>See all</a>
              </header>
              {g.failed && <p className="error small">Could not search {g.box.label.toLowerCase()}. Try again.</p>}
              {g.rows.map((r) => {
                const i = rows.indexOf(r);
                return (
                  <a key={r.id} id={`global-search-${String(i)}`} role="option" aria-selected={i === active} href={r.href}
                    className={`global-search-row${i === active ? " active" : ""}`}
                    onMouseEnter={() => { setActive(i); }} onClick={(e) => { e.preventDefault(); go(r.href); }}>
                    <span className="global-search-name">{r.name}{r.status && <span className={`badge ${r.status}`}>{JOB_STATUS[r.status]}</span>}</span>
                    <span className="muted small">{r.alike ? `Name alike · ${r.detail}` : r.detail}</span>
                  </a>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

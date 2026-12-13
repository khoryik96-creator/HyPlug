// One search box in the top bar for everything (1.123.0): candidates,
// people kept from JobAdder (badged), contacts, companies and jobs at once, by the dashboard's own rules
// (searchSources.ts: a name, an email or a whole phone number in any way it
// is written, "name - company", several at once split by commas; names alike
// for typos). Results show grouped as you type, each group with its full
// list; only the kinds the person may read are searched. Several candidate
// searches at once each show their own results, titled; a search that could
// not be run says why (a number not whole), and a note on one shows with it.
// Ctrl+K (or /) goes to it from anywhere; the arrows move through the
// results, Enter opens one (typed and not searched yet, the first result for
// what is typed, once it is: moving on meanwhile cancels it), Escape closes them.
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { Permission } from "../api/client";
import { JOB_STATUS } from "../labels";
import { BOXES, type Box, type Found, type Hit, SHOWN, useSettled } from "./searchSources";
import "./global-search.css";

/** A result as listed: the hit, whether it came as a name alike (not the words typed), and its
 *  own key (the same candidate may be found by two searches). */
type Row = Hit & { alike: boolean; key: string };
/** What one search found, as listed: titled when a box ran several, with what was said of it. */
type Part = { title?: string; error?: string; note?: string; rows: Row[] };

/** A box's results as listed: each search's first few matches (or names alike, when none). */
function partsOf(box: Box, data: Found | undefined): Part[] {
  return (data?.blocks ?? []).map((b, n) => ({
    title: b.title, error: b.error, note: b.note,
    rows: [...b.hits.map((h) => ({ ...h, alike: false })), ...(b.hits.length === 0 ? b.similar.map((h) => ({ ...h, alike: true })) : [])]
      .slice(0, SHOWN).map((r) => ({ ...r, key: `${box.label}-${String(n)}-${r.id}` })),
  }));
}

/** A box's search for q, as cached (the results shown as you type, and Enter's). */
const quick = (box: Box, q: string) => ({ queryKey: [...box.key, "quick", q], queryFn: () => box.find(q) });

/** Whether a key press is typing (in a box, or a part of the page that takes text). */
const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

/** Goes to a page of the app. */
function openAt(href: string) { window.location.hash = href; }

export function GlobalSearch({ permissions }: { permissions: Permission[] }) {
  const boxes = BOXES.filter((b) => permissions.includes(b.permission)).map((b) => b.box);
  const client = useQueryClient();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null); // the row picked (its key: it stays picked as other groups come in)
  const input = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const waiting = useRef(0); // the Enter waiting for results, by number: Escape, a click elsewhere, typing or opening something cancel it
  const q = useSettled(text.trim());
  const found = useQueries({ queries: boxes.map((box) => ({ ...quick(box, q), enabled: open && q !== "" })) });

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
    const away = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) { waiting.current += 1; setOpen(false); } };
    document.addEventListener("mousedown", away);
    return () => { document.removeEventListener("mousedown", away); };
  }, [open]);

  if (boxes.length === 0) return null;
  const groups = boxes.map((box, i) => {
    const parts = partsOf(box, found[i]?.data);
    const skipped = found[i]?.data?.skipped ?? 0;
    const failed = found[i]?.isError === true;
    const said = parts.some((p) => p.rows.length > 0 || !!p.error || !!p.note || !!p.title); // something to show
    const pending = found[i]?.isPending === true && q !== ""; // still coming: "Searching…"
    // Or searched again (a record added or gone since): what was found shows meanwhile, but Enter waits for the new answer.
    const fetching = pending || found[i]?.isFetching === true;
    return { box, parts, skipped, pending, fetching, failed, shows: said || failed || skipped > 0 };
  });
  const rows = groups.flatMap((g) => g.parts.flatMap((p) => p.rows));
  const at = rows.findIndex((r) => r.key === active);
  const moveOn = () => { waiting.current += 1; };
  const go = (href: string) => {
    moveOn();
    openAt(href);
    setOpen(false);
    setText("");
    input.current?.blur();
  };
  const searching = groups.some((g) => g.pending);
  const shown = open && q !== "";
  const enter = () => {
    const want = text.trim();
    const settled = q === want && !groups.some((g) => g.fetching); // the results shown are all in, and fresh, for what is typed
    const pick = rows[at] ?? (settled ? rows[0] : undefined);
    if (pick) { go(pick.href); return; }
    if (!want || settled) return; // nothing found
    // Typed (or pasted) and not searched yet, or not all in: the first result for what is typed, once it is in
    // (searched again, not as cached: a search shared with one under way).
    const mine = ++waiting.current;
    void Promise.all(boxes.map(async (box) => partsOf(box, await client.query(quick(box, want)).catch(() => undefined)))).then((all) => {
      const first = all.flat().flatMap((p) => p.rows)[0];
      if (first && waiting.current === mine && input.current?.value.trim() === want) go(first.href); // unless moved on meanwhile
    });
  };

  return (
    <div className="global-search" ref={wrap}>
      <form role="search" aria-label="Search everything" onMouseDown={(e) => {
        // The magnifier alone (a laptop's bar): a click on it opens the box.
        if (e.target !== input.current) { e.preventDefault(); input.current?.focus(); }
      }} onSubmit={(e) => { e.preventDefault(); enter(); }}>
        <svg className="global-search-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
        </svg>
        <input ref={input} type="search" value={text} aria-label="Search everything" placeholder="Search names, phones, companies, jobs…"
          role="combobox" aria-expanded={shown} aria-controls="global-search-results" aria-autocomplete="list"
          aria-activedescendant={shown && at >= 0 ? `global-search-${String(active)}` : undefined}
          onFocus={() => { setOpen(true); }}
          onChange={(e) => { moveOn(); setText(e.target.value); setActive(null); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { moveOn(); setOpen(false); input.current?.blur(); return; }
            if (e.key === "ArrowDown" && rows.length) { e.preventDefault(); setActive(rows[(at + 1) % rows.length]?.key ?? null); }
            if (e.key === "ArrowUp" && rows.length) { e.preventDefault(); setActive(rows[at <= 0 ? rows.length - 1 : at - 1]?.key ?? null); }
          }} />
        <kbd className="global-search-key" aria-hidden="true">Ctrl K</kbd>
      </form>
      {shown && (
        <div className="global-search-results" id="global-search-results" role="listbox" aria-label="Results">
          {searching && rows.length === 0 && <p className="muted small global-search-note">Searching…</p>}
          {!searching && !groups.some((g) => g.shows) && <p className="muted small global-search-note">Nothing matches “{q}”.</p>}
          {groups.filter((g) => g.shows).map((g) => (
            <section key={g.box.label} className="global-search-group" aria-label={g.box.label}>
              <header className="global-search-group-head">
                <span>{g.box.label}</span>
                <a href={`${g.box.list}?q=${encodeURIComponent(text.trim())}`} onClick={() => { moveOn(); setOpen(false); }}>See all</a>
              </header>
              {g.failed && <p className="error small">Could not search {g.box.label.toLowerCase()}. Try again.</p>}
              {g.parts.map((p, n) => (
                <div key={n} className={p.title ? "global-search-part" : undefined} role={p.title ? "group" : undefined}
                  aria-label={p.title ? `${g.box.label}: ${p.title}` : undefined}>
                  {p.title && <p className="global-search-title">{p.title}</p>}
                  {p.error ? <p className="warning small global-search-said">{p.error}</p>
                    : p.title && p.rows.length === 0 && <p className="muted small global-search-said">No {g.box.label.toLowerCase()} match “{p.title}”.</p>}
                  {p.rows.map((r) => (
                    <a key={r.key} id={`global-search-${r.key}`} role="option" aria-selected={r.key === active} href={r.href}
                      className={`global-search-row${r.key === active ? " active" : ""}`}
                      onMouseEnter={() => { setActive(r.key); }} onClick={(e) => { e.preventDefault(); go(r.href); }}>
                      <span className="global-search-name">{r.name}{r.status && <span className={`badge ${r.status}`}>{JOB_STATUS[r.status]}</span>}
                        {r.badge && <span className="badge jobadder">{r.badge}</span>}</span>
                      <span className="muted small">{r.alike ? `Name alike · ${r.detail}` : r.detail}</span>
                    </a>
                  ))}
                  {p.note && <p className="muted small global-search-said">{p.note}</p>}
                </div>
              ))}
              {g.skipped > 0 && (
                <p className="muted small global-search-said">{g.skipped} more {g.skipped === 1 ? "search was" : "searches were"} left out: six at a time.</p>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

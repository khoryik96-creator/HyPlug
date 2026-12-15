// The strip of open records above the page: a tab per candidate, contact,
// company or job you opened, named after it, grouped by kind; the one you
// are on marked. Shift-click selects a run of tabs, Ctrl-click (Cmd on a
// Mac) picks several; then close them, or close all. With many open, each
// kind shows its latest few and "+N" lists the rest, and "All open" finds
// any by name. A tab lights green
// when something finished on its record (a CV formatted), until you open it;
// one opened behind the page is marked (a dot, in bold) until you look at it.
// Ctrl-, Shift- or middle-click on a link to a record anywhere opens it as a
// tab here, behind the page you are on, never as a browser tab; middle-click
// on a tab here goes to it (dragging a link or a tab out of the window still
// makes a browser tab). The strip stays at the
// top as the page scrolls. A record's page kept behind the one shown (a call
// still recorded or sorted there) is marked red on its tab, which goes back
// to it; closing that tab asks first. Work that can be started again there
// (Find HR reading LinkedIn) marks it orange instead (1.203.0). Each kind is
// one soft group in its colour, starting with its icon and how many are open
// (1.203.0).
import { type MouseEvent, useEffect, useRef, useState } from "react";

import { useNotifications } from "./Notifications";
import { dropPages, useKeptPages } from "./keptPages";
import { KIND, ORDER } from "./openTabKinds";
import { closeTabs, INLINE, markTabDone, nameTab, newestFirst, type OpenTab, openTab, recordOf, seenTab, useOpenTabs } from "./openRecords";
import { useCan } from "./useCan";

/** Notifications that mean something finished on a record (its tab lights). */
const FINISHED = new Set(["cv_formatted"]);

/** How long a tab opened again glows sky blue (1.203.0). */
export const AGAIN_MS = 2600;
/** The record the strip itself is going to (its tab clicked): not "opened again", so it does not move. */
let byBar: string | null = null;
const fromBar = (href: string) => { byBar = recordOf(href)?.href ?? null; };

/** Goes to another page of the app, from the strip. */
function goTo(href: string) { fromBar(href); window.location.hash = href; }

export function OpenTabs({ hash }: { hash: string }) {
  const tabs = useOpenTabs();
  const kept = useKeptPages();
  const here = recordOf(hash);
  /** The page kept on a record (the latest), if any. */
  const keptOn = (href: string) => kept.filter((k) => recordOf(k.key)?.href === href).at(-1);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const bell = useNotifications(useCan("notifications:read"));
  // A record open already and opened again from elsewhere than its tab (a list, a search, a link): it moves to
  // the left of its kind's row and glows sky blue a moment (1.203.0). Not as the app opens, nor from its tab.
  const [flash, setFlash] = useState<{ href: string; at: number } | null>(null);
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => { setFlash(null); }, AGAIN_MS); return () => { clearTimeout(t); }; }, [flash]);
  const was = useRef<string | null | undefined>(undefined); // the record shown before (undefined: none yet)
  useEffect(() => {
    const before = was.current;
    was.current = here?.href ?? null;
    const viaBar = byBar !== null && byBar === here?.href;
    byBar = null;
    if (!here) return;
    const again = before !== undefined && before !== here.href && !viaBar;
    if (openTab(here.href, here.kind, false, again) && again) setFlash({ href: here.href, at: Date.now() });
    seenTab(here.href);
  }, [here?.href, here?.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // Something finished on an open record you are not looking at: its tab lights green.
  useEffect(() => {
    for (const it of bell.data?.items ?? []) {
      if (it.new && FINISHED.has(it.kind)) markTabDone(it.href, it.id, it.href === here?.href);
    }
  }, [bell.data, here?.href, tabs.length]);
  // Ctrl-, Shift- or middle-click on a record's link: a tab here, not a browser tab.
  useEffect(() => {
    const inBackground = (e: globalThis.MouseEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;
      const link = (e.target as Element | null)?.closest("a[href]");
      if (!link) return;
      if (link.closest(".open-tabs")) {
        // Middle-click on a tab here goes to it; Ctrl and Shift select tabs.
        if (e.button === 1) { e.preventDefault(); fromBar(link.getAttribute("href") ?? ""); window.location.assign(link.getAttribute("href") ?? "#/"); }
        return;
      }
      const record = recordOf(link.getAttribute("href") ?? "");
      if (!record) return;
      e.preventDefault();
      if (openTab(record.href, record.kind, record.href !== recordOf(window.location.hash)?.href, true)) setFlash({ href: record.href, at: Date.now() });
      nameTab(record.href, link.textContent);
    };
    document.addEventListener("click", inBackground, true);
    document.addEventListener("auxclick", inBackground, true);
    return () => { document.removeEventListener("click", inBackground, true); document.removeEventListener("auxclick", inBackground, true); };
  }, []);
  // Kept just under the top bar as the page scrolls (the bar wraps on a phone: its height is measured).
  const [under, setUnder] = useState(0);
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>(".topbar");
    if (!bar || typeof ResizeObserver === "undefined") return undefined;
    const measure = () => { setUnder(bar.offsetHeight); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    return () => { watch.disconnect(); };
  }, []);
  // A "+N" or "All open" list closes on a click elsewhere.
  useEffect(() => {
    const outside = (e: globalThis.MouseEvent) => {
      document.querySelectorAll<HTMLDetailsElement>(".open-tab-more[open]").forEach((d) => { if (!d.contains(e.target as Node)) d.open = false; });
    };
    document.addEventListener("click", outside);
    return () => { document.removeEventListener("click", outside); };
  }, []);
  if (tabs.length === 0) return null;
  // The order on screen: grouped by kind.
  const shown = ORDER.flatMap((k) => tabs.filter((t) => t.kind === k));
  const picked = selected.filter((h) => tabs.some((t) => t.href === h));

  const close = (hrefs: string[]) => {
    const leaving = !!here && hrefs.includes(here.href);
    const working = kept.filter((k) => hrefs.includes(recordOf(k.key)?.href ?? ""));
    // Work going on, or typed and not saved (typedHold.ts: on the page shown too), asks first;
    // busy work finished (Find HR's people are saved as it reads) has nothing to lose.
    const asks = working.filter((k) => !(k.done && k.tone === "busy"));
    if (asks.length > 0 && !window.confirm(`${asks.map((k) => k.why).join(". ")}. Close and ${asks.every((k) => k.tone === "busy") ? "stop it" : "lose it"}?`)) return;
    if (working.length > 0) dropPages(working.map((k) => k.key));
    closeTabs(hrefs);
    setSelected((s) => s.filter((h) => !hrefs.includes(h)));
    if (!here || !leaving) return;
    // The tab you are on: the one beside it opens, or its list.
    const at = shown.findIndex((t) => t.href === here.href);
    const rest = shown.filter((t) => !hrefs.includes(t.href));
    const next = rest[Math.min(at, rest.length - 1)];
    goTo(next ? next.href : KIND[here.kind].list);
  };
  const click = (e: MouseEvent, href: string) => {
    if (e.shiftKey) { // a run of tabs, from the last one clicked
      e.preventDefault();
      const from = shown.findIndex((t) => t.href === (anchor ?? here?.href));
      const to = shown.findIndex((t) => t.href === href);
      const [a, b] = from < 0 ? [to, to] : [Math.min(from, to), Math.max(from, to)];
      setSelected(shown.slice(a, b + 1).map((t) => t.href));
      return;
    }
    setAnchor(href);
    if (e.ctrlKey || e.metaKey) { // one more, or one less
      e.preventDefault();
      setSelected((s) => (s.includes(href) ? s.filter((h) => h !== href) : [...s, href]));
      return;
    }
    setSelected([]);
  };

  /** How a tab is marked: the one on screen, picked, its page working behind (live: red; busy: orange), finished unseen (green), opened unseen. */
  const stateOf = (t: OpenTab) => {
    const current = here?.href === t.href;
    const work = keptOn(t.href); // goes back to the page kept, as it was left
    const away = work && work.key !== hash ? work : undefined; // kept behind the page shown
    const live = away && !away.done && away.tone === "live" ? away : undefined; // its work going on: red
    const busy = away && !away.done && away.tone === "busy" ? away : undefined; // work that can be redone going on: orange
    const done = (t.done && !current) || !!away?.done; // finished unseen: green
    const unseen = !!t.unseen && !current && !done;
    return { current, work, away, live, busy, done, unseen, picked: picked.includes(t.href), again: flash?.href === t.href };
  };
  /** The ring on a "+N" for what is in its list: the strongest first. */
  const ringOf = (list: OpenTab[]) => {
    const st = list.map(stateOf);
    return st.some((x) => x.live) ? "live" : st.some((x) => x.busy) ? "busy" : st.some((x) => x.done) ? "done" : st.some((x) => x.unseen) ? "unseen" : undefined;
  };
  const tabEl = (t: OpenTab, inMenu = false) => {
    const { current, work, away, live, busy, done, unseen, picked: isPicked, again } = stateOf(t);
    const name = t.label || `${KIND[t.kind].word}…`;
    const marks = [current && "current", isPicked && "picked", done && "done", unseen && "unseen", live && "live", busy && "busy", again && "again"].filter(Boolean).join(" ");
    return (
      <span key={t.href} className={`open-tab${marks ? ` ${marks}` : ""}`}>
        <a href={work?.key ?? t.href} aria-current={current ? "page" : undefined}
          onClick={(e) => { click(e, t.href); if (!e.defaultPrevented) fromBar(t.href); if (inMenu && !e.defaultPrevented) e.currentTarget.closest("details")?.removeAttribute("open"); }}
          title={away ? `${name}: ${away.why.charAt(0).toLowerCase()}${away.why.slice(1)}` : done ? `${name}: finished (a CV is formatted)` : unseen ? `${name}: not opened yet` : `${KIND[t.kind].word}: ${name}`}>
          {live && <span className="open-tab-dot live" aria-label={live.why} />}
          {busy && <span className="open-tab-dot busy" aria-label={busy.why} />}
          {done && <span className="open-tab-dot" aria-label={away?.done ? away.why : "finished"} />}
          {unseen && <span className="open-tab-dot new" aria-label="not opened yet" />}
          <span className="open-tab-name">{name}</span>
          {isPicked && <span className="visually-hidden"> (selected)</span>}
        </a>
        <button type="button" className="open-tab-close" aria-label={`Close ${name}`} title="Close" onClick={() => { close([t.href]); }}>×</button>
      </span>
    );
  };
  const needle = find.trim().toLowerCase();
  const found = needle ? shown.filter((t) => t.label.toLowerCase().includes(needle)) : shown;

  return (
    <nav className="open-tabs" aria-label="Open records" style={{ top: under }}
      title="Shift-click selects a run of tabs; Ctrl-click (Cmd on a Mac) picks several"
      onKeyDown={(e) => { if (e.key === "Escape") setSelected([]); }}>
      <div className="open-tab-groups">
        {ORDER.filter((k) => tabs.some((t) => t.kind === k)).map((k) => {
          const all = tabs.filter((t) => t.kind === k);
          const { inline, more } = inlineTabs(all, here?.href);
          const count = `${String(all.length)} ${(all.length === 1 ? KIND[k].word : KIND[k].plural).toLowerCase()} open`;
          return (
            <span key={k} className={`open-tab-group kind-${k}`} role="group" aria-label={KIND[k].plural}>
              {/* Its icon and how many are open, in the kind's colour (the group's name is said by aria-label). */}
              <span className="open-tab-group-head" aria-hidden="true" title={count}>{KIND[k].icon}<span className="open-tab-count">{all.length}</span></span>
              {inline.map((t) => tabEl(t))}
              {more.length > 0 && (
                <details className="open-tab-more">
                  <summary className={ringOf(more)} aria-label={`${String(more.length)} more ${KIND[k].plural.toLowerCase()}`}
                    title={`${String(more.length)} more ${KIND[k].plural.toLowerCase()}`}>+{more.length}</summary>
                  <div className="open-tab-menu" role="dialog" aria-label={`More ${KIND[k].plural.toLowerCase()}`}>{more.map((t) => tabEl(t, true))}</div>
                </details>
              )}
            </span>
          );
        })}
      </div>
      <span className="open-tab-actions">
        {tabs.length > INLINE && (
          <details className="open-tab-more open-tab-all" onToggle={(e) => { if (!e.currentTarget.open) setFind(""); }}>
            <summary title="Find an open record">All open ({tabs.length})</summary>
            <div className="open-tab-menu" role="dialog" aria-label="All open records">
              <input type="search" aria-label="Find an open record" placeholder="Type a name…" value={find} autoFocus
                onChange={(e) => { setFind(e.target.value); }}
                onKeyDown={(e) => {
                  const first = found[0];
                  if (e.key === "Enter" && first) { e.currentTarget.closest("details")?.removeAttribute("open"); goTo(first.href); }
                }} />
              {found.length === 0 ? <p className="muted small">None open by that name.</p> : ORDER.map((k) => {
                const list = found.filter((t) => t.kind === k);
                return list.length > 0 && (
                  <div key={k} className={`open-tab-menu-group kind-${k}`}>
                    <span className="open-tab-group-name">{KIND[k].icon}{KIND[k].plural}<span className="open-tab-count">{list.length}</span></span>
                    {list.map((t) => tabEl(t, true))}
                  </div>
                );
              })}
            </div>
          </details>
        )}
        {picked.length > 0 ? (
          <>
            <span className="muted small">{picked.length} selected</span>
            <button type="button" className="link" onClick={() => { close(picked); }}>Close selected</button>
            <button type="button" className="link" onClick={() => { setSelected([]); }}>Clear</button>
          </>
        ) : (
          <button type="button" className="link" onClick={() => { setSelected(shown.map((t) => t.href)); }}>Select all</button>
        )}
        <button type="button" className="link" onClick={() => { close(shown.map((t) => t.href)); }}>Close all</button>
      </span>
    </nav>
  );
}

export { INLINE };

/** A kind's tabs in the row (the latest opened or opened again, and the one you
 * are on) and the rest, for its "+N" list (newest first). A full row shows its
 * tabs in their place reversed, so the newest (put last) is on the left, beside
 * the kind's icon, where a tab just opened is seen (1.129.0); which ones are in
 * it goes by when they were opened (1.203.0). Pure: unit tested. */
export function inlineTabs<T extends { href: string; at?: number }>(list: T[], current?: string): { inline: T[]; more: T[] } {
  if (list.length <= INLINE + 1) return { inline: list, more: [] };
  const recent = newestFirst(list);
  const keep = new Set(recent.slice(0, INLINE).map((t) => t.href));
  if (current && list.some((t) => t.href === current) && !keep.has(current)) keep.add(current);
  return { inline: list.filter((t) => keep.has(t.href)).reverse(), more: recent.filter((t) => !keep.has(t.href)) };
}

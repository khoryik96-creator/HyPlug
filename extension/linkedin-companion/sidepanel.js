/*
 * The worker's side of the side panel (1.14.0; panel.html is the panel).
 * The companion can open docked beside the page, in Chrome's own side
 * panel, as Kano's DOCK does: Chrome narrows the page to make room (nothing
 * is covered), the panel stays as the recruiter changes tabs in that window,
 * and Chrome's settings choose its side (an extension cannot).
 *
 * - On every start the panel is pointed at panel.html (sidePanel.setOptions).
 * - Only the companion's own panel is answered: a message with no tab (a
 *   panel belongs to the window, a page or frame is in a tab) from exactly
 *   chrome-extension://<this id>/panel.html. panel.html is not web-accessible,
 *   so no site can frame it; a content script or the popup is refused too.
 * - It says what the panel shows (the connected HyPlug, whether it is open
 *   and signed in, the LinkedIn profile in the window's active tab), opens or
 *   shows the HyPlug tab (a page of it, a candidate added, in a new tab beside
 *   it, so nothing unsaved there is lost), and adds the
 *   profile in front to HyPlug on the recruiter's click (sidepanelimport.js,
 *   1.15.0). It sends nothing on LinkedIn.
 * - The tab is always the active tab of the panel's own window: a panel that
 *   could not learn its window is told so, never shown another window's tab.
 * - LinkedIn changes a tab's address and its title one after the other, in
 *   either order, so a title the last person had is not taken as the next
 *   one's name (note() and titleOf() below; since 1.25.4 a title that came
 *   first, a section of the same profile opened and closed, and a member
 *   number turned into the person's own address leave no one nameless).
 */
(() => {
  const PANEL = 'panel.html';
  const READY_WAIT_MS = 1500; // a signed-in HyPlug answers at once; a signed-out one never does

  function configure() {
    try {
      const pending = chrome.sidePanel?.setOptions?.({path: PANEL, enabled: true});
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch { /* a Chrome without the side panel: the popup still works */ }
  }
  configure();
  // 1.16.0's Add | Connect tabs kept the tab chosen (hyplugPanelTab); nothing reads it since 1.16.1, so an update drops it.
  chrome.runtime.onInstalled?.addListener?.(({reason}) => (reason === 'update' ? Promise.resolve().then(() => chrome.storage.local.remove('hyplugPanelTab')).catch(() => {}) : undefined));

  // Per tab, on LinkedIn: the person, job ad or page its address shows (key), since when (at), and its title: whether it
  // is still the one from before the address changed (stale), when it changed (titleAt) and from what (was); and whose
  // page came before (last: what its title said; person: the last profile's name, '' after a page of nobody's, none when
  // not known; owner: the address that title belongs to; from: the address just before; via: a member number with a title
  // of its own, so maybe this same person). Kept over a stop of the worker (storage.session).
  const TITLES = 'hyplugTabTitles';
  const EARLY_MS = 3000; // a title that came this shortly before the address is the next page's
  const SETTLED_MS = 5000; // an address with the same title this long is not between two people any more
  const titles = new Map();
  let ready = Promise.resolve().then(() => chrome.storage.session.get(TITLES))
    .then(got => { for (const [id, seen] of Object.entries(got?.[TITLES] || {})) titles.set(Number(id), seen); }).catch(() => {});
  const keep = () => Promise.resolve().then(() => chrome.storage.session.set({[TITLES]: Object.fromEntries(titles)})).catch(() => {});
  /** What an address shows: a person whatever section of the profile is open, a job ad, or the page itself; '' off LinkedIn. */
  function keyOf(value) {
    try {
      const u = new URL(value);
      if (u.origin !== 'https://www.linkedin.com') return '';
      const person = /^\/in\/([^/]+)/.exec(u.pathname);
      return person ? u.origin + '/in/' + person[1].toLowerCase() : globalThis.hyplugJobs?.jobURL(value) || u.origin + u.pathname; // jobsearch.js: a job ad (1.17.0)
    } catch { return ''; }
  }
  const memberId = key => /\/in\/acoa/.test(key);
  /** A title less its unread count; '' for one that says nothing yet ("LinkedIn", an address while a page loads). */
  const bare = title => {
    const t = String(title ?? '').replace(/^\(\d+\+?\)\s*/, '').replace(/\s+/g, ' ').trim();
    return /^linkedin$/i.test(t) || /^(https?:\/\/)?(www\.)?linkedin\.com(\/|$)/i.test(t) ? '' : t;
  };

  /** Whom or what a title names, to tell two apart: a person by name, any other page by its whole title. */
  const called = (key, title) => (key.includes('/in/') ? nameOf(title) : bare(title));

  // Back on the page the last person's title is from, with no other person between: there is no last person.
  const view = (seen, title) => ({url: seen.key, name: nameOf(title), said: called(seen.key, title), stale: seen.stale && title === seen.title,
    at: seen.at, last: seen.last, person: seen.owner === seen.key && !seen.from.includes('/in/') ? '' : seen.person, from: seen.from, via: seen.via});

  /**
   * What a page the tab leaves tells of the next one: last, person and owner as above, from its own title (settled), else
   * from the page before it. A search, a post or a job ad is nobody's: its title often says the very person clicked there.
   */
  const left = (seen, title, settled) => ({from: seen.key, last: settled ? called(seen.key, title) : seen.last, owner: settled ? seen.key : seen.owner,
    person: !settled ? seen.person : seen.key.includes('/in/') ? nameOf(title) || undefined : ''});

  function note(tabId, change, tab, now) {
    const seen = titles.get(tabId);
    const settled = !!seen && shows(view(seen, seen.title)); // its title was its own
    if (change.url !== undefined) {
      const key = keyOf(change.url);
      if (!key) return titles.delete(tabId);
      if (key === seen?.key) return false; // the same person: Contact info, a /details/ page, another spelling
      const title = bare(change.title ?? tab?.title);
      // LinkedIn set the title first: it changed with the address, or just before it, on a page that had one of its own.
      const own = !settled ? '' : title === seen.title ? seen.was : seen.title;
      const early = !!title && !!own && called(key, own) !== called(key, title)
        && (title !== seen.title || (now - seen.titleAt < EARLY_MS && seen.titleAt - seen.at > EARLY_MS));
      // Back where that title is from, before the page between had one (Home by mistake, LinkedIn's own invitation closed).
      const back = !settled && !!seen && seen.owner === key && title === seen.title;
      titles.set(tabId, {key, at: now, title, titleAt: now, was: '', stale: change.title === undefined && !early && !back,
        ...(seen ? left(seen, early ? own : seen.title, settled) : {last: '', from: ''}), via: settled && !early && memberId(seen.key)});
      return true;
    }
    if (change.title === undefined || !seen) return false;
    const title = bare(change.title);
    if (!title || title === seen.title) return false; // only the unread count changed, or it says nothing yet
    Object.assign(seen, {was: settled ? seen.title : '', title, titleAt: now, stale: false});
    return true;
  }
  chrome.tabs?.onUpdated?.addListener?.((tabId, change, tab) => {
    const now = Date.now();
    if (change.url !== undefined || change.title !== undefined) ready = ready.then(() => { if (note(tabId, change, tab, now)) return keep(); });
  });
  chrome.tabs?.onRemoved?.addListener?.(tabId => { ready = ready.then(() => { if (titles.delete(tabId)) return keep(); }); });

  /** What is known of a tab's title (view); null off LinkedIn. */
  async function titleOf(tab) {
    await ready;
    const key = keyOf(tab?.url), title = bare(tab?.title);
    if (!key) return null;
    let seen = titles.get(tab.id);
    if (seen && seen.key !== key) { // its change is on its way
      seen = {key, at: Date.now(), title, stale: true, ...left(seen, seen.title, shows(view(seen, seen.title)))};
    } else if (!seen) { // open since before the companion looked
      seen = {key, at: 0, title, titleAt: 0, was: '', stale: false, last: '', from: '', via: false};
      titles.set(tab.id, seen);
      void keep();
    }
    return view(seen, title);
  }

  /**
   * Whether a tab's title may be shown for its address. One from before the address changed: when the address itself
   * has the name's words in it, or when it stayed so and is not the last person's (after a member number, the same
   * name is the same person's: LinkedIn put their own address in).
   */
  function shows(seen) {
    if (!seen.stale) return true;
    const words = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
    const name = words(seen.name), slug = seen.url.split('/in/')[1];
    let address = [];
    try { address = words(decodeURIComponent(slug || '')); } catch { /* a broken address */ }
    if (name.length && address.includes(name[0]) && address.includes(name[name.length - 1])) return true;
    return Date.now() - seen.at >= SETTLED_MS && (seen.said !== seen.last || seen.via);
  }

  /** Whether a message comes from the companion's own side panel (Kano's kanoBgIsSidePanelPort). */
  function from(sender) {
    if (!sender || sender.id !== chrome.runtime.id || sender.tab) return false;
    const base = chrome.runtime.getURL(PANEL);
    const url = String(sender.url || '');
    return url === base || url.startsWith(base + '?') || url.startsWith(base + '#');
  }

  // LinkedIn's tab title, "(3) Ana Lim | LinkedIn" or "Ana Lim - Talent Lead - Maju | LinkedIn": the name (Kano's fallback).
  // A dash inside a name (Mary-Jane) stays: only " - " or " – " between parts ends it. "LinkedIn" alone is no name (still loading).
  function nameOf(title) {
    return bare(title).replace(/^(experience|education|skills|contact info)\s+\|\s+(?=.+\|)/i, '') // a section's title: "Experience | Ana Lim | LinkedIn"
      .replace(/\s*\|.*$/, '').replace(/\s+[–-]\s.*$/, '').trim().slice(0, 120);
  }

  /** A LinkedIn profile's own address (linkedin.com/in/<them>), or '' for any other page. */
  function profileOf(value) {
    try {
      const u = new URL(value);
      const m = u.origin === 'https://www.linkedin.com' ? /^\/in\/([A-Za-z0-9_%~-]+)\/?$/.exec(u.pathname) : null;
      return m ? 'https://www.linkedin.com/in/' + m[1] : '';
    } catch { return ''; }
  }

  /**
   * A job ad's tab title, "Finance Manager | Maju Foods | LinkedIn": the job and company, only on the ad's
   * own page (beside a search the title is the search's, so the panel names the ad by its number instead).
   */
  function jobTitleOf(url, title) {
    try { if (!/^\/jobs\/view\//.test(new URL(url).pathname)) return ''; } catch { return ''; }
    const parts = String(title || '').replace(/^\(\d+\+?\)\s*/, '').split(/\s+\|\s+/).filter(p => p && !/^linkedin$/i.test(p));
    return parts.slice(0, 2).join(' · ').replace(/\s+/g, ' ').trim().slice(0, 200);
  }

  /** What the window's active tab is, for the panel: a profile (its address and name), a job ad, LinkedIn, or another page. */
  async function activeTab(windowId) {
    if (windowId === undefined) return {kind: 'unknown'}; // never { active: true } alone: that is every window's tab
    const [tab] = await chrome.tabs.query({active: true, windowId}).catch(() => []);
    const url = typeof tab?.url === 'string' ? tab.url : '';
    const profile = profileOf(url);
    const job = profile ? '' : globalThis.hyplugJobs?.jobURL(url) || ''; // jobsearch.js (1.17.0): an ad, on its page or beside a search
    const seen = profile || job ? await titleOf(tab) : null;
    if (profile) return {kind: 'profile', url: profile, name: shows(seen) ? seen.name : ''};
    if (job) return {kind: 'job', url: job, title: shows(seen) ? jobTitleOf(url, tab.title) : ''};
    try { if (new URL(url).hostname === 'www.linkedin.com') return {kind: 'linkedin'}; } catch { /* not a web page */ }
    return {kind: 'other'};
  }

  /** The connected HyPlug: its address, whether a tab has it open, and whether that tab is signed in. */
  async function hyplug() {
    const origins = await connectedOrigins(); // worker.js
    const tabs = await hyplugTabs(); // callshortcuts.js: the one used last first
    // Signed in as soon as one tab says so; a tab that stays silent (signed out, a login page, frozen) waits no one.
    let timer;
    const ready = !tabs.length ? false : await new Promise(resolve => {
      let left = tabs.length;
      timer = setTimeout(() => resolve(false), READY_WAIT_MS);
      for (const t of tabs) {
        void askPage(t.id, {step: 'importReady'}).then(answer => {
          if (answer?.ready) resolve(true);
          else if (--left === 0) resolve(false);
        });
      }
    });
    clearTimeout(timer);
    const origin = tabs.length ? new URL(tabs[0].url).origin : origins[0] || '';
    // The companion actions an owner or admin turned off for the agency (pagelocations.js, 1.187.0; asked again hourly).
    const off = await globalThis.hyplugPageLocations?.offNow().catch(() => []) ?? [];
    return {origin, connected: origins.length > 0, open: tabs.length > 0, signedIn: ready, off};
  }

  /**
   * Shows the HyPlug tab used last, or opens the connected HyPlug in a new tab of the panel's window.
   * A page of it (url: a candidate added) opens in a new tab beside that HyPlug tab, as Kano's do:
   * the tab itself is never moved away, so a half-filled form or an open dialog there is kept.
   */
  async function openHyPlug(windowId, url) {
    const origins = await connectedOrigins();
    const at = typeof url === 'string' && origins.some(o => url.startsWith(o + '/')) ? url : '';
    const [tab] = await hyplugTabs();
    if (tab && (!at || at.startsWith(new URL(tab.url).origin + '/'))) {
      if (at) await chrome.tabs.create({url: at, windowId: tab.windowId, active: true, openerTabId: tab.id, ...(Number.isInteger(tab.index) ? {index: tab.index + 1} : {})});
      else await chrome.tabs.update(tab.id, {active: true});
      if (chrome.windows?.update) await chrome.windows.update(tab.windowId, {focused: true}).catch(() => {});
      return {shown: true};
    }
    const [origin] = origins;
    if (!origin) throw safeError('Connect a HyPlug first: open it in a tab, click the companion icon, then Connect this HyPlug.');
    await chrome.tabs.create({url: at || origin + '/', windowId, active: true});
    return {opened: true};
  }

  async function handle(message) {
    const {action, args = {}} = message || {};
    const windowId = Number.isInteger(args.windowId) && args.windowId >= 0 ? args.windowId : undefined;
    if (action === 'panelState') {
      const [page, app] = await Promise.all([activeTab(windowId), hyplug()]);
      return {version: chrome.runtime.getManifest().version, hyplug: app, tab: page};
    }
    if (action === 'openHyPlug') return openHyPlug(windowId, args.url);
    if (globalThis.hyplugProfileImport?.actions.includes(action)) return globalThis.hyplugProfileImport.handle(action, windowId, args);
    if (globalThis.hyplugJobAd?.actions.includes(action)) return globalThis.hyplugJobAd.handle(action, windowId, args); // sidepaneljob.js (1.17.0)
    if (globalThis.hyplugOwl?.actions.includes(action)) return globalThis.hyplugOwl.handle(action, windowId, args); // sideowl.js (1.18.0)
    throw safeError('The companion does not know this action. Update it.');
  }

  globalThis.hyplugSidePanel = {from, handle, configure, nameOf, profileOf, titleOf, activeTab, jobTitleOf};
})();

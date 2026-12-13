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
 * - LinkedIn changes the address before the title when one profile leads to
 *   another, so a title is not taken as the name until it has changed after
 *   the address did (the name would otherwise be the previous person's).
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

  // Per tab: the profile or job ad its address last went to, and the title it still had then (stale until it
  // changes): LinkedIn moves the address first, so the last person's name, or the last ad's job, is never shown for the next.
  const titles = new Map();
  chrome.tabs?.onUpdated?.addListener?.((tabId, change, tab) => {
    if (change.url !== undefined) {
      const profile = profileOf(change.url) || globalThis.hyplugJobs?.jobURL(change.url) || ''; // jobsearch.js: a job ad (1.17.0)
      if (profile !== titles.get(tabId)?.profile) titles.set(tabId, {profile, stale: change.title === undefined ? String(tab?.title ?? '') : null});
    } else if (change.title !== undefined && titles.has(tabId)) {
      titles.get(tabId).stale = null;
    }
  });
  chrome.tabs?.onRemoved?.addListener?.(tabId => { titles.delete(tabId); });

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
    const name = String(title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*\|.*$/, '').replace(/\s+[–-]\s.*$/, '').replace(/\s+/g, ' ').trim().slice(0, 120);
    return /^linkedin$/i.test(name) ? '' : name;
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
    if (profile) {
      const seen = titles.get(tab.id);
      const stale = seen?.profile === profile && seen.stale !== null && String(tab.title ?? '') === seen.stale;
      return {kind: 'profile', url: profile, name: stale ? '' : nameOf(tab.title)};
    }
    const job = globalThis.hyplugJobs?.jobURL(url) || ''; // jobsearch.js (1.17.0): an ad, on its page or beside a search
    if (job) {
      const seen = titles.get(tab.id);
      const stale = seen?.profile === job && seen.stale !== null && String(tab.title ?? '') === seen.stale;
      return {kind: 'job', url: job, title: stale ? '' : jobTitleOf(url, tab.title)};
    }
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

  globalThis.hyplugSidePanel = {from, handle, configure, nameOf, profileOf, activeTab, jobTitleOf};
})();

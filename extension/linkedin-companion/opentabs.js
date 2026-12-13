/*
 * No reload after an update (1.21.0). Chrome puts a companion's page scripts
 * only into pages loaded after it was installed, updated or reloaded, and
 * cuts the pages already open off from it: their copy can no longer reach
 * the companion ("Reload WhatsApp (press F5)"). So, loaded by worker.js, this
 * puts this version's scripts into every tab already open on
 *
 * - LinkedIn: the manifest's own page script (Import CV in messages),
 * - WhatsApp Web, while it is on (its access allowed): whatsappsetup.js's
 *   scripts, in their order and worlds (Import CV and Create job),
 * - a connected HyPlug (that exact address): bridge.js (the side panel's
 *   Add to HyPlug, Owl, shortcuts and HyPlug's own calls go through it),
 *
 * in the tab's top frame, as Chrome would on a load. Each script clears an
 * older copy away itself and never runs twice as this companion (whatsapp.js,
 * linkedinmessages.js, bridge.js). Once per loaded companion: Chrome empties
 * storage.session when the companion is updated, reloaded, turned off and on
 * again, or the browser starts, so a worker woken up again later does nothing.
 */
(() => {
  const DONE = 'hyplugOpenTabsDone';
  const WA = 'https://web.whatsapp.com/*';
  // A connected HyPlug's match pattern: the host (a pattern holds no port), as popup.js registers bridge.js.
  const pattern = origin => { const u = new URL(origin); return u.protocol + '//' + u.hostname + '/*'; };
  const originOf = url => { try { return new URL(url).origin; } catch { return ''; } };
  const allowed = origins => chrome.permissions.contains({origins}).catch(() => false);

  /** What goes into which open tabs, in order: [{matches, origin?, files, world?}]. */
  async function plan() {
    const out = [];
    for (const s of chrome.runtime.getManifest().content_scripts || []) out.push({matches: s.matches, files: s.js, world: s.world});
    if (await allowed([WA])) for (const s of globalThis.hiringplugWhatsApp?.scripts || []) out.push({matches: s.matches, files: s.js, world: s.world});
    const saved = (await chrome.storage.local.get('hiringplugOrigins')).hiringplugOrigins;
    for (const origin of Array.isArray(saved) ? saved.filter(o => typeof o === 'string') : []) {
      try { if (await allowed([pattern(origin)])) out.push({matches: [pattern(origin)], origin, files: ['bridge.js']}); } catch { /* not an address */ }
    }
    return out;
  }

  /** Puts the scripts into the open tabs; what could not be put in (a tab still loading elsewhere, a page Chrome guards) is counted. */
  async function addToOpenTabs() {
    let added = 0, failed = 0;
    for (const p of await plan()) { // one after another: WhatsApp's page-world script before its buttons
      const tabs = (await chrome.tabs.query({url: p.matches}).catch(() => []))
        .filter(t => !t.discarded && (!p.origin || originOf(t.url) === p.origin)); // a discarded tab loads again with them
      await Promise.all(tabs.map(t => chrome.scripting.executeScript({target: {tabId: t.id}, files: p.files, ...(p.world ? {world: p.world} : {})})
        .then(() => { added++; }, () => { failed++; })));
    }
    return {added, failed};
  }

  let running = null;
  /** Once per loaded companion (and once at a time): at the worker's start and on Chrome's onInstalled. */
  function once() {
    running ||= (async () => {
      if ((await chrome.storage.session.get(DONE))[DONE]) return null;
      await chrome.storage.session.set({[DONE]: true});
      return addToOpenTabs();
    })();
    return running;
  }

  globalThis.hyplugOpenTabs = {once, addToOpenTabs, plan};
  void once().catch(() => undefined);
})();

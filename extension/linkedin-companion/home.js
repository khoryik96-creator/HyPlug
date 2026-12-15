/*
 * Connected by itself (1.22.0). The Chrome Web Store's companion comes with
 * its HyPlug's address (HOME, written in by the store's package,
 * web/companionStore.ts, from extension/store/home.json) and with access to
 * it (the package's host_permissions), so a recruiter who installs it from
 * the store has nothing to connect. When the companion is installed,
 * updated or the browser starts, and HOME answers as a HyPlug
 * (hyplugcheck.js), bridge.js is registered for it and put into its open
 * tabs, as the popup's Connect does. One disconnected in the popup is not
 * connected again (until it is connected there). The download (a folder)
 * has no HOME: it connects with the popup only.
 */
(() => {
  const HOME = '';
  const ORIGINS_KEY = 'hiringplugOrigins';
  const OFF_KEY = 'hyplugHomeOff';
  // As popup.js: bridge.js's registration for an address, and the host it covers (a pattern holds no port).
  const scriptId = origin => 'bridge-' + Array.from(new TextEncoder().encode(origin), b => b.toString(16).padStart(2, '0')).join('').slice(0, 120);
  const pattern = origin => { const u = new URL(origin); return u.protocol + '//' + u.hostname + '/*'; };
  const home = () => { try { return HOME ? new URL(HOME).origin : ''; } catch { return ''; } };

  async function origins() {
    const saved = (await chrome.storage.local.get(ORIGINS_KEY))[ORIGINS_KEY];
    return Array.isArray(saved) ? saved.filter(o => typeof o === 'string') : [];
  }

  /** Connects HOME unless it is connected already, was disconnected, or does not answer as a HyPlug; true once connected. */
  async function connectHome(isHyPlug = globalThis.hiringplugCheck?.isHyPlug) {
    const origin = home();
    if (!origin || !isHyPlug) return false;
    if ((await chrome.storage.local.get(OFF_KEY))[OFF_KEY]) return false;
    const id = scriptId(origin);
    const registered = (await chrome.scripting.getRegisteredContentScripts({ids: [id]}).catch(() => [])).length > 0;
    if (registered && (await origins()).includes(origin)) return true;
    if (!await chrome.permissions.contains({origins: [pattern(origin)]}).catch(() => false)) return false;
    if (!await isHyPlug(origin)) return false; // tried again at the next start
    await chrome.scripting.unregisterContentScripts({ids: [id]}).catch(() => {});
    await chrome.scripting.registerContentScripts([{id, matches: [pattern(origin)], js: ['bridge.js'], runAt: 'document_idle'}]);
    const all = await origins();
    if (!all.includes(origin)) await chrome.storage.local.set({[ORIGINS_KEY]: [...all, origin]});
    // Its tabs open already get the bridge now, with no reload.
    const tabs = await chrome.tabs.query({url: [pattern(origin)]}).catch(() => []);
    await Promise.all(tabs.filter(t => !t.discarded && new URL(t.url).origin === origin)
      .map(t => chrome.scripting.executeScript({target: {tabId: t.id}, files: ['bridge.js']}).catch(() => undefined)));
    return true;
  }

  /** The popup: disconnecting HOME keeps it off; connecting it again turns it back on. */
  async function homeChosen(origin, connected) {
    if (!home() || origin !== home()) return;
    if (connected) await chrome.storage.local.remove(OFF_KEY);
    else await chrome.storage.local.set({[OFF_KEY]: true});
  }

  let running = null;
  /** Once at a time (the worker's start and Chrome's onInstalled can come together). */
  function connect() {
    running ||= connectHome().catch(() => false).finally(() => { running = null; });
    return running;
  }

  globalThis.hyplugHome = {origin: home, connectHome, connect, homeChosen};
})();

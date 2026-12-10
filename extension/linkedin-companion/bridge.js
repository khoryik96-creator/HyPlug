/*
 * Runs on the HyPlug address the recruiter connected (no other site):
 * passes the page's requests to the companion and its answers back, to this
 * page only. The page asks with window.postMessage(
 *   {source: 'hiringplug-app', type: 'call', id, action, args}, location.origin).
 * The companion asks the page too (a call to record, from a shortcut): sent as
 * {type: 'ask', id, ask}, answered with {source: 'hiringplug-app', type:
 * 'answer', id, answer}; no answer in 5 seconds is none (an older page),
 * or in 2 minutes when it is to start recording (a microphone prompt first),
 * or in 4 when it is a file to import (answered once read), or in 30 seconds
 * when it is whether a LinkedIn profile can be imported (1.15.0), or a
 * LinkedIn job ad to save as a lead (1.17.0), or Owl's chat (1.18.0).
 */
(() => {
  if (globalThis.hiringplugBridge) return;
  globalThis.hiringplugBridge = true;
  const RECORD_WAIT_MS = 120000;
  const IMPORT_WAIT_MS = 240000; // a CV from WhatsApp is answered once HyPlug has read it (1.11.0)
  const CHECK_WAIT_MS = 30000; // whether HyPlug can take a LinkedIn profile: it asks its server first (1.15.0)
  // store: installed from the Chrome Web Store (Chrome updates it), not loaded from a folder.
  const store = Boolean(chrome.runtime.getManifest().update_url);
  // Both may be installed (while moving to the store's): each marks the page (its DOM is
  // shared by every extension's scripts), and the one from a folder stays silent where the
  // store's runs, so nothing is done twice. HyPlug reads the mark to say to remove one.
  const root = document.documentElement;
  const kinds = () => (root.dataset.hyplugCompanions || '').split(' ').filter(Boolean);
  root.dataset.hyplugCompanions = [...new Set([...kinds(), store ? 'store' : 'folder'])].sort().join(' ');
  const silent = () => !store && kinds().includes('store');
  const TWO = 'Two HyPlug companions are installed: remove the one loaded from a folder (chrome://extensions).';
  const send = message => window.postMessage({source: 'hiringplug-companion', ...message}, location.origin);
  const announce = () => send({type: 'ready', version: chrome.runtime.getManifest().version, store});
  window.addEventListener('message', event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || !m || m.source !== 'hiringplug-app') return;
    if (silent()) return;
    if (m.type === 'hello') { announce(); return; }
    if (m.type !== 'call' || typeof m.id !== 'string' || m.id.length > 64 || typeof m.action !== 'string') return;
    chrome.runtime.sendMessage({action: m.action, args: m.args}).then(
      reply => { send({type: 'reply', id: m.id, ...reply}); },
      () => { send({type: 'reply', id: m.id, error: 'The companion was reloaded. Refresh this page.'}); },
    );
  });
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.tab || !m || m.to !== 'hyplug-page' || !m.ask || typeof m.ask !== 'object') return false;
    if (silent()) { reply(m.ask.step === 'ask' ? {why: TWO} : {error: TWO}); return false; }
    const id = crypto.randomUUID();
    const done = answer => { window.removeEventListener('message', listen); clearTimeout(timer); reply(answer); };
    const listen = event => {
      const a = event.data;
      if (event.source !== window || event.origin !== location.origin || !a || a.source !== 'hiringplug-app' || a.type !== 'answer' || a.id !== id) return;
      done(a.answer && typeof a.answer === 'object' ? a.answer : null);
    };
    // Recording may first ask for the microphone in HyPlug: the recruiter is given time to allow it.
    const timer = setTimeout(() => { done(null); }, m.ask.step === 'record' ? RECORD_WAIT_MS : m.ask.step === 'import' ? IMPORT_WAIT_MS
      : ['importCheck', 'jobAdSave', 'owlAsk', 'owlChat', 'owlFind'].includes(m.ask.step) ? CHECK_WAIT_MS : 5000);
    window.addEventListener('message', listen);
    send({type: 'ask', id, ask: m.ask});
    return true; // answered later
  });
  if (!silent()) announce();
})();

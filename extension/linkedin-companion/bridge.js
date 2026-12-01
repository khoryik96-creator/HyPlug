/*
 * Runs on the HyPlug address the recruiter connected (no other site):
 * passes the page's requests to the companion and its answers back, to this
 * page only. The page asks with window.postMessage(
 *   {source: 'hiringplug-app', type: 'call', id, action, args}, location.origin).
 * The companion asks the page too (a call to record, from a shortcut): sent as
 * {type: 'ask', id, ask}, answered with {source: 'hiringplug-app', type:
 * 'answer', id, answer}; no answer in 5 seconds is none (an older page),
 * or in 2 minutes when it is to start recording (a microphone prompt first).
 */
(() => {
  if (globalThis.hiringplugBridge) return;
  globalThis.hiringplugBridge = true;
  const RECORD_WAIT_MS = 120000;
  const send = message => window.postMessage({source: 'hiringplug-companion', ...message}, location.origin);
  // store: installed from the Chrome Web Store (Chrome updates it), not loaded from a folder.
  const announce = () => send({type: 'ready', version: chrome.runtime.getManifest().version, store: Boolean(chrome.runtime.getManifest().update_url)});
  window.addEventListener('message', event => {
    const m = event.data;
    if (event.source !== window || event.origin !== location.origin || !m || m.source !== 'hiringplug-app') return;
    if (m.type === 'hello') { announce(); return; }
    if (m.type !== 'call' || typeof m.id !== 'string' || m.id.length > 64 || typeof m.action !== 'string') return;
    chrome.runtime.sendMessage({action: m.action, args: m.args}).then(
      reply => { send({type: 'reply', id: m.id, ...reply}); },
      () => { send({type: 'reply', id: m.id, error: 'The companion was reloaded. Refresh this page.'}); },
    );
  });
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.tab || !m || m.to !== 'hyplug-page' || !m.ask || typeof m.ask !== 'object') return false;
    const id = crypto.randomUUID();
    const done = answer => { window.removeEventListener('message', listen); clearTimeout(timer); reply(answer); };
    const listen = event => {
      const a = event.data;
      if (event.source !== window || event.origin !== location.origin || !a || a.source !== 'hiringplug-app' || a.type !== 'answer' || a.id !== id) return;
      done(a.answer && typeof a.answer === 'object' ? a.answer : null);
    };
    // Recording may first ask for the microphone in HyPlug: the recruiter is given time to allow it.
    const timer = setTimeout(() => { done(null); }, m.ask.step === 'record' ? RECORD_WAIT_MS : 5000);
    window.addEventListener('message', listen);
    send({type: 'ask', id, ask: m.ask});
    return true; // answered later
  });
  announce();
})();

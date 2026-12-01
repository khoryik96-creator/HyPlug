/*
 * Runs on the HyPlug address the recruiter connected (no other site):
 * passes the page's requests to the companion and its answers back, to this
 * page only. The page asks with window.postMessage(
 *   {source: 'hiringplug-app', type: 'call', id, action, args}, location.origin).
 * The companion asks the page too (a call to record, from a shortcut): sent as
 * {type: 'ask', id, ask}, answered with {source: 'hiringplug-app', type:
 * 'answer', id, answer}; no answer in 5 seconds is none (an older page).
 */
(() => {
  if (globalThis.hiringplugBridge) return;
  globalThis.hiringplugBridge = true;
  const send = message => window.postMessage({source: 'hiringplug-companion', ...message}, location.origin);
  const announce = () => send({type: 'ready', version: chrome.runtime.getManifest().version});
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
    const timer = setTimeout(() => { done(null); }, 5000);
    window.addEventListener('message', listen);
    send({type: 'ask', id, ask: m.ask});
    return true; // answered later
  });
  announce();
})();

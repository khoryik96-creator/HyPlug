/*
 * The worker's side of Import CV and Create job on WhatsApp Web (1.11.0;
 * whatsapp.js is the page's side). It takes a document WhatsApp downloads
 * when asked to (the download is stopped and taken off the Downloads list:
 * the file is read in WhatsApp's own tab), and hands the file to the HyPlug
 * tab used last, which imports it (or opens Add job with it) and answers
 * with the link. It acts only for WhatsApp Web's own page, in its top frame.
 */
(() => {
  const WA = 'https://web.whatsapp.com';
  const CATCH_MS = 15000;
  const MAX_BASE64 = Math.ceil((20 * 1024 * 1024 * 4) / 3) + 4; // 20 MB
  let catching = null; // the download asked for: {tabId, done}

  /** Whether a message comes from WhatsApp Web's page (not another site, frame or extension). */
  const from = sender => sender?.id === chrome.runtime.id && !!sender.tab && sender.frameId === 0 && sender.origin === WA;

  /** Waits for the download WhatsApp starts in that tab after the click (the click comes next). */
  function catchDownload(tabId) {
    catching?.done({error: 'Another file was asked for. Try again.'});
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (catching?.timer !== timer) return;
        catching = null;
        resolve({error: 'WhatsApp did not hand over the file. Click its download arrow once, then Import CV again.'});
      }, CATCH_MS);
      catching = {tabId, timer, done: v => { clearTimeout(timer); catching = null; resolve(v); }};
    });
  }

  // An old install without the downloads right: pictures still work; documents say so (catchDownload's wait ends).
  if (typeof chrome.downloads?.onCreated?.addListener === 'function') chrome.downloads.onCreated.addListener(item => {
    const c = catching;
    if (!c || !String(item.url || '').startsWith('blob:' + WA + '/')) return;
    // Not saved: stopped and taken off the list; the page reads the file from its own address.
    void chrome.downloads.cancel(item.id).catch(() => {}).then(() => chrome.downloads.erase({id: item.id})).catch(() => {});
    c.done({url: item.url, name: String(item.filename || '').split(/[\\/]/).pop().slice(0, 200)});
  });

  const clean = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const AWAKE_MS = 20000;

  /** What waiting brings, the worker kept awake meanwhile (HyPlug may take minutes to read a CV; Chrome stops an idle worker). */
  async function awake(waiting) {
    const tick = setInterval(() => { chrome.runtime.getPlatformInfo?.().catch(() => {}); }, AWAKE_MS);
    try { return await waiting; } finally { clearInterval(tick); }
  }

  /** Hands the file to HyPlug: {status, candidateName, url} or {url} for a job; {error} when it could not. */
  async function importFile(m) {
    if (!['cv', 'job'].includes(m.what) || typeof m.file?.data !== 'string' || !m.file.data) return {error: 'No file came from WhatsApp.'};
    if (m.file.data.length > MAX_BASE64) return {error: 'The file is over 20 MB.'};
    const pages = await hyplugTabs(); // callshortcuts.js: the connected HyPlug tabs, the one used last first
    if (!pages.length) return {error: 'Open HyPlug in a tab (signed in), then try again.'};
    // Asked first, quickly, which can take it: a signed-out tab, or one opened before this companion, cannot.
    const ready = await Promise.all(pages.map(async p => ((await askPage(p.id, {step: 'importReady'}))?.ready ? p : null)));
    const page = ready.find(Boolean);
    if (!page) return {error: 'Sign in to HyPlug in its tab (or refresh it), then try again.'};
    const from = m.from === 'linkedin-message' ? {from: 'linkedin-message'} : {}; // a LinkedIn message's file (1.19.0)
    const answer = await awake(askPage(page.id, {
      step: 'import', ...from, what: m.what, key: clean(m.key, 200),
      file: {name: clean(m.file.name, 200) || (from.from ? 'LinkedIn file' : 'WhatsApp file'), type: clean(m.file.type, 100), data: m.file.data},
      chat: {name: clean(m.chat?.name, 120), number: clean(m.chat?.number, 20)},
    }));
    if (!answer) return {error: 'Refresh your HyPlug tab (the companion was updated), then try again.'};
    if (m.what === 'job' && !answer.error) await chrome.tabs.update(page.id, {active: true}).catch(() => {});
    return answer;
  }

  async function handle(message, sender) {
    if (message?.action === 'whatsappCatchDownload') return catchDownload(sender.tab.id);
    if (message?.action === 'whatsappImport') { // unless turned off by a HyPlug owner or admin (1.187.0)
      if (await globalThis.hyplugPageLocations.off('whatsapp_import')) return {error: globalThis.hyplugPageLocations.OFF};
      return importFile(message);
    }
    return {error: 'The companion does not know this action. Update it.'};
  }

  globalThis.hyplugWhatsAppImport = {from, handle, importFile, awake};
})();

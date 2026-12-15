/*
 * The worker's side of Import CV and Create job in LinkedIn messages (1.19.0;
 * linkedinmessages.js is the page's side), as on WhatsApp Web: the file the
 * recruiter clicked is fetched from LinkedIn (its own address, with the
 * recruiter's LinkedIn sign-in, which the companion may use there) and handed
 * to the HyPlug tab used last, which imports it as a CV (Source LinkedIn) or
 * opens Add job filled in from it (whatsappimport.js importFile).
 *
 * - Only for LinkedIn's own page, in its top frame, and only a file on
 *   LinkedIn's own sites (www.linkedin.com, *.licdn.com): never another
 *   address a page could slip in.
 * - Up to 20 MB; the file passes through memory only.
 * - A file LinkedIn shows with no link (a Download button, December 2026;
 *   companion 1.22.1): the page asks first to catch the download its click
 *   starts; the download is stopped and taken off the Downloads list (nothing
 *   saved), and its address goes back to the page: a file on LinkedIn (then
 *   fetched here, as above) or the page's own copy (blob:), which the page
 *   reads and sends as it is.
 */
(() => {
  const LI = 'https://www.linkedin.com';
  const MAX_BYTES = 20 * 1024 * 1024;
  /** Whether a message comes from LinkedIn's page (not another site, frame or extension). */
  const from = sender => sender?.id === chrome.runtime.id && !!sender.tab && sender.frameId === 0 && sender.origin === LI;
  /** A file on LinkedIn's own sites. */
  function linkedinFile(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' && (u.hostname === 'www.linkedin.com' || u.hostname.endsWith('.licdn.com'));
    } catch { return false; }
  }
  const CATCH_MS = 15000;
  const MAX_BASE64 = Math.ceil((MAX_BYTES * 4) / 3) + 4;
  let catching = null; // the download asked for: {timer, done}
  let pending = null; // what the last catch brings, for the page's linkedinMessageCaught

  /** Waits for the download LinkedIn starts after the click (the click comes next). */
  function catchDownload() {
    catching?.done({error: 'Another file was asked for. Try again.'});
    return new Promise(resolve => {
      const timer = setTimeout(() => {
        if (catching?.timer !== timer) return;
        catching = null;
        resolve({error: 'LinkedIn did not hand over the file. Click its Download once, then try again.'});
      }, CATCH_MS);
      catching = {timer, done: v => { clearTimeout(timer); catching = null; resolve(v); }};
    });
  }
  /** A download from LinkedIn: its file there, or its page's own copy. */
  const caught = url => linkedinFile(url) || String(url || '').startsWith('blob:' + LI + '/');
  if (typeof chrome.downloads?.onCreated?.addListener === 'function') chrome.downloads.onCreated.addListener(item => {
    const c = catching;
    const url = [item.finalUrl, item.url].find(caught);
    if (!c || !url) return;
    // Not saved: stopped and taken off the list; the file is read from its address.
    void chrome.downloads.cancel(item.id).catch(() => {}).then(() => chrome.downloads.erase({id: item.id})).catch(() => {});
    c.done({url, name: String(item.filename || '').split(/[\\/]/).pop().slice(0, 200)});
  });

  const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  /** The bytes as base64, in pieces (a large file at once is too much for one call). */
  function base64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }

  async function importFile(m) {
    if (!['cv', 'job'].includes(m.what)) return {error: 'The companion does not know this action. Update it.'};
    if (m.url === undefined && typeof m.data === 'string') { // the page's own copy, read by the page
      if (!m.data) return {error: 'LinkedIn handed over an empty file.'};
      if (m.data.length > MAX_BASE64) return {error: 'The file is over 20 MB.'};
      return globalThis.hyplugWhatsAppImport.importFile({
        what: m.what, from: 'linkedin-message', key: clean(m.key, 200),
        file: {name: clean(m.name, 200), type: clean(m.type, 100), data: m.data}, chat: {name: clean(m.chat?.name, 120), number: ''},
      });
    }
    if (!linkedinFile(m.url)) return {error: 'That file is not on LinkedIn.'};
    let res;
    try { res = await fetch(m.url, {credentials: 'include'}); } catch { return {error: 'LinkedIn did not hand over the file. Check you are signed in, then try again.'}; }
    if (!res.ok) return {error: 'LinkedIn did not hand over the file. Check you are signed in, then try again.'};
    // Followed to another site (a redirect): not LinkedIn's file.
    if (res.url && !linkedinFile(res.url)) return {error: 'That file is not on LinkedIn.'};
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.length) return {error: 'LinkedIn handed over an empty file.'};
    if (bytes.length > MAX_BYTES) return {error: 'The file is over 20 MB.'};
    const type = clean((res.headers.get('content-type') || '').split(';')[0], 100);
    return globalThis.hyplugWhatsAppImport.importFile({
      what: m.what, from: 'linkedin-message', key: clean(m.key, 200) || m.url.slice(0, 200),
      file: {name: clean(m.name, 200), type, data: base64(bytes)}, chat: {name: clean(m.chat?.name, 120), number: ''},
    });
  }

  async function handle(message) {
    // Two steps, so the page presses LinkedIn's button only once the catch is ready (the off switch can take
    // up to 2 seconds to answer): ready, then what was caught.
    if (message?.action === 'linkedinMessageCatch') {
      if (await globalThis.hyplugPageLocations.off('linkedin_messages')) return {error: globalThis.hyplugPageLocations.OFF};
      pending = catchDownload();
      return {armed: true};
    }
    if (message?.action === 'linkedinMessageCaught') {
      const waiting = pending;
      pending = null;
      return waiting ? waiting : {error: 'LinkedIn did not hand over the file. Try again.'};
    }
    if (message?.action === 'linkedinMessageImport') { // unless turned off by a HyPlug owner or admin (1.187.0)
      if (await globalThis.hyplugPageLocations.off('linkedin_messages')) return {error: globalThis.hyplugPageLocations.OFF};
      return importFile(message);
    }
    return null; // another of LinkedIn's messages, for the worker's own handle
  }

  // LinkedIn tabs already open at an install or update get the page's script from opentabs.js (1.21.0).
  globalThis.hyplugLinkedInMessages = {from, handle, linkedinFile};
})();

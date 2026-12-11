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
  const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

  /** The bytes as base64, in pieces (a large file at once is too much for one call). */
  function base64(bytes) {
    let out = '';
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
  }

  async function importFile(m) {
    if (!['cv', 'job'].includes(m.what)) return {error: 'The companion does not know this action. Update it.'};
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
    if (message?.action === 'linkedinMessageImport') return importFile(message);
    return null; // another of LinkedIn's messages, for the worker's own handle
  }

  /**
   * After an install or update: LinkedIn tabs already open get the page's script too (Chrome adds a manifest's
   * page scripts only to pages loaded afterwards); it runs once per page.
   */
  async function addToOpenTabs() {
    const tabs = await chrome.tabs.query({url: LI + '/*'}).catch(() => []);
    await Promise.all(tabs.map(t => chrome.scripting.executeScript({target: {tabId: t.id}, files: ['linkedinmessages.js']}).catch(() => {})));
  }

  globalThis.hyplugLinkedInMessages = {from, handle, linkedinFile, addToOpenTabs};
})();

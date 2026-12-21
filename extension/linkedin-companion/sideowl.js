/*
 * Owl, in the side panel (1.18.0, brought over from Kano; panelowl.js is the
 * panel's side): the recruiter's own chat with their agency's AI, through the
 * open HyPlug tab (signed in), which asks with its own sign-in (the companion
 * holds none): the agency's AI provider and monthly allowance, the chat kept
 * in HyPlug (the same in every panel and on every computer).
 *
 * - owlChat: whether the AI is on, and the chat as it is now.
 * - owlAsk: a question. With Read page on, the page in the panel's window's
 *   active tab goes with it, as Kano reads it: the text selected (when more
 *   than a few words), else the page's main text, up to 12,000 characters, and
 *   on a LinkedIn profile its person's name (HyPlug takes the name, emails,
 *   links, phone numbers and amounts out before the AI sees it). Only pages the
 *   companion may read (LinkedIn, and sites it was given): else it says so.
 *   Never HyPlug's own pages (its records reach its AI only by its own rules).
 * - owlFind: /find in HyPlug's own search (no AI). With nothing after it, the
 *   text selected on the page, else the LinkedIn profile's name.
 * - owlFile (1.19.0): a file dropped on Owl (a CV or a job description),
 *   handed to that HyPlug tab, which imports it as a CV from WhatsApp is
 *   (what cv) or opens Add job filled in from it (what job, that tab brought
 *   to the front). Up to 20 MB.
 * - owlListen (1.19.0): a question asked aloud, its recording read into words
 *   by HyPlug's speech reader (Whisper), as dictation is. Up to 10 MB.
 * - owlRate (1.25.0, HyPlug 1.244.0): a thumbs up or down on one of the
 *   answers, with an optional short correction (300 characters), or none to
 *   take it back. HyPlug keeps it for the agency, cleaned, and Bola learns
 *   from it. With a correction goes the name of the person whose profile is
 *   in front, so HyPlug takes it out (never kept).
 */
(() => {
  const PAGE_TEXT = 12000;
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

  /** In the page (self-contained: Chrome copies it in): the selection, or the main text; a profile's name. */
  function readPageInPage(cap) {
    try {
      const selection = String((window.getSelection && window.getSelection()?.toString()) || '').trim();
      const region = document.querySelector('main') || document.querySelector('article') || document.body;
      const raw = selection.length > 40 ? selection : String((region && region.innerText) || (document.body && document.body.innerText) || '');
      const body = raw.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, cap);
      const profile = /(^|\.)linkedin\.com$/i.test(location.hostname) && /^\/in\//.test(location.pathname);
      const h1 = profile ? document.querySelector('main h1') || document.querySelector('h1') : null;
      const person = h1 ? String(h1.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
      return {url: location.href, title: String(document.title || '').slice(0, 300), text: body, person, selection: selection.slice(0, 200)};
    } catch { return null; }
  }

  async function activeTab(windowId) {
    if (windowId === undefined) throw safeError('The companion could not tell which window this is. Undock, then Dock again.');
    const [tab] = await chrome.tabs.query({active: true, windowId}).catch(() => []);
    return tab || null;
  }

  /** The page in front, read (or why not). */
  async function readPage(windowId) {
    const tab = await activeTab(windowId);
    if (!tab || !/^https?:/i.test(tab.url || '')) return {why: 'This tab is not a web page Owl can read.'};
    // Never HyPlug's own pages: what HyPlug shows goes to its AI only by its own rules (its AI assistant).
    let origin = '';
    try { origin = new URL(tab.url).origin; } catch { /* checked above */ }
    if ((await connectedOrigins()).includes(origin)) return {why: "Owl does not read HyPlug's own pages: use HyPlug's AI assistant on a record instead."};
    const [done] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readPageInPage, args: [PAGE_TEXT]}).catch(() => []);
    const page = done?.result;
    if (!page || !String(page.text || '').trim()) return {why: 'Owl can read LinkedIn pages (and sites the companion was given): it answered without this one.'};
    return {page};
  }

  /** What HyPlug answered, or why not in its words. */
  function answered(answer) {
    if (!answer) throw safeError('HyPlug did not answer. Refresh its tab (the companion was updated), then try again.');
    if (typeof answer.error === 'string' && answer.error) throw safeError(text(answer.error, 300));
    return answer;
  }

  async function hyplugPage() {
    return globalThis.hyplugProfileImport.takingPage(); // sidepanelimport.js: the signed-in HyPlug tab
  }

  const MAX_FILE = Math.ceil((20 * 1024 * 1024 * 4) / 3) + 4; // 20 MB, in base64
  const MAX_AUDIO = Math.ceil((10 * 1024 * 1024 * 4) / 3) + 4; // 10 MB
  let dropped = 0;

  /** A file dropped on Owl, to HyPlug: the candidate (or Add job opened) with its link, or why not. */
  async function file(page, args) {
    const f = args.file;
    if (!['cv', 'job'].includes(args.what) || typeof f?.data !== 'string' || !f.data) throw safeError('No file came with it. Drop it on Owl again.');
    if (f.data.length > MAX_FILE) throw safeError('The file is over 20 MB.');
    // HyPlug answers once the CV is read (up to 3 minutes): the worker kept awake meanwhile.
    const answer = answered(await globalThis.hyplugWhatsAppImport.awake(askPage(page.id, {
      step: 'import', from: 'owl', what: args.what, key: `owl:${Date.now()}:${++dropped}`,
      file: {name: text(f.name, 200) || 'File dropped on Owl', type: text(f.type, 100), data: f.data}, chat: {name: '', number: ''},
    })));
    if (args.what === 'job') await chrome.tabs.update(page.id, {active: true}).catch(() => {});
    return answer;
  }

  /** A question asked aloud, as words (or why not). */
  async function listen(page, args) {
    const audio = args.audio;
    if (typeof audio?.data !== 'string' || !audio.data) throw safeError('Nothing was recorded.');
    if (audio.data.length > MAX_AUDIO) throw safeError('The recording is over 10 MB: ask in shorter parts.');
    return answered(await globalThis.hyplugWhatsAppImport.awake(askPage(page.id, {step: 'owlListen', audio: {type: text(audio.type, 100) || 'audio/webm', data: audio.data}})));
  }

  async function handle(action, windowId, args = {}) {
    const page = await hyplugPage();
    if (action === 'owlChat') return answered(await askPage(page.id, {step: 'owlChat'}));
    if (action === 'owlFile') return file(page, args);
    if (action === 'owlListen') return listen(page, args);
    if (action === 'owlRate') {
      const answerId = typeof args.answerId === 'string' && /^ask_[0-9a-z]{26}$/.test(args.answerId) ? args.answerId : '';
      if (!answerId || !['up', 'down', 'none'].includes(args.rating)) throw safeError('That answer cannot be rated.');
      const correction = typeof args.correction === 'string' ? args.correction.trim().slice(0, 300) : '';
      const person = correction ? text((await readPage(windowId).catch(() => ({}))).page?.person, 200) : '';
      return answered(await askPage(page.id, {step: 'owlRate', answerId, rating: args.rating, ...(correction ? {correction} : {}), ...(person ? {person} : {})}));
    }
    if (action === 'owlFind') {
      let q = text(args.q, 300);
      if (!q) {
        const read = await readPage(windowId);
        q = text(read.page?.selection, 200) || text(read.page?.person, 200);
        if (!q) throw safeError('Write a name, email or phone after /find (or select a name on the page, or open a LinkedIn profile).');
      }
      return {q, ...answered(await askPage(page.id, {step: 'owlFind', q}))};
    }
    // owlAsk
    const question = typeof args.question === 'string' ? args.question.trim().slice(0, 1000) : '';
    if (!question) throw safeError('Write your question first.');
    let read = {};
    if (args.readPage === true) read = await readPage(windowId);
    const sent = read.page ? {url: read.page.url, title: read.page.title, text: read.page.text, ...(read.page.person ? {person: read.page.person} : {})} : undefined;
    return {...answered(await askPage(page.id, {step: 'owlAsk', question, ...(sent ? {page: sent} : {})})),
      ...(read.why ? {pageNote: read.why} : {}), ...(sent ? {pageRead: true} : {})};
  }

  globalThis.hyplugOwl = {handle, actions: ['owlChat', 'owlAsk', 'owlFind', 'owlFile', 'owlListen', 'owlRate'], readPageInPage};
})();

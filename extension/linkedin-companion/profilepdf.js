/*
 * HyPlug LinkedIn companion, its service worker's second part (loaded by
 * worker.js, sharing its tabs and checks): a person's profile as LinkedIn's
 * own PDF, for a new candidate in HyPlug. In a background tab the companion
 * owns, pdf.js clicks the profile's More > Save to PDF, as the recruiter
 * would; LinkedIn makes the PDF and hands it to the browser, which would
 * save it in Downloads. That download is stopped and taken off the list, the
 * file is fetched with the recruiter's LinkedIn sign-in (only from LinkedIn
 * or its file servers), and it goes back only to the HyPlug page that asked.
 * HyPlug imports it like a LinkedIn PDF dropped there.
 */
async function injectPdf(tabId, func, args, message) {
  try {
    const [present] = await chrome.scripting.executeScript({target: {tabId}, func: () => !!globalThis.HiringplugPdf});
    if (!present?.result) await chrome.scripting.executeScript({target: {tabId}, files: ['pdf.js']});
    const [read] = await chrome.scripting.executeScript({target: {tabId}, func, args});
    return read?.result;
  } catch { throw safeError(message); }
}

// LinkedIn's PDF of a profile: from LinkedIn (or its file servers) only, or a
// file the LinkedIn page made itself (blob:).
const PDF_READS = 150; // steps of half a second, or more, while the profile and its PDF come
const PDF_MAX_BYTES = 10 * 1024 * 1024; // what HyPlug takes (HP_MAX_UPLOAD_BYTES)
const pdfHost = /^https:\/\/(?:www\.linkedin\.com|[a-z0-9-]+\.licdn\.com)\//;
const pdfBlob = /^blob:https:\/\/www\.linkedin\.com\//;
function linkedinPdf(url, mime = '', filename = '') {
  if (typeof url !== 'string') return false;
  if (pdfBlob.test(url)) return !mime || /pdf/i.test(mime) || /\.pdf$/i.test(filename);
  return pdfHost.test(url) && (/pdf/i.test(mime) || /\.pdf$/i.test(filename) || /\/ambry\/|\.pdf(?:$|\?)/i.test(url));
}

// A link's part as written, or as given when it is not well formed ("%E0").
const decoded = text => { try { return decodeURIComponent(text); } catch { return text; } };
// The person a LinkedIn address is about (linkedin.com/in/<them>/…), or ''.
function profileOf(url) {
  try {
    const u = new URL(url);
    const m = u.hostname === 'www.linkedin.com' ? /^\/in\/([^/]+)/.exec(u.pathname) : null;
    return m ? decoded(m[1]).toLowerCase() : '';
  } catch { return ''; }
}

// A download's type that names no kind of file: LinkedIn's PDF may come so.
const unnamedType = /^(?:|application\/(?:octet-stream|x-download|force-download|download)|binary\/octet-stream)$/i;
// Whether a download's referrer is a page other than this profile (or its own pages): another tab's.
function fromAnotherPage(referrer, profileUrl) {
  if (!referrer) return false;
  try { if (new URL(referrer).pathname === '/') return false; } catch { return false; }
  return profileOf(referrer) !== profileOf(profileUrl);
}

// Watches, while a profile's "Save to PDF" runs, for the PDF LinkedIn hands
// the browser: a download (stopped and taken off the Downloads list: HyPlug
// keeps it, not the Downloads folder), or a tab LinkedIn opens with it. A
// download from a page about someone else (another LinkedIn tab saving its
// own PDF meanwhile) is left alone.
//
// Once Save to PDF was clicked (armed: 1.10.3), a download from LinkedIn is
// taken whatever its address says (LinkedIn changes it; its bytes must still
// be a PDF), unless its type names another kind of file (a page, a picture, a
// Word file, a zip: 1.13.3), and every download seen is noted (its site and
// type, never its address) to say what LinkedIn did if no PDF came. A download
// whose referrer is any other LinkedIn page (a message, the feed: the
// recruiter's own, from another tab) is never taken (1.13.3).
//
// A download taken is stopped at once (so it is not saved meanwhile), but it
// leaves the Downloads list only once its bytes prove a PDF (keep). One that
// is not a PDF was not LinkedIn's: it is given back, downloaded again as
// Chrome would have, and the wait goes on (giveBack); so is whatever is still
// held when Get PDF ends without a PDF (1.13.3).
//
// What is still open: Chrome does not say which tab a download came from. A
// PDF the recruiter downloads in another LinkedIn tab while this waits, whose
// referrer names no page (LinkedIn's file servers are given only
// https://www.linkedin.com/, and so is a download from LinkedIn's home page),
// cannot be told from this profile's: it may be taken as this profile's PDF.
function catchPdf(profileUrl) {
  const caught = {url: '', mine: false, tabId: null, armed: false, proven: false, held: [], given: new Set(), seen: []};
  // Off the Downloads list, and out of the folder if it finished before it was stopped.
  const erase = id => chrome.downloads.search({id})
    .then(found => (found?.[0]?.state === 'complete' ? chrome.downloads.removeFile(id) : null))
    .catch(() => {})
    .then(() => chrome.downloads.erase({id}))
    .catch(() => {});
  // Downloaded again as it was asked for (the recruiter's), and the stopped one taken off the list; one
  // that finished before it was stopped, or a page's own file (blob:, which cannot be fetched again), stays.
  // True when the file is in Downloads after all (finished already, or downloaded again).
  const giveBackOne = async (h, again) => {
    await h.stopped;
    const [found] = await chrome.downloads.search({id: h.id}).catch(() => []);
    if (found?.state === 'complete') return true;
    if (pdfBlob.test(h.url)) return false;
    if (again.has(h.url)) { await chrome.downloads.erase({id: h.id}).catch(() => {}); return true; }
    again.add(h.url);
    if (!Number.isInteger(await chrome.downloads.download({url: h.url}).catch(() => null))) return false;
    await chrome.downloads.erase({id: h.id}).catch(() => {});
    return true;
  };
  const onDownload = item => {
    const url = item?.finalUrl || item?.url;
    if (caught.given.has(url) || caught.given.has(item?.url)) return; // given back: the recruiter's
    if (caught.armed && caught.seen.length < 5) {
      let site = 'an unknown site';
      try { site = new URL(String(url).replace(/^blob:/, '')).hostname; } catch { /* kept as unknown */ }
      caught.seen.push(`${site} (${item?.mime || 'no type'})`);
    }
    // Armed, LinkedIn's download is taken when its type says nothing (none, or just bytes).
    const fromLinkedIn = typeof url === 'string' && (pdfHost.test(url) || pdfBlob.test(url)) && unnamedType.test(item?.mime || '');
    if (!(linkedinPdf(url, item.mime, item.filename) || (caught.armed && fromLinkedIn))) return;
    // A referrer naming another page (someone else's profile, a message, the feed) is another tab's
    // download; one naming no page (LinkedIn's file server is given only https://www.linkedin.com/)
    // may be this one.
    const about = profileOf(item.referrer || '');
    if (fromAnotherPage(item.referrer, profileUrl)) return;
    // The PDF taken already: only a late copy of it is kept out of Downloads (its address, or from
    // this profile), never a file downloaded meanwhile from another LinkedIn tab.
    if (caught.url && url !== caught.url && about !== profileOf(profileUrl)) return;
    const mine = about !== '' && about === profileOf(profileUrl); // its referrer names this profile
    if (!caught.url) { caught.url = url; caught.mine = mine; } // one taken already (noted in the page): this late download only kept out of Downloads
    const id = item.id;
    const stopped = chrome.downloads.cancel(id).catch(() => {});
    if (caught.proven) void stopped.then(() => erase(id)); // a late copy of the PDF taken
    else caught.held.push({id, url, stopped, mine});
  };
  const onUpdated = (tabId, change, tab) => {
    const url = change?.url || '';
    if (caught.url || !url || !linkedinPdf(url) || caught.given.has(url)) return;
    if (!owned.has(tabId) && !owned.has(tab?.openerTabId) && !viewed.has(tab?.openerTabId)) return;
    // Opened from our own background tab: LinkedIn's answer (not a PDF is said at once). From a tab the
    // recruiter looked at, it may be their own click: not a PDF, and the wait goes on.
    caught.url = url; caught.tabId = tabId; caught.mine = owned.has(tabId) || owned.has(tab?.openerTabId);
  };
  chrome.downloads.onCreated.addListener(onDownload);
  chrome.tabs.onUpdated.addListener(onUpdated);
  return {
    caught,
    arm() { caught.armed = true; },
    stop() { chrome.downloads.onCreated.removeListener(onDownload); chrome.tabs.onUpdated.removeListener(onUpdated); },
    /**
     * The bytes of caught.url are a PDF: what was held of it (its address, or from this profile) leaves
     * the list; anything else held (a download from another tab while a noted address was read) is given
     * back, as its bytes were never proven a PDF.
     */
    async keep() {
      caught.proven = true;
      const held = caught.held.splice(0);
      const ours = held.filter(h => h.url === caught.url || h.mine);
      const again = new Set();
      for (const h of held.filter(x => !ours.includes(x))) { caught.given.add(h.url); await giveBackOne(h, again); }
      await Promise.all(ours.map(h => h.stopped.then(() => erase(h.id))));
    },
    /**
     * caught.url is not a PDF (or, all: Get PDF ended without one): not LinkedIn's PDF but the recruiter's
     * file. Its downloads are given back, and the next download held (from this profile) is tried.
     * True when one of them is in Downloads now.
     */
    async giveBack(all = false) {
      const bad = caught.url, badTab = caught.tabId;
      if (bad) caught.given.add(bad);
      const back = caught.held.filter(h => all || h.url === bad);
      caught.held = caught.held.filter(h => !back.includes(h));
      caught.url = caught.held[0]?.url || ''; caught.mine = caught.held[0]?.mine || false; caught.tabId = null;
      // A tab LinkedIn opened with the address that was not a PDF is closed, unless looked at.
      if (bad && Number.isInteger(badTab)) await closePdfTab(badTab, bad);
      const again = new Set();
      let left = false;
      for (const h of back) { caught.given.add(h.url); left = (await giveBackOne(h, again)) || left; }
      return left;
    },
  };
}

// LinkedIn's page, in its own world (1.13.0): the PDF it makes after Save to
// PDF is noted where the page has it, before Chrome downloads it, as Chrome
// may block a download that starts without a person's click in a background
// tab (and then says nothing). Noted: a PDF the page makes itself (blob:, kept
// a minute after the page lets it go, to be read), a link it opens or clicks,
// and a LinkedIn file address (ambry) in its requests' answers (read through
// Response and XMLHttpRequest, whoever holds fetch). Called before each step
// until Save to PDF is clicked: what was noted before (a Featured document's
// address, say) is forgotten, so only what comes after the click counts.
// Only addresses are kept, at most 10; nothing is sent.
function notePdfs() {
  if (window.hyplugNotedPdfs) { window.hyplugNotedPdfs.length = 0; return; }
  const noted = window.hyplugNotedPdfs = [];
  const keep = u => { if (typeof u === 'string' && noted.length < 10 && !noted.includes(u)) noted.push(u); };
  const pdfish = u => /^blob:https:\/\/www\.linkedin\.com\/|\/ambry\/|\.pdf(?:$|\?)/i.test(String(u || ''));
  const inText = text => {
    for (const m of String(text).matchAll(/"(https:(?:\\\/|\/){2}www\.linkedin\.com(?:\\\/|\/)ambry(?:\\\/|\/)[^"]*)"/g)) {
      try { keep(JSON.parse(`"${m[1]}"`)); } catch { /* not an address after all */ }
    }
  };
  const createObjectURL = URL.createObjectURL;
  URL.createObjectURL = function (o) {
    const u = createObjectURL.apply(this, arguments);
    try { if (o && /pdf/i.test(o.type || '')) keep(u); } catch { /* left alone */ }
    return u;
  };
  const revokeObjectURL = URL.revokeObjectURL;
  URL.revokeObjectURL = function (u) {
    if (noted.includes(u)) { setTimeout(() => { revokeObjectURL.call(URL, u); }, 60000); return; } // read first
    return revokeObjectURL.apply(this, arguments);
  };
  const open = window.open;
  window.open = function (u) {
    try { const href = new URL(String(u), location.href).href; if (pdfish(href)) keep(href); } catch { /* left alone */ }
    return open.apply(this, arguments);
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    try { if (pdfish(this.href)) keep(this.href); } catch { /* left alone */ }
    return click.apply(this, arguments);
  };
  const json = Response.prototype.json, text = Response.prototype.text;
  Response.prototype.text = async function () { const t = await text.call(this); try { inText(t); } catch { /* left alone */ } return t; };
  Response.prototype.json = async function () {
    const value = await json.call(this);
    try { inText(JSON.stringify(value)); } catch { /* left alone */ }
    return value;
  };
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => { try { if (typeof this.responseText === 'string') inText(this.responseText); } catch { /* not text */ } });
    return send.apply(this, arguments);
  };
}

// What the page noted after Save to PDF (notePdfs): LinkedIn's PDF, if it made one, among them.
async function notedPdfs(tabId) {
  const [read] = await chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func: () => window.hyplugNotedPdfs || []}).catch(() => [{}]);
  return (Array.isArray(read?.result) ? read.result : []).filter(u => typeof u === 'string' && (pdfBlob.test(u) || linkedinPdf(u, '', '')));
}

const base64 = bytes => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

// The PDF's bytes (base64): fetched with the recruiter's LinkedIn sign-in, or,
// for a file the page made, read in its tab. Only a PDF, and not too large.
async function pdfBytes(url, tabId) {
  let bytes;
  if (pdfBlob.test(url)) {
    const [read] = await chrome.scripting.executeScript({target: {tabId}, func: async u => {
      try {
        const b = new Uint8Array(await (await fetch(u)).arrayBuffer());
        let s = '';
        for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
        return btoa(s);
      } catch { return ''; }
    }, args: [url]}).catch(() => [{}]);
    const text = typeof read?.result === 'string' ? read.result : '';
    bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  } else {
    const res = await fetch(url, {credentials: 'include'}).catch(() => null);
    if (!res?.ok) throw safeError('LinkedIn did not hand over the PDF. Try again.');
    if (Number(res.headers.get('content-length') || 0) > PDF_MAX_BYTES) throw safeError('LinkedIn\'s PDF is larger than HyPlug takes (10 MB).');
    bytes = new Uint8Array(await res.arrayBuffer());
  }
  if (bytes.length > PDF_MAX_BYTES) throw safeError('LinkedIn\'s PDF is larger than HyPlug takes (10 MB).');
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw safeError('LinkedIn did not hand over a PDF. Try again.');
  return base64(bytes);
}

// A tab LinkedIn opened with the PDF (or ours, moved to it): closed, unless looked at.
async function closePdfTab(tabId, url) {
  if (!Number.isInteger(tabId) || viewed.has(tabId)) return;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active && (tab.url === url || tab.pendingUrl === url)) await chrome.tabs.remove(tabId);
  } catch { /* closed already */ }
}

// A person's profile as LinkedIn's own PDF, for a new candidate: "Save to
// PDF" (the profile's More menu) in a background tab, as the recruiter would
// (pdf.js). The PDF goes back to HyPlug, which imports it like a LinkedIn PDF
// dropped there. name: as the profile shows it (for the file's name).
async function profilePdf(op, args) {
  if (!profileRe.test(args.url || '')) throw safeError('Paste their LinkedIn profile link (linkedin.com/in/…).');
  if (typeof chrome.downloads?.onCreated?.addListener !== 'function') {
    throw safeError('This companion cannot take a PDF from LinkedIn: download it again from Settings › LinkedIn companion and load it in place of this one.');
  }
  const watch = catchPdf(args.url);
  const triedNoted = new Map(); // a noted address: how often it was tried (a network error is tried again)
  let notedProblem = ''; // why the PDF noted could not be taken (too large), said if time runs out
  let name = '', clicked = false, pdf = '';
  try {
    await withTab(op, args.url + '/', async tabId => {
      if (!clicked) {
        await chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func: notePdfs}).catch(() => {});
        const step = await injectPdf(tabId, u => {
          try { return globalThis.HiringplugPdf.saveToPdf(u); } catch { return {failed: true}; }
        }, [args.url], 'The LinkedIn profile could not be read.');
        if (typeof step?.name === 'string' && step.name) name = step.name;
        if (!step?.clicked) return step;
        clicked = true;
        watch.arm();
      }
      if (!watch.caught.url) {
        // Made by the page, its download blocked or still to come: each address noted is tried once,
        // until one is a PDF (one may be a picture's).
        for (const noted of await notedPdfs(tabId)) {
          const tries = triedNoted.get(noted) || 0;
          if (tries >= 3) continue;
          triedNoted.set(noted, tries + 1);
          try { pdf = await pdfBytes(noted, tabId); } catch (e) {
            const why = String(e?.message || '');
            // Not a PDF (a picture's address) or too large: not tried again; too large is said.
            if (/did not hand over a PDF|larger than/.test(why)) triedNoted.set(noted, 3);
            if (/larger than/.test(why)) notedProblem = why;
            continue;
          }
          watch.caught.url = noted;
          watch.caught.tabId = tabId;
          await watch.keep();
          return {done: true};
        }
        return {loading: true};
      }
      try { pdf = await pdfBytes(watch.caught.url, tabId); } catch (e) {
        // Not a PDF from this profile's own page (or a tab our background tab opened): LinkedIn's answer
        // was not one, said at once.
        if (!/did not hand over a PDF/.test(String(e?.message || '')) || watch.caught.mine) throw e;
        // Not a PDF, so not LinkedIn's: the recruiter's file (from another LinkedIn tab) is given back to
        // Downloads, or the tab is closed, and LinkedIn's PDF is still waited for. Said by where it came from.
        const fromTab = Number.isInteger(watch.caught.tabId);
        const left = await watch.giveBack();
        const what = left ? 'a download that came was not one: it was left in Downloads'
          : fromTab ? 'a tab LinkedIn opened did not hold one' : 'a download that came was not one';
        notedProblem ||= `LinkedIn did not hand over a PDF (${what}). Try again, or save it yourself (More › Save to PDF) and drop it here.`;
        return {loading: true};
      }
      await watch.keep();
      return {done: true};
    }, undefined, () => (clicked
      ? notedProblem || `LinkedIn did not hand over the PDF (${watch.caught.seen.length ? `it started a download from ${watch.caught.seen.join(', ')}` : 'it started no download after Save to PDF'}). Try again, or save it yourself (More › Save to PDF) and drop it here.`
      : 'LinkedIn showed no Save to PDF on this profile. Save it yourself (More › Save to PDF) and drop it here.'),
    // LinkedIn may take a while to make a long profile's PDF, more so in a background tab: a minute
    // and more (1.13.0; 20 seconds before), well within the three minutes HyPlug waits.
    PDF_READS);
  } catch (e) {
    // LinkedIn may show the PDF in the profile's own tab: the tab "changed", to the PDF.
    if (op.cancelled || pdf || !watch.caught.url || pdfBlob.test(watch.caught.url)) throw e;
    pdf = await pdfBytes(watch.caught.url, watch.caught.tabId);
    await watch.keep();
  } finally {
    watch.stop();
    await closePdfTab(watch.caught.tabId, watch.caught.url);
    // Ended without a PDF (stopped, too large, not one): what was held is given back, not lost.
    if (!watch.caught.proven) await watch.giveBack(true);
  }
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const slug = decoded(args.url.slice(args.url.lastIndexOf('/') + 1)).replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 100);
  return {url: args.url, name: clean, file_name: `LinkedIn - ${clean || slug}.pdf`, pdf};
}

/*
 * Runs on WhatsApp Web (web.whatsapp.com), once the recruiter turned it on
 * in the companion's popup (1.11.0): under each file and picture in the open
 * chat, Import CV and Create job. One click hands that file to the open
 * HyPlug tab (worker.js, whatsappimport.js), which imports it as Outlook's
 * Import CV does (the CV reader finds the name, number and email, and joins
 * a candidate already in HyPlug) or opens Add job filled in from it. The
 * button shows how it goes (a spinner and each step, 1.13.0), and an alert
 * in the corner gives the link. When WhatsApp opens a PDF in its own viewer
 * instead of downloading it, the viewer's download is pressed and the viewer
 * closed: one click is enough. The buttons sit under the file's bubble, on
 * its side of the chat.
 * A CV sent as several photos is one CV (1.12.0): Import CV on an album (one
 * message of several photos) takes them all, and separate photos are picked
 * with "Add to one CV", then imported together from the bar that shows; the
 * photos become one PDF, a page each (photospdf.js). An album of more photos
 * than WhatsApp draws ("+N") is not imported with pages missing (1.13.3).
 *
 * - Nothing is read until a button is clicked, and then only that file and
 *   the chat's name (and number, when WhatsApp shows one). No message is
 *   sent, and nothing goes anywhere but the HyPlug the recruiter connected.
 * - WhatsApp changes its page often: where things are is in FIND alone, and
 *   the popup's WhatsApp page report shows the page's shape (no names or
 *   words) for fixing it.
 */
(() => {
  // One copy per page as this companion (1.21.0). An update or reload cuts the copy already here off from the
  // companion, and the worker puts this version's in (opentabs.js): the new copy takes the old one's place (its
  // buttons, bar and alerts are removed, and it is told to clear itself away), and a copy still connected stays alone.
  const started = typeof chrome === 'object' ? chrome?.runtime : undefined; // this copy's connection to the companion
  if (globalThis.hyplugWhatsApp?.alive?.()) return;
  const alive = () => { try { return Boolean(chrome.runtime?.id && started?.id); } catch { return false; } };
  const ID = String(started?.id || '').replace(/[^a-z0-9]/gi, '');
  const COPY = `${ID} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const PAGE = 'data-hyplug-whatsapp' + (ID ? '-' + ID : ''); // the page's newest copy of this companion
  const root = document.documentElement;
  const newest = () => root.getAttribute(PAGE) === COPY;
  /** Left by an older copy of this companion (or, unmarked, by one before 1.21.0): replaced; another companion's stays. */
  const stale = el => { const c = el.getAttribute('data-hyplug-copy'); return c === null || (c !== COPY && c.split(' ')[0] === ID); };
  const mark = el => { el.setAttribute('data-hyplug-copy', COPY); return el; };
  root.setAttribute(PAGE, COPY);
  for (const el of document.querySelectorAll('.hyplug-acts, .hyplug-toasts, .hyplug-bar')) if (stale(el)) el.remove();
  let retired = false, observer = null;

  // Where WhatsApp Web keeps things. Several guesses each: the first that matches is used.
  const FIND = {
    chat: ['#main'],
    title: ['header span[dir="auto"][title]', 'header span[dir="auto"]'],
    message: ['[data-id]'],
    picture: ['img[src^="blob:https://web.whatsapp.com"]'],
    // An album draws 4 photos at most, "+N" on the last (the others are not in the page): that text, alone in its box.
    albumMore: /^\+\s?(\d{1,3})$/,
    file: ['[data-icon^="document"]', '[data-icon*="pdf"]', '[data-icon*="doc-"]', '[data-icon="audio-download"]'],
    fileName: ['span[title]', '[title$=".pdf"]', '[title$=".docx"]', '[title$=".doc"]'],
    download: ['[data-icon="audio-download"]', '[data-icon="download"]', '[data-icon*="download"]'],
    // WhatsApp's file viewer (it opens PDFs there): its download and close buttons, outside the chat.
    viewerDownload: ['[data-icon="download"]', '[data-icon*="download"]', '[aria-label="Download"]', '[title="Download"]'],
    viewerClose: ['[data-icon="x-viewer"]', '[data-icon="x"]', '[data-icon="close"]', '[aria-label="Close"]', '[title="Close"]'],
  };
  // What each file became, by message: kept when WhatsApp draws the message again (it does as the chat scrolls).
  const outcomes = new Map();
  const first = (root, list) => { for (const s of list) { const el = root.querySelector(s); if (el) return el; } return null; };

  // ---- Looks: one style sheet, every class starting hyplug- so WhatsApp's own stay apart.
  const style = mark(document.createElement('style'));
  style.textContent = `
    .hyplug-acts{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 6px;box-sizing:border-box}
    .hyplug-acts[data-side=out]{justify-content:flex-end}
    @keyframes hyplug-spin{to{transform:rotate(360deg)}}
    .hyplug-btn[data-state=busy]::before{content:"";width:11px;height:11px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:hyplug-spin .8s linear infinite;flex:none}
    .hyplug-btn[hidden]{display:none}
    .hyplug-btn{display:inline-flex;align-items:center;gap:5px;font:600 12.5px system-ui,sans-serif;border-radius:8px;padding:5px 9px;cursor:pointer;border:1px solid #d6cdf7;background:#fff;color:#6d4fd6;text-decoration:none}
    .hyplug-btn[data-state=busy]{border-color:#f59e0b;background:#fff7ed;color:#b45309;cursor:default}
    .hyplug-btn[data-state=done]{border-color:#22c55e;background:#f0fdf4;color:#15803d}
    .hyplug-btn[data-state=failed]{border-color:#ef4444;background:#fef2f2;color:#b91c1c}
    .hyplug-btn[data-short]:not([data-state]){border-color:#f59e0b;border-style:dashed;color:#b45309}
    .hyplug-btn[data-what=pick]{border-style:dashed}
    .hyplug-btn[data-what=pick][aria-pressed=true]{border-style:solid;background:#f3f0fd}
    .hyplug-bar{position:fixed;left:50%;transform:translateX(-50%);bottom:84px;display:flex;align-items:center;gap:10px;background:#1d1b2c;color:#fff;border-radius:12px;padding:8px 10px 8px 14px;font:14px system-ui,sans-serif;box-shadow:0 6px 20px #1d1b2c40;z-index:2147483645}
    .hyplug-bar[hidden]{display:none}
    .hyplug-bar button{font:600 13px system-ui,sans-serif;border:0;border-radius:8px;padding:6px 10px;cursor:pointer}
    .hyplug-bar .go{background:#6d4fd6;color:#fff}.hyplug-bar .clear{background:transparent;color:#d6d3e6}
    .hyplug-toasts{position:fixed;right:20px;top:76px;display:grid;gap:8px;width:min(330px,calc(100vw - 40px));z-index:2147483646}
    .hyplug-toast{display:flex;gap:10px;background:#fff;color:#1d1b2c;border:1px solid #e4e2ec;border-left:4px solid #22c55e;border-radius:12px;padding:10px 12px;box-shadow:0 6px 20px #1d1b2c26;font:14px/1.4 system-ui,sans-serif}
    .hyplug-toast.bad{border-left-color:#ef4444}
    .hyplug-toast span{flex:1}.hyplug-toast small{display:block;color:#6f6c80;font-size:12px}
    .hyplug-toast a{color:#6d4fd6;font-weight:600;text-decoration:none}
    .hyplug-toast button{border:0;background:none;font-size:18px;color:#6f6c80;cursor:pointer}`;
  document.head.append(style);
  const toasts = mark(document.createElement('div'));
  toasts.className = 'hyplug-toasts';
  toasts.setAttribute('aria-live', 'polite');
  document.body.append(toasts);

  function toast(title, sub, url, bad = false) {
    const t = document.createElement('div');
    t.className = 'hyplug-toast' + (bad ? ' bad' : '');
    const text = document.createElement('span');
    const b = document.createElement('b'); b.textContent = title;
    const s = document.createElement('small'); s.textContent = sub;
    text.append(b, s);
    if (url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Open in HyPlug ↗'; text.append(a); }
    const x = document.createElement('button'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Dismiss');
    x.addEventListener('click', () => { t.remove(); });
    t.append(text, x);
    toasts.prepend(t);
    while (toasts.children.length > 3) toasts.lastChild.remove();
    setTimeout(() => { t.remove(); }, 30000);
  }

  // ---- The chat: its name, and the number when it is a person's chat (WhatsApp's id ends @c.us).
  function chatOf(row) {
    const title = first(document.querySelector(FIND.chat[0]) || document, FIND.title);
    const name = (title?.getAttribute('title') || title?.textContent || '').trim().slice(0, 120);
    const jid = (row.getAttribute('data-id') || '').split('_')[1] || '';
    const number = /^\d{6,15}@c\.us$/.test(jid) ? '+' + jid.split('@')[0] : '';
    return {name, number};
  }

  // ---- The file: a picture is read from the page; a document through WhatsApp's own download, caught by the companion.
  const day = () => new Date().toISOString().slice(0, 10);
  // A file's name ends in a CV's type ("Siti_CV.pdf"): never the "5 pages" or "PDF • 120 kB" under it,
  // which named candidates "5 pages" (1.148.1), nor a sender "Ahmad.Ali" or a caption's "jobstreet.com".
  // Its title, else its text; with none, the chat's.
  const FILE_NAME = /\.(pdf|docx?|odt|rtf|txt|jpe?g|png|webp|heic|heif|tiff?|bmp)$/i;
  const named = n => { const t = String(n || '').trim(); return t.length <= 200 && FILE_NAME.test(t) ? t : ''; };
  function fileNameIn(row) {
    for (const el of row.querySelectorAll('[title], span[dir="auto"], span')) {
      const t = named(el.getAttribute('title')) || (el.children.length ? '' : named(el.textContent));
      if (t) return t;
    }
    return '';
  }
  const KINDS = {'application/pdf': 'pdf', 'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.oasis.opendocument.text': 'odt', 'application/rtf': 'rtf', 'text/plain': 'txt',
    'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/tiff': 'tiff', 'image/bmp': 'bmp'};
  const fromChat = (row, blob) => `CV from ${chatOf(row).name || 'a WhatsApp chat'} on WhatsApp.${KINDS[blob.type] || 'pdf'}`;
  const pictures = row => FIND.picture.flatMap(s => [...row.querySelectorAll(s)]);
  /** An album's photos WhatsApp does not draw (its last tile's "+N"), 0 for none (1.13.3). */
  function notDrawn(row) {
    if (pictures(row).length < 2) return 0;
    for (const el of row.querySelectorAll('div,span')) {
      if (el.children.length || el.closest('.hyplug-acts')) continue;
      const more = FIND.albumMore.exec(el.textContent.trim());
      if (more) return Number(more[1]);
    }
    return 0;
  }
  /** Pictures as one PDF, a page each, in the order given. */
  async function asOnePdf(blobs) {
    const pages = [];
    for (const b of blobs) pages.push(await globalThis.hyplugPhotosPdf.asJpeg(b));
    return new Blob([globalThis.hyplugPhotosPdf.photosPdf(pages)], {type: 'application/pdf'});
  }

  // While a document is taken, WhatsApp's page keeps the addresses it lets go a minute (whatsappkeep.js): marked
  // on the page until when, at most the companion's wait and its viewer's, and unmarked once the file is read.
  let taking = 0;
  function keepBlobs(on) {
    taking = Math.max(0, taking + (on ? 1 : -1));
    if (taking) document.documentElement.setAttribute('data-hyplug-keep-until', String(Date.now() + 30000));
    else document.documentElement.removeAttribute('data-hyplug-keep-until');
  }

  // When the companion is updated or reloaded, Chrome cuts off the pages it was already in:
  // their chrome.runtime is gone, and asking it failed with "Cannot read properties of
  // undefined (reading 'sendMessage')". The worker puts a new copy in (1.21.0); only where
  // none came (it could not) does a click say to reload WhatsApp (1.17.2), the last resort.
  const RELOAD = 'The HyPlug companion was updated. Reload WhatsApp (press F5), then try again.';
  const cutOff = e => (/context invalidated/i.test(e?.message || '') ? new Error(RELOAD) : e);
  function companion() {
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.sendMessage) throw new Error(RELOAD);
    return runtime;
  }
  function ask(message) {
    try { return Promise.resolve(companion().sendMessage(message)).catch(e => { throw cutOff(e); }); } catch (e) { return Promise.reject(cutOff(e)); }
  }

  async function fileOf(row, what = 'cv') {
    const imgs = pictures(row);
    if (imgs.length > 1) { // an album: its photos, one CV (or job description)
      const more = notDrawn(row);
      const it = what === 'job' ? 'job description' : 'CV';
      if (more) throw new Error(`WhatsApp shows only ${imgs.length} of this album's ${imgs.length + more} photos here, so a ${it} made from them would miss pages. Ask for the ${it} as a document, or save the album's photos and ${what === 'job' ? 'drop them on Add job' : 'import them'} in HyPlug.`);
      const blobs = await Promise.all(imgs.map(async img => (await fetch(img.src)).blob()));
      return {blob: await asOnePdf(blobs), name: `WhatsApp pictures ${day()} (${imgs.length} pages).pdf`};
    }
    const img = imgs[0];
    if (img) {
      const blob = await (await fetch(img.src)).blob();
      return {blob, name: `WhatsApp picture ${day()}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`};
    }
    const titled = first(row, FIND.fileName);
    // Its download arrow; once WhatsApp has the file (no arrow), the file itself, which downloads it again.
    const download = first(row, FIND.download) || (titled || first(row, FIND.file))?.closest('[role="button"]') || titled;
    if (!download) throw new Error('WhatsApp shows no way to take this file. Send the page report from the companion\'s popup.');
    keepBlobs(true);
    try {
      // The companion is told to catch the download first (not awaited: it answers once caught), then WhatsApp's own arrow is clicked.
      const caught = ask({action: 'whatsappCatchDownload'});
      await new Promise(resolve => { setTimeout(resolve, 200); });
      const before = new Set(outsideChat(FIND.viewerDownload));
      (download.closest('[role="button"]') || download).click();
      const viewer = throughViewer(before);
      const got = await caught.finally(viewer.stop);
      if (!got?.url) throw new Error(got?.error || 'WhatsApp did not hand over the file. Try again.');
      const blob = await (await fetch(got.url)).blob();
      return {blob, name: named(got.name) || fileNameIn(row) || fromChat(row, blob)};
    } finally { keepBlobs(false); }
  }

  /** Buttons matching any of these that are not in the chat (nor ours): WhatsApp's viewer and the like. */
  function outsideChat(list) {
    const chat = document.querySelector(FIND.chat[0]);
    const found = new Set();
    for (const s of list) for (const el of document.querySelectorAll(s)) {
      if (chat?.contains(el) || el.closest('[class^="hyplug-"]')) continue;
      found.add(el.closest('button,[role="button"]') || el);
    }
    return [...found];
  }

  /**
   * WhatsApp may open the file in its viewer instead of downloading it (PDFs, from 2026): the viewer's own
   * download is pressed once it shows, then the viewer is closed, so the recruiter clicks only Import CV.
   */
  function throughViewer(before) {
    let pressed = null, ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      if (!pressed) {
        pressed = outsideChat(FIND.viewerDownload).find(el => !before.has(el)) || null;
        pressed?.click();
      }
      if (ticks > 40) clearInterval(timer); // 10 seconds: the companion's own wait ends by then
    }, 250);
    return {
      stop: () => {
        clearInterval(timer);
        if (!pressed) return;
        const close = outsideChat(FIND.viewerClose)[0];
        if (close) close.click();
        else document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true}));
        // WhatsApp may not take a key press made up by a page: if its viewer is still open, it is said.
        const shown = pressed;
        setTimeout(() => { if (shown.isConnected && shown.getClientRects().length > 0) toast('WhatsApp\'s file viewer is still open', 'Close it with Esc or its ×.', ''); }, 600);
      },
    };
  }

  const toBase64 = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { resolve(String(r.result).split(',')[1] || ''); };
    r.onerror = () => { reject(r.error); };
    r.readAsDataURL(blob);
  });

  function state(btn, s, text, href) {
    btn.dataset.state = s;
    btn.textContent = text;
    if (href) { btn.setAttribute('href', href); btn.target = '_blank'; btn.rel = 'noopener'; }
    const key = btn.closest('[data-id]')?.getAttribute('data-id');
    if (key && s === 'done') outcomes.set(key, {what: btn.dataset.what, text, href});
  }

  async function run(row, what, btn) {
    if (btn.dataset.state === 'busy') return;
    const other = btn.parentElement.querySelector(`[data-what="${what === 'cv' ? 'job' : 'cv'}"]`);
    if (other) other.hidden = true;
    state(btn, 'busy', pictures(row).length ? 'Reading the picture…' : 'Getting the file from WhatsApp…');
    try {
      companion(); // before WhatsApp is asked for the file
      const {blob, name} = await fileOf(row, what);
      if (blob.size > 20 * 1024 * 1024) throw new Error('The file is over 20 MB.');
      state(btn, 'busy', what === 'cv' ? 'Uploading to HyPlug…' : 'Opening Add job…');
      const answer = await ask({
        action: 'whatsappImport', what, key: row.getAttribute('data-id') || name,
        file: {name, type: blob.type, data: await toBase64(blob)}, chat: chatOf(row),
      });
      if (!answer || answer.error) throw new Error(answer?.error || 'HyPlug did not answer. Open HyPlug in a tab, then try again.');
      if (what === 'job') {
        state(btn, 'done', '✓ Add job opened in HyPlug ↗', answer.url);
        toast('Add job is ready in HyPlug', `Filled in from ${name}`, answer.url);
      } else {
        const who = answer.candidateName || 'the candidate';
        const text = answer.status === 'duplicate' || answer.status === 'added' ? `Already in HyPlug · ${who}` : answer.status === 'reading' ? `Uploaded · still being read` : `Uploaded · ${who}`;
        state(btn, 'done', `✓ ${text} ↗`, answer.url);
        toast(answer.status === 'added' || answer.status === 'duplicate' ? `CV added to ${who}` : `${who === 'the candidate' ? 'New candidate' : who} in HyPlug`, `From ${name}`, answer.url);
      }
    } catch (e) {
      state(btn, 'failed', `Failed: ${e?.message || 'try again'} · Try again`);
      btn.dataset.state = 'failed';
      toast(what === 'cv' ? 'Import failed' : 'Create job failed', e?.message || '', '', true);
      setTimeout(() => { if (btn.dataset.state === 'failed') { delete btn.dataset.state; btn.textContent = btn.dataset.label || (what === 'cv' ? 'Import CV' : 'Create job'); if (other) other.hidden = false; } }, 8000);
    }
  }

  // ---- Separate photos picked for one CV, in the chat's order, and the bar that imports them. Picked by
  // message (data-id), not by element: WhatsApp draws a message again as the chat scrolls (1.13.3).
  const picked = new Set();
  const pickedRows = () => [...(document.querySelector(FIND.chat[0]) || document).querySelectorAll(FIND.message[0])]
    .filter(row => picked.has(row.getAttribute('data-id')));
  const pickLabel = on => (on ? '✓ Picked' : '＋ Add to one CV');
  const bar = mark(document.createElement('div'));
  bar.className = 'hyplug-bar';
  bar.hidden = true;
  const count = document.createElement('span');
  const go = document.createElement('button');
  go.type = 'button'; go.className = 'go';
  const clear = document.createElement('button');
  clear.type = 'button'; clear.className = 'clear'; clear.textContent = 'Clear';
  bar.append(count, go, clear);
  document.body.append(bar);
  function showBar() {
    bar.hidden = picked.size < 1;
    count.textContent = `${picked.size} picture${picked.size === 1 ? '' : 's'} picked`;
    go.textContent = picked.size > 1 ? `Import ${picked.size} pictures as one CV` : 'Pick another, or import this one';
    go.disabled = false;
  }
  function unpick() {
    for (const row of pickedRows()) {
      const btn = row.querySelector('[data-what="pick"]');
      if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.textContent = pickLabel(false); }
    }
    picked.clear();
    showBar();
  }
  clear.addEventListener('click', unpick);
  go.addEventListener('click', async () => {
    if (orphaned() && retired) return;
    const rows = pickedRows(); // in the chat's order
    const gone = picked.size - rows.length;
    if (gone > 0) { // drawn out of the page (scrolled far away, another chat): not a CV with a page missing
      toast(`${gone} picked picture${gone === 1 ? ' is' : 's are'} not in the open chat`, 'Scroll back to every picked picture (in its chat), then import again, or Clear.', '', true);
      return;
    }
    if (!rows.length) return;
    go.disabled = true;
    go.textContent = 'Importing…';
    try {
      companion();
      const blobs = await Promise.all(rows.map(async r => (await fetch(pictures(r)[0].src)).blob()));
      const blob = rows.length > 1 ? await asOnePdf(blobs) : blobs[0];
      const name = rows.length > 1 ? `WhatsApp pictures ${day()} (${rows.length} pages).pdf`
        : `WhatsApp picture ${day()}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`;
      const answer = await ask({
        action: 'whatsappImport', what: 'cv', key: 'picked:' + rows.map(r => r.getAttribute('data-id')).join(','),
        file: {name, type: blob.type, data: await toBase64(blob)}, chat: chatOf(rows[0]),
      });
      if (!answer || answer.error) throw new Error(answer?.error || 'HyPlug did not answer. Open HyPlug in a tab, then try again.');
      const who = answer.candidateName || 'the candidate';
      const joined = answer.status === 'duplicate' || answer.status === 'added';
      toast(joined ? `CV added to ${who}` : `${who === 'the candidate' ? 'New candidate' : who} in HyPlug`, `From ${rows.length} picture${rows.length === 1 ? '' : 's'}`, answer.url);
      for (const r of rows) {
        const btn = r.querySelector('[data-what="cv"]');
        if (btn) { for (const b of btn.parentElement.children) if (b !== btn) b.hidden = true; state(btn, 'done', `✓ ${joined ? 'Already in HyPlug' : 'Uploaded'} · ${who} ↗`, answer.url); }
      }
      unpick();
    } catch (e) {
      toast('Import failed', e?.message || '', '', true);
      showBar();
    }
  });

  function addButtons(row) {
    const had = row.querySelector('.hyplug-acts'); // this copy's, another companion's, or an older copy's (replaced)
    if ((had && !(newest() && stale(had))) || !(first(row, FIND.picture) || first(row, FIND.file))) return;
    had?.remove();
    const acts = mark(document.createElement('div'));
    acts.className = 'hyplug-acts';
    const shown = pictures(row).length, more = notDrawn(row), all = shown + more;
    const single = shown === 1; // a single photo may be one page of a CV sent as several
    // An album WhatsApp does not draw whole cannot be imported: said on the button before any click (1.13.3).
    const cv = more ? `Can't import: only ${shown} of ${all} pictures shown` : all > 1 ? `Import CV (${all} pictures)` : 'Import CV';
    for (const [what, label] of [['cv', cv], ['job', 'Create job'], ...(single ? [['pick', '＋ Add to one CV']] : [])]) {
      const btn = document.createElement('a');
      btn.className = 'hyplug-btn'; btn.dataset.what = what; btn.textContent = label; btn.setAttribute('role', 'button'); btn.tabIndex = 0;
      btn.dataset.label = label;
      if (what === 'cv' && more) {
        btn.dataset.short = 'true';
        btn.title = `WhatsApp shows only ${shown} of this album's ${all} photos, so a CV made from them would miss pages. Ask for the CV as a document.`;
      }
      btn.addEventListener('click', event => {
        if (btn.dataset.state === 'done') return; // the link opens the candidate or the job
        event.preventDefault(); event.stopPropagation();
        if (orphaned() && retired) return;
        if (what === 'pick') {
          const on = btn.getAttribute('aria-pressed') !== 'true';
          btn.setAttribute('aria-pressed', String(on));
          btn.textContent = pickLabel(on);
          if (on) picked.add(row.getAttribute('data-id')); else picked.delete(row.getAttribute('data-id'));
          showBar();
          return;
        }
        void run(row, what, btn);
      });
      if (what === 'pick' && picked.has(row.getAttribute('data-id'))) { btn.setAttribute('aria-pressed', 'true'); btn.textContent = pickLabel(true); }
      acts.append(btn);
    }
    // Drawn again after an import: shown as it ended, its link kept.
    const was = outcomes.get(row.getAttribute('data-id'));
    if (was) {
      for (const b of acts.children) if (b.dataset.what !== was.what) b.hidden = true;
      state(acts.querySelector(`[data-what="${was.what}"]`), 'done', was.text, was.href);
    }
    row.append(acts); // under the message, lined up with its bubble (alignAll)
  }

  /** Where the buttons go under the file's bubble (the widest box around it still narrower than the row): null when not laid out. */
  function measure(row) {
    const file = first(row, FIND.picture) || first(row, FIND.file);
    const rowBox = row.getBoundingClientRect();
    if (!file || !rowBox.width) return null;
    let bubble = file.getBoundingClientRect();
    for (let el = file.parentElement; el && el !== row; el = el.parentElement) {
      const box = el.getBoundingClientRect();
      if (box.width > 0 && box.width < rowBox.width - 24) bubble = box;
    }
    const out = bubble.left + bubble.width / 2 > rowBox.left + rowBox.width / 2;
    return {out, left: `${Math.max(0, Math.round(bubble.left - rowBox.left))}px`, right: `${Math.max(0, Math.round(rowBox.right - bubble.right))}px`};
  }

  /**
   * Lines the buttons up under each file's bubble, on its side (the right for messages you sent), for
   * the rows not lined up yet at the chat's width: every size read first, then every margin written,
   * so the page is laid out once, not once a row (1.13.0: WhatsApp stays smooth while you type).
   */
  function alignAll(chat) {
    const width = String(chat.clientWidth);
    const todo = [...chat.querySelectorAll(`${FIND.message[0]} > .hyplug-acts`)].filter(acts => acts.dataset.alignedAt !== width);
    const plans = todo.map(acts => [acts, measure(acts.parentElement)]);
    for (const [acts, m] of plans) {
      if (!m) continue;
      acts.dataset.alignedAt = width;
      acts.dataset.side = m.out ? 'out' : 'in';
      acts.style.marginLeft = m.out ? '0' : m.left;
      acts.style.marginRight = m.out ? m.right : '0';
    }
  }

  const scan = () => {
    orphaned();
    if (retired) return;
    const chat = document.querySelector(FIND.chat[0]);
    if (!chat) return;
    for (const row of chat.querySelectorAll(FIND.message[0])) addButtons(row);
    alignAll(chat);
  };
  let resized = 0;
  const onResize = () => { cancelAnimationFrame(resized); resized = requestAnimationFrame(scan); };
  addEventListener('resize', onResize);
  // WhatsApp's page changes all the time: looked at again at most every 400 ms.
  let queued = false;
  observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; scan(); }, 400);
  });
  observer.observe(document.body, {childList: true, subtree: true});

  /** Clears this copy away: its buttons, bar, alerts and style, its watching of the page and its listeners. */
  function retire() {
    retired = true;
    observer.disconnect();
    removeEventListener('resize', onResize);
    document.removeEventListener('hyplug-companion-copy', orphaned);
    for (const el of document.querySelectorAll('[data-hyplug-copy]')) if (el.getAttribute('data-hyplug-copy') === COPY) el.remove();
    if (globalThis.hyplugWhatsApp?.copy === COPY) delete globalThis.hyplugWhatsApp;
  }
  /** Whether the companion is gone from this copy; once a newer copy has taken its place, this one is cleared away. */
  function orphaned() {
    if (alive()) return false;
    if (!retired && !newest() && root.hasAttribute(PAGE)) retire();
    return true;
  }
  // A newer copy says it is here (the page's events reach every copy, each in its own world).
  document.addEventListener('hyplug-companion-copy', orphaned);
  globalThis.hyplugWhatsApp = {copy: COPY, alive};
  document.dispatchEvent(new Event('hyplug-companion-copy'));
  scan();
})();

/*
 * Runs on LinkedIn (1.19.0), as whatsapp.js does on WhatsApp Web: under each
 * file sent in a conversation (on the messaging page, and in the chat boxes
 * at the foot of any LinkedIn page), Import CV and Create job. One click hands
 * that file to the open HyPlug tab (linkedinmessagesimport.js), which imports
 * it as a CV (the CV reader finds the name, number and email, and joins a
 * candidate already in HyPlug; Source LinkedIn) or opens Add job filled in
 * from it. The button shows how it goes, and then links to HyPlug.
 *
 * - Nothing is read until a button is clicked, and then only that file, its
 *   name and the conversation's name. No message is sent, and nothing goes
 *   anywhere but the HyPlug the recruiter connected.
 * - Only a file whose name is a CV's or a job description's (PDF, Word, ODT,
 *   RTF, text, a picture), on LinkedIn's own sites.
 * - Since December 2026 LinkedIn shows a file sent as a Download button with
 *   no link (companion 1.22.1): the click asks the worker to get ready to
 *   catch the download, then presses LinkedIn's own button, and the worker stops the
 *   download (nothing is saved) and hands back its address: a file on
 *   LinkedIn, which the worker fetches, or the page's own copy (blob:), read
 *   here and sent as it is (whatsappkeep.js keeps it readable meanwhile).
 * - LinkedIn changes its page often: where things are is in FIND alone (linkedinfind.js).
 * - One copy per page as this companion (1.21.0): after an update or reload
 *   the worker puts this version's into LinkedIn tabs already open
 *   (opentabs.js); it takes the older copy's place (that copy's buttons are
 *   replaced and it clears itself away), and a copy still connected is never
 *   doubled. Only where no new copy came does a click say to reload.
 */
(() => {
  const started = typeof chrome === 'object' ? chrome?.runtime : undefined; // this copy's connection to the companion
  if (globalThis.hyplugLinkedInMessagesPage?.alive?.()) return;
  const alive = () => { try { return Boolean(chrome.runtime?.id && started?.id); } catch { return false; } };
  const ID = String(started?.id || '').replace(/[^a-z0-9]/gi, '');
  const COPY = `${ID} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const PAGE = 'data-hyplug-linkedin' + (ID ? '-' + ID : ''); // the page's newest copy of this companion
  const root = document.documentElement;
  const newest = () => root.getAttribute(PAGE) === COPY;
  /** Left by an older copy of this companion (or, unmarked, by one before 1.21.0): replaced; another companion's stays. */
  const stale = el => { const c = el.getAttribute('data-hyplug-copy'); return c === null || (c !== COPY && c.split(' ')[0] === ID); };
  const mark = el => { el.setAttribute('data-hyplug-copy', COPY); return el; };
  root.setAttribute(PAGE, COPY);
  for (const el of document.querySelectorAll('.hyplug-li-acts')) if (stale(el)) el.remove();
  let retired = false;

  // Where LinkedIn keeps things: FIND's messages places (linkedinfind.js, put in before this; 1.187.0), several guesses
  // each, the first that matches used; HyPlug's newer page locations, when its server has them, are used here too
  // (linkedinfind.js reads them itself, each time it is put in).
  // On every LinkedIn page: peek, not counted as a place this page's read looked for (1.26.0: a failed read's sample on
  // another page would name LinkedIn's messages); pinned, so always the companion's own or a developer's file.
  const FIND = key => (globalThis.HyplugFind.peek || globalThis.HyplugFind.list)('messages.' + key);
  const FILE_NAME = /\.(pdf|docx?|odt|rtf|txt|jpe?g|png|webp|heic|heif|tiff?|bmp)$/i;
  const first = (root, list) => { for (const s of list) { const el = root.querySelector(s); if (el) return el; } return null; };
  const closest = (el, list) => { for (const s of list) { const c = el.closest(s); if (c) return c; } return null; };
  const words = v => String(v || '').replace(/\s+/g, ' ').trim();

  /** A file on LinkedIn's own sites (never a profile, a post or another site). */
  function fileAddress(href) {
    try {
      const u = new URL(href, location.href);
      const ours = u.hostname === 'www.linkedin.com' || u.hostname.endsWith('.licdn.com');
      return u.protocol === 'https:' && ours && !/^\/(in|company|feed|posts|jobs)\//.test(u.pathname) ? u.href : '';
    } catch { return ''; }
  }

  /** The file's name: its card's name, else the link's download name, label or title ("Download Siti_CV.pdf"). */
  function nameOf(card, link) {
    const tries = [first(card, FIND('fileName'))?.textContent, first(card, FIND('fileName'))?.getAttribute?.('title'),
      link.getAttribute('download'), link.getAttribute('aria-label'), link.getAttribute('title'), link.textContent];
    for (const t of tries) {
      const n = words(t).replace(/^download\s+/i, '');
      if (n.length <= 200 && FILE_NAME.test(n)) return n;
    }
    return '';
  }

  /** The conversation's name: its chat box's, else the messaging page's thread (never another chat box's). */
  function chatName(card) {
    const bubble = closest(card, FIND('bubble'));
    if (bubble) return words(first(bubble, FIND('bubbleTitle'))?.textContent).slice(0, 120);
    const thread = closest(card, FIND('thread'));
    const main = document.querySelector('main') || document;
    return words(first(thread || main, FIND('title'))?.textContent || first(main, FIND('title'))?.textContent).slice(0, 120);
  }

  // ---- Looks: one style sheet, every class starting hyplug- so LinkedIn's own stay apart.
  const style = mark(document.createElement('style'));
  style.textContent = `
    .hyplug-li-acts{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0;box-sizing:border-box}
    @keyframes hyplug-li-spin{to{transform:rotate(360deg)}}
    .hyplug-li-btn{display:inline-flex;align-items:center;gap:5px;font:600 12.5px system-ui,sans-serif;border-radius:8px;padding:5px 9px;cursor:pointer;border:1px solid #d6cdf7;background:#fff;color:#6d4fd6;text-decoration:none}
    .hyplug-li-btn[hidden]{display:none}
    .hyplug-li-btn[data-state=busy]{border-color:#f59e0b;background:#fff7ed;color:#b45309;cursor:default}
    .hyplug-li-btn[data-state=busy]::before{content:"";width:11px;height:11px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:hyplug-li-spin .8s linear infinite;flex:none}
    .hyplug-li-btn[data-state=done]{border-color:#22c55e;background:#f0fdf4;color:#15803d}
    .hyplug-li-btn[data-state=failed]{border-color:#ef4444;background:#fef2f2;color:#b91c1c}`;
  document.head.append(style);

  const LABEL = {cv: 'Import CV', job: 'Create job'};
  // What each file became, by its address: kept when LinkedIn draws the message again (it does as the chat scrolls).
  const outcomes = new Map();

  /** A button shows a file's outcome: done with its link to HyPlug, the other one hidden. */
  function shown(btn, other, what, r, name) {
    btn.dataset.state = 'done';
    btn.textContent = what === 'job' ? '✓ Add job opened in HyPlug ↗'
      : r.status === 'duplicate' ? `✓ Already in HyPlug · ${r.candidateName || name} ↗`
        : r.status === 'reading' ? '✓ Uploaded · HyPlug is reading it ↗' : `✓ Uploaded · ${r.candidateName || name} ↗`;
    other.hidden = true;
    if (r.url) { btn.setAttribute('href', r.url); btn.setAttribute('target', '_blank'); btn.setAttribute('rel', 'noopener'); }
  }

  const toBase64 = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { resolve(String(r.result).split(',')[1] || ''); };
    r.onerror = () => { reject(r.error); };
    r.readAsDataURL(blob);
  });
  let keeping = 0;
  /** While a file is taken, LinkedIn's copy of it (blob:) is let go a minute later, not at once (whatsappkeep.js). */
  function keep(on) {
    keeping = Math.max(0, keeping + (on ? 1 : -1));
    if (keeping) root.setAttribute('data-hyplug-keep-until', String(Date.now() + 30000));
    else root.removeAttribute('data-hyplug-keep-until');
  }

  /** A file with no link: LinkedIn's own Download is pressed and the worker catches it ({url} or {data, type}; {error}). */
  async function take(btn, file) {
    const card = btn.closest('.hyplug-li-acts')?.previousElementSibling;
    const own = card && (FIND('fileButton').some(s => card.matches(s)) ? card : first(card, FIND('fileButton')));
    if (!own) return {error: 'LinkedIn redrew the message. Try again.'};
    keep(true);
    try {
      // The worker gets ready to catch the download first, then LinkedIn's button is pressed, then what it caught is asked for.
      const ready = await chrome.runtime.sendMessage({action: 'linkedinMessageCatch'});
      if (!ready?.armed) return {error: ready?.error || 'LinkedIn did not hand over the file. Try again.'};
      own.click();
      const got = await chrome.runtime.sendMessage({action: 'linkedinMessageCaught'});
      if (!got?.url) return {error: got?.error || 'LinkedIn did not hand over the file. Try again.'};
      if (!got.url.startsWith('blob:')) return {url: got.url};
      const blob = await (await fetch(got.url)).blob();
      return {data: await toBase64(blob), type: blob.type || ''};
    } catch {
      return {error: 'LinkedIn did not hand over the file. Try again.'};
    } finally { keep(false); }
  }

  async function go(btn, other, what, file) {
    if (btn.dataset.state === 'busy' || btn.dataset.state === 'done' || (orphaned() && retired)) return;
    btn.dataset.state = 'busy';
    btn.textContent = what === 'cv' ? 'Importing…' : 'Opening…';
    other.hidden = true;
    let r;
    try {
      const got = file.url ? {url: file.url} : await take(btn, file);
      r = got.error ? got : await chrome.runtime.sendMessage({action: 'linkedinMessageImport', what, name: file.name, key: file.key.slice(0, 200), chat: {name: chatName(btn)},
        ...(got.url ? {url: got.url} : {data: got.data, type: got.type})});
    } catch { r = {error: 'Reload this LinkedIn page (the companion was updated), then try again.'}; }
    if (!r || r.error) {
      btn.dataset.state = 'failed';
      btn.textContent = `✗ ${LABEL[what]}: ${r?.error || 'the companion did not answer.'}`;
      btn.title = 'Click to try again';
      other.hidden = false;
      setTimeout(() => { if (btn.dataset.state === 'failed') { delete btn.dataset.state; btn.textContent = LABEL[what]; btn.title = ''; } }, 8000);
      return;
    }
    outcomes.set(file.key, {what, r});
    shown(btn, other, what, r, file.name);
  }

  function actions(file) {
    const box = mark(document.createElement('div'));
    box.className = 'hyplug-li-acts';
    const make = what => {
      const b = document.createElement('a');
      b.className = 'hyplug-li-btn';
      b.dataset.what = what;
      b.setAttribute('role', 'button');
      b.tabIndex = 0;
      b.textContent = LABEL[what];
      return b;
    };
    const cv = make('cv');
    const job = make('job');
    for (const [btn, other, what] of [[cv, job, 'cv'], [job, cv, 'job']]) {
      const click = e => {
        if (btn.dataset.state === 'done' && btn.getAttribute('href')) return; // the link to HyPlug opens
        e.preventDefault();
        e.stopPropagation();
        void go(btn, other, what, file);
      };
      btn.addEventListener('click', click);
      btn.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') click(e); });
    }
    box.append(cv, job);
    const done = outcomes.get(file.key);
    if (done) shown(done.what === 'cv' ? cv : job, done.what === 'cv' ? job : cv, done.what, done.r, file.name);
    return box;
  }

  /** Buttons under each file without them: a new one, or one LinkedIn drew again without ours. */
  function scan() {
    orphaned();
    if (retired) return;
    const buttons = FIND('fileButton');
    for (const link of document.querySelectorAll([...FIND('link'), ...buttons].join(','))) {
      if (link.closest('.hyplug-li-acts')) continue;
      const card = closest(link, FIND('card')) || link;
      const had = card.nextElementSibling?.classList.contains('hyplug-li-acts') ? card.nextElementSibling : null;
      if (had && !(newest() && stale(had))) continue; // this copy's, or another companion's
      // A link is the file's address; LinkedIn's Download button (no link) is pressed when Import is clicked.
      const pressed = link.tagName === 'BUTTON' && buttons.some(s => link.matches(s));
      const url = pressed ? '' : fileAddress(link.getAttribute('href') || '');
      const name = url || pressed ? nameOf(card, link) : '';
      if (!name) continue;
      had?.remove();
      card.after(actions({url, name, key: url || `${chatName(card)}|${name}`}));
    }
  }

  let queued = 0;
  const later = () => { if (!queued) queued = setTimeout(() => { queued = 0; scan(); }, 250); };
  const observer = new MutationObserver(later);
  observer.observe(document.body, {childList: true, subtree: true});

  /** Clears this copy away: its buttons and style, its watching of the page and its listener. */
  function retire() {
    retired = true;
    observer.disconnect();
    clearTimeout(queued);
    document.removeEventListener('hyplug-companion-copy', orphaned);
    for (const el of document.querySelectorAll('[data-hyplug-copy]')) if (el.getAttribute('data-hyplug-copy') === COPY) el.remove();
    if (globalThis.hyplugLinkedInMessagesPage?.copy === COPY) delete globalThis.hyplugLinkedInMessagesPage;
  }
  /** Whether the companion is gone from this copy; once a newer copy has taken its place, this one is cleared away. */
  function orphaned() {
    if (alive()) return false;
    if (!retired && !newest() && root.hasAttribute(PAGE)) retire();
    return true;
  }
  // A newer copy says it is here (the page's events reach every copy, each in its own world).
  document.addEventListener('hyplug-companion-copy', orphaned);
  globalThis.hyplugLinkedInMessagesPage = {copy: COPY, alive};
  document.dispatchEvent(new Event('hyplug-companion-copy'));
  scan();
})();

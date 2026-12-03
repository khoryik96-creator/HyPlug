/*
 * Runs on WhatsApp Web (web.whatsapp.com), once the recruiter turned it on
 * in the companion's popup (1.11.0): under each file and picture in the open
 * chat, Import CV and Create job. One click hands that file to the open
 * HyPlug tab (worker.js, whatsappimport.js), which imports it as Outlook's
 * Import CV does (the CV reader finds the name, number and email, and joins
 * a candidate already in HyPlug) or opens Add job filled in from it. The
 * button shows how it goes, and an alert in the corner gives the link.
 *
 * - Nothing is read until a button is clicked, and then only that file and
 *   the chat's name (and number, when WhatsApp shows one). No message is
 *   sent, and nothing goes anywhere but the HyPlug the recruiter connected.
 * - WhatsApp changes its page often: where things are is in FIND alone, and
 *   the popup's WhatsApp page report shows the page's shape (no names or
 *   words) for fixing it.
 */
(() => {
  if (globalThis.hyplugWhatsApp) return;
  globalThis.hyplugWhatsApp = true;

  // Where WhatsApp Web keeps things. Several guesses each: the first that matches is used.
  const FIND = {
    chat: ['#main'],
    title: ['header span[dir="auto"][title]', 'header span[dir="auto"]'],
    message: ['[data-id]'],
    picture: ['img[src^="blob:https://web.whatsapp.com"]'],
    file: ['[data-icon^="document"]', '[data-icon*="pdf"]', '[data-icon*="doc-"]', '[data-icon="audio-download"]'],
    fileName: ['span[title]', '[title$=".pdf"]', '[title$=".docx"]', '[title$=".doc"]'],
    download: ['[data-icon="audio-download"]', '[data-icon="download"]', '[data-icon*="download"]'],
  };
  // What each file became, by message: kept when WhatsApp draws the message again (it does as the chat scrolls).
  const outcomes = new Map();
  const first = (root, list) => { for (const s of list) { const el = root.querySelector(s); if (el) return el; } return null; };

  // ---- Looks: one style sheet, every class starting hyplug- so WhatsApp's own stay apart.
  const style = document.createElement('style');
  style.textContent = `
    .hyplug-acts{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 2px}
    .hyplug-btn[hidden]{display:none}
    .hyplug-btn{display:inline-flex;align-items:center;gap:5px;font:600 12.5px system-ui,sans-serif;border-radius:8px;padding:5px 9px;cursor:pointer;border:1px solid #d6cdf7;background:#fff;color:#6d4fd6;text-decoration:none}
    .hyplug-btn[data-state=busy]{border-color:#f59e0b;background:#fff7ed;color:#b45309;cursor:default}
    .hyplug-btn[data-state=done]{border-color:#22c55e;background:#f0fdf4;color:#15803d}
    .hyplug-btn[data-state=failed]{border-color:#ef4444;background:#fef2f2;color:#b91c1c}
    .hyplug-toasts{position:fixed;right:20px;bottom:90px;display:grid;gap:8px;width:min(330px,calc(100vw - 40px));z-index:2147483646}
    .hyplug-toast{display:flex;gap:10px;background:#fff;color:#1d1b2c;border:1px solid #e4e2ec;border-left:4px solid #22c55e;border-radius:12px;padding:10px 12px;box-shadow:0 6px 20px #1d1b2c26;font:14px/1.4 system-ui,sans-serif}
    .hyplug-toast.bad{border-left-color:#ef4444}
    .hyplug-toast span{flex:1}.hyplug-toast small{display:block;color:#6f6c80;font-size:12px}
    .hyplug-toast a{color:#6d4fd6;font-weight:600;text-decoration:none}
    .hyplug-toast button{border:0;background:none;font-size:18px;color:#6f6c80;cursor:pointer}`;
  document.head.append(style);
  const toasts = document.createElement('div');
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
  async function fileOf(row) {
    const img = first(row, FIND.picture);
    if (img) {
      const blob = await (await fetch(img.src)).blob();
      return {blob, name: `WhatsApp picture ${new Date().toISOString().slice(0, 10)}.${(blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg')}`};
    }
    const named = first(row, FIND.fileName);
    // Its download arrow; once WhatsApp has the file (no arrow), the file itself, which downloads it again.
    const download = first(row, FIND.download) || (named || first(row, FIND.file))?.closest('[role="button"]') || named;
    if (!download) throw new Error('WhatsApp shows no way to take this file. Send the page report from the companion\'s popup.');
    // The companion is told to catch the download first (not awaited: it answers once caught), then WhatsApp's own arrow is clicked.
    const caught = chrome.runtime.sendMessage({action: 'whatsappCatchDownload'});
    await new Promise(resolve => { setTimeout(resolve, 200); });
    (download.closest('[role="button"]') || download).click();
    const got = await caught;
    if (!got?.url) throw new Error(got?.error || 'WhatsApp did not hand over the file. Try again.');
    const blob = await (await fetch(got.url)).blob();
    return {blob, name: got.name || named?.getAttribute('title') || 'WhatsApp file'};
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
    state(btn, 'busy', what === 'cv' ? 'Importing…' : 'Opening Add job…');
    try {
      const {blob, name} = await fileOf(row);
      if (blob.size > 20 * 1024 * 1024) throw new Error('The file is over 20 MB.');
      const answer = await chrome.runtime.sendMessage({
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
      setTimeout(() => { if (btn.dataset.state === 'failed') { delete btn.dataset.state; btn.textContent = what === 'cv' ? 'Import CV' : 'Create job'; if (other) other.hidden = false; } }, 8000);
    }
  }

  function addButtons(row) {
    if (row.querySelector('.hyplug-acts') || !(first(row, FIND.picture) || first(row, FIND.file))) return;
    const acts = document.createElement('div');
    acts.className = 'hyplug-acts';
    for (const [what, label] of [['cv', 'Import CV'], ['job', 'Create job']]) {
      const btn = document.createElement('a');
      btn.className = 'hyplug-btn'; btn.dataset.what = what; btn.textContent = label; btn.setAttribute('role', 'button'); btn.tabIndex = 0;
      btn.addEventListener('click', event => {
        if (btn.dataset.state === 'done') return; // the link opens the candidate or the job
        event.preventDefault(); event.stopPropagation();
        void run(row, what, btn);
      });
      acts.append(btn);
    }
    // Drawn again after an import: shown as it ended, its link kept.
    const was = outcomes.get(row.getAttribute('data-id'));
    if (was) {
      for (const b of acts.children) if (b.dataset.what !== was.what) b.hidden = true;
      state(acts.querySelector(`[data-what="${was.what}"]`), 'done', was.text, was.href);
    }
    (row.querySelector('[data-pre-plain-text]')?.parentElement || row.firstElementChild || row).append(acts);
  }

  const scan = () => { const chat = document.querySelector(FIND.chat[0]); if (chat) for (const row of chat.querySelectorAll(FIND.message[0])) addButtons(row); };
  // WhatsApp's page changes all the time: looked at again at most every 400 ms.
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; scan(); }, 400);
  }).observe(document.body, {childList: true, subtree: true});
  scan();
})();

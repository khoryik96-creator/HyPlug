// Owl in the side panel (1.18.0, brought over from Kano; sideowl.js is the
// worker's side): the recruiter's own chat with their agency's AI, kept in
// HyPlug, so every panel (and HyPlug on another computer) shows the same chat.
// - Ask anything; with Read page on (remembered, on at first, as in Kano),
//   the page in front goes with the question (HyPlug takes names, emails,
//   links, phone numbers and amounts out first).
// - /find <name, email or phone>: HyPlug's own search, no AI; /find alone
//   finds the name selected on the page, or the LinkedIn profile's person.
// - Enter asks, Shift+Enter is a new line. The chat opens at its newest and
//   follows new answers unless scrolled up to read.
// - A CV or job description dropped on it, and a question asked aloud
//   (1.19.0): panelowlfiles.js.
// Answers are text only: drawn as paragraphs and points, never as HTML.
(() => {
  const $ = id => document.getElementById(id);
  const ask = (action, args) => globalThis.hyplugPanel.ask(action, args);
  const READ_KEY = 'hyplugOwlReadPage';
  const POLL_MS = 2500;
  const view = {messages: [], finds: [], readPage: true, busy: false, enabled: null, note: '', error: '', timer: 0, follow: true, signedIn: null};

  const add = (parent, tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    parent.append(el);
    return el;
  };

  /** **bold** inside a line, as text nodes and <strong>. */
  function inline(parent, line) {
    line.split(/(\*\*[^*]+\*\*)/).forEach(part => {
      if (/^\*\*[^*]+\*\*$/.test(part)) add(parent, 'strong', '', part.slice(2, -2));
      else if (part) parent.append(document.createTextNode(part));
    });
  }

  /** An answer as paragraphs and points ("- ", "* ", "• ", "1. "), headings ("## ") in bold. */
  function drawText(parent, text) {
    let list = null;
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      if (!line) { list = null; continue; }
      const point = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (point) { list = list || add(parent, 'ul'); inline(add(list, 'li'), point[1]); continue; }
      list = null;
      const heading = /^#{1,6}\s+(.*)$/.exec(line);
      if (heading) add(add(parent, 'p', 'owl-h'), 'strong', '', heading[1].replace(/\*\*/g, ''));
      else inline(add(parent, 'p'), line);
    }
  }

  function drawFind(parent, find) {
    add(parent, 'p', 'owl-q', '/find ' + find.q);
    const box = add(parent, 'div', 'owl-a owl-found');
    if (find.error) { add(box, 'p', 'warn', find.error); return; }
    if (!find.groups.length) { add(box, 'p', 'muted', `Nothing in HyPlug for “${find.q}”` + (find.searched?.length ? ` (${find.searched.join(', ').toLowerCase()})` : '') + '.'); return; }
    for (const g of find.groups) {
      add(box, 'p', 'owl-group', g.label);
      const ul = add(box, 'ul', 'owl-hits');
      for (const h of g.hits) {
        const li = add(ul, 'li');
        const b = add(li, 'button', 'link owl-hit', h.name);
        b.type = 'button';
        b.title = 'Open in HyPlug';
        b.addEventListener('click', () => { ask('openHyPlug', {url: h.url}).catch(e => { view.error = e.message; render(); }); });
        if (h.detail || h.alike) add(li, 'span', 'muted small', ' ' + [h.alike ? 'name alike' : '', h.detail].filter(Boolean).join(' · '));
      }
    }
  }

  function render() {
    const log = $('owl-log');
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.replaceChildren();
    const items = [...view.messages.map(m => ({at: m.at, m})), ...view.finds.map(f => ({at: f.at, f}))].sort((a, b) => a.at.localeCompare(b.at));
    if (!items.length) add(log, 'p', 'muted small owl-empty', 'Ask Owl anything: about the page in front (Read page on), a skill, a company, what to ask… Or /find a name, email or phone in HyPlug.');
    for (const it of items) {
      const turn = add(log, 'div', 'owl-turn');
      if (it.f) { drawFind(turn, it.f); continue; }
      const m = it.m;
      add(turn, 'p', 'owl-q', m.question);
      const a = add(turn, 'div', 'owl-a' + (m.status === 'failed' ? ' failed' : ''));
      if (m.status === 'queued') { add(a, 'p', 'muted owl-thinking', 'Thinking…'); continue; }
      if (m.status === 'failed') { add(a, 'p', 'warn', 'No answer: ' + (m.error || 'the AI could not answer.')); continue; }
      drawText(a, m.answer);
    }
    if (atBottom || view.follow) { log.scrollTop = log.scrollHeight; view.follow = false; }
    $('owl-read').checked = view.readPage;
    $('owl-ask').disabled = view.busy; // with the AI off, /find still works (it uses none)
    $('owl-ask').textContent = view.busy ? 'Asking…' : 'Ask';
    $('owl-note').textContent = view.note;
    $('owl-error').textContent = view.error || (view.enabled === false ? "HyPlug's AI is not set up: an admin sets it up in Settings › AI." : '');
  }

  async function refresh() {
    clearTimeout(view.timer);
    if (view.signedIn === false) return;
    try {
      const r = await ask('owlChat');
      const before = view.messages.length;
      view.enabled = r.enabled !== false;
      view.messages = (Array.isArray(r.messages) ? r.messages : []).slice().reverse(); // newest first from HyPlug
      if (view.messages.length !== before) view.follow = true;
      if (view.error && /HyPlug/.test(view.error)) view.error = '';
    } catch (e) { view.error = e.message; }
    render();
    if (view.messages.some(m => m.status === 'queued')) view.timer = setTimeout(refresh, POLL_MS);
  }

  async function send() {
    const box = $('owl-input');
    const text = box.value.trim();
    if (!text || view.busy) return;
    view.busy = true; view.error = ''; view.note = '';
    render();
    try {
      const find = /^\/(?:find|fuzzyfind|findname)\b\s*(.*)$/is.exec(text);
      if (find) {
        const at = new Date().toISOString();
        try {
          const r = await ask('owlFind', {q: find[1].trim()});
          view.finds.push({at, q: r.q, groups: Array.isArray(r.groups) ? r.groups : [], searched: r.searched});
        } catch (e) { view.finds.push({at, q: find[1].trim() || '(this page)', groups: [], error: e.message}); }
        box.value = '';
        view.follow = true;
      } else if (view.enabled === false) {
        view.error = "HyPlug's AI is not set up: an admin sets it up in Settings › AI. /find still works.";
      } else {
        const r = await ask('owlAsk', {question: text, readPage: view.readPage});
        box.value = '';
        view.note = r.pageNote || '';
        if (r.message) view.messages.push(r.message);
        view.follow = true;
        await refresh();
      }
    } catch (e) { view.error = e.message; } finally { view.busy = false; render(); }
  }

  $('owl-ask').addEventListener('click', () => { void send(); });
  $('owl-input').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); void send(); }
  });
  $('owl-read').addEventListener('change', e => {
    view.readPage = e.target.checked;
    chrome.storage.local.set({[READ_KEY]: view.readPage}).catch(() => {});
    view.note = view.readPage ? 'Owl reads the page in front with each question.' : 'Owl no longer reads the page.';
    render();
  });
  // Asked in another panel or on another computer: shown when this one is looked at again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('focus', () => { void refresh(); });

  chrome.storage.local.get(READ_KEY).then(got => { view.readPage = got?.[READ_KEY] !== false; render(); }).catch(() => {});
  /** HyPlug signed into (or out of): the chat is read again, or Owl says it needs HyPlug. */
  function update(app) {
    const signedIn = !!(app && app.connected && app.open && app.signedIn);
    if (signedIn === view.signedIn) return;
    view.signedIn = signedIn;
    if (signedIn) { view.error = ''; void refresh(); } else { view.error = 'Owl needs HyPlug open in a tab, signed in.'; render(); }
  }

  render();
  /** A question asked aloud (panelowlfiles.js, 1.19.0): its words asked as if typed. */
  async function askText(words) {
    $('owl-input').value = String(words).slice(0, 1000);
    await send();
  }

  globalThis.hyplugOwlPanel = {refresh, drawText, update, askText, stop: () => { clearTimeout(view.timer); view.signedIn = false; }};
})();

// The side panel's Connect + note (1.16.0), Kano's LI tab: the note with its
// live count against the note limit, saved notes ({name}, {fullname},
// {last}), Auto-send (off unless turned on), "Connect + fill note" for the
// profile in this window's tab in front, Stop, and what happened in plain
// words. The limits, counts and LinkedIn's stop for the day are
// panellimits.js. Everything is kept by the worker (connect/worker.js);
// this page only shows it and asks, and asks again when another window
// changed it, when it is focused or shown again. As Kano's: a note being
// written is never overwritten, and a note chosen while a Save is in flight
// keeps its own line.
(() => {
  const $ = id => document.getElementById(id);
  const WORDS = {
    'profile-name': "Could not read the person's name",
    'find-connect': 'No Connect button',
    'connect-dialog': 'The invitation did not open',
    'connect-no-note': 'Invitation open, no note',
    'note-field': 'No note box found',
    'note-fill': 'The note did not go in',
    filled: 'Note filled',
    'send-check': 'Not sent',
    'send-unconfirmed': 'Send pressed, not confirmed',
    sent: 'Invitation sent',
    'sent-no-note': 'Invitation sent, no note',
    stopped: 'Stopped',
    'weekly-limit': "LinkedIn's weekly limit",
    'email-required': 'LinkedIn wants their email',
    unable: 'LinkedIn could not send it',
    verification: 'LinkedIn wants a security check',
    'note-limit': 'No free notes left on LinkedIn',
    'page-error': 'The page stopped the companion',
    moved: 'The tab went to another page',
    'profile-mismatch': 'Another person still showing',
  };
  const DAY_STOPS = ['weekly-limit', 'verification']; // as the worker's: they stop Connect for the day
  let shown = null; // the newest state from the worker
  let tab = {kind: 'unknown'};
  let asked = 0;
  let busy = false; // a connect in flight
  let mutating = false; // a saved-note change in flight
  let loaded = false; // saved notes shown once (the remembered choice is used only then)
  let chosen = '';
  let revision = 0; // bumped when a saved note is chosen: a Save in flight then leaves the editor alone (Kano's)
  let baseline = {name: '', text: ''};
  let cap = 300;

  async function ask(action, args = {}) {
    const windowId = globalThis.hyplugDock?.windowId?.();
    const reply = await chrome.runtime.sendMessage({action, args: {...args, ...(windowId == null ? {} : {windowId})}});
    if (!reply || reply.error) throw new Error(reply?.error || 'The companion did not answer. Reload it on the Extensions page.');
    return reply.result;
  }

  // Said once: a title is dropped when the text already starts with it ("Note filled" over "Note filled: check it…").
  function status(text, kind = '', title = '') {
    const said = title && String(text).toLowerCase().startsWith(String(title).toLowerCase());
    $('li-status').className = kind;
    $('li-status-title').textContent = said ? '' : title;
    $('li-status-text').textContent = text;
  }
  const editor = () => ({name: String($('li-note-name').value || ''), text: String($('li-note-text').value || '')});
  const draft = () => { const e = editor(); return e.name !== baseline.name || e.text !== baseline.text; };

  function count() {
    const n = String($('li-note-text').value || '').length;
    $('li-note-count').textContent = n + ' / ' + cap;
    $('li-note-count').className = n >= cap ? 'over' : '';
    $('li-note-over').textContent = n > cap ? `Over the limit: only the first ${cap} characters go into LinkedIn.` : '';
    // Said to a screen reader only at the limit (not on every keystroke); over it, the line above says it.
    $('li-note-live').textContent = n === cap ? `At the limit: ${cap} characters.` : '';
  }
  // The note limit as a hard maxlength (typing stops there); a saved note longer than it is shown, and cut when filled.
  function applyCap(value) { cap = value; $('li-note-text').maxLength = cap; count(); }

  function load(t) {
    $('li-note-text').value = t.text;
    $('li-note-name').value = t.name;
    baseline = editor();
    count();
  }

  function showTemplates(s) {
    const sel = $('li-template-select');
    const keep = loaded || draft() ? chosen : s.selected;
    const first = document.createElement('option');
    first.value = ''; first.textContent = 'Saved notes';
    sel.replaceChildren(first, ...s.templates.map(t => { const o = document.createElement('option'); o.value = t.name; o.textContent = t.name; return o; }));
    sel.value = keep && s.templates.some(t => t.name === keep) ? keep : '';
    chosen = String(sel.value || '');
    const t = s.templates.find(x => x.name === chosen);
    if (!draft() && t) load(t);
    loaded = true;
  }

  function showButton() {
    const s = shown;
    const button = $('li-connect-btn');
    // A profile, or a LinkedIn page the worker reads as one (a profile's /details/ or /overlay/ section, another LinkedIn host).
    const profile = tab.kind === 'profile' || (tab.kind !== 'unknown' && !!s?.profile);
    // A run in flight, this panel's or one it did not start (the panel reopened mid-run, another window's): Stop shows.
    const active = busy || !!s?.running;
    button.disabled = active || !profile || !s || !!s.refusal;
    button.textContent = active ? 'Working…' : 'Connect + fill note';
    $('li-stop').hidden = !active;
    const no = s?.refusal;
    // Only a warning or a refusal is said here (the profile row already names the profile, or says it is none),
    // and not one said elsewhere: LinkedIn's stop has its own box, the gap counts down as "Next in".
    const recruiter = tab.kind !== 'unknown' && s?.where === 'recruiter';
    $('li-where').textContent = recruiter ? "Recruiter and Sales Navigator are not supported: open the person's own LinkedIn profile (linkedin.com/in/…)."
      : !profile || no?.code === 'stopped-day' || no?.code === 'gap' ? '' : no ? no.message : '';
    $('li-where').className = recruiter || (profile && no) ? 'warn small' : 'muted small';
  }

  function show(s) {
    shown = s;
    if (document.activeElement !== $('li-note-cap')) { $('li-note-cap').value = String(s.settings.noteCap); applyCap(s.settings.noteCap); }
    $('li-autosend').checked = s.settings.autoSend === true;
    showTemplates(s);
    showButton();
    globalThis.hyplugPanelLimits?.show(s);
  }

  async function refresh() {
    const mine = ++asked;
    try {
      const s = await ask('connectState');
      if (mine === asked) show(s);
    } catch (e) { if (mine === asked) status(e.message, 'error'); }
  }
  /** A change that answers with the state: shown only if no newer state was asked for meanwhile (another tab in front). */
  async function apply(action, args = {}) {
    const mine = ++asked;
    const s = await ask(action, args);
    if (mine === asked) show(s);
    return s;
  }

  /** The tab in front changed (panel.js tells): what Connect will act on. */
  function update(t) { tab = t || {kind: 'unknown'}; showButton(); void refresh(); }

  async function mutate(operation) {
    return ask('connectTemplates', {operation});
  }
  const setBusy = on => { mutating = on; $('li-note-save').disabled = on; $('li-template-delete').disabled = on; };

  $('li-note-text').addEventListener('input', () => { count(); if (draft() && !mutating) status('Unsaved changes: Save keeps them.'); });
  $('li-note-name').addEventListener('input', () => { if (draft() && !mutating) status('Unsaved changes: Save keeps them.'); });
  // The worker's rule: a whole number of 1 or more (3000 at most). Anything else (emptied, 0, words) is never applied.
  const typedCap = () => { const v = String($('li-note-cap').value).trim(); return /^\d+$/.test(v) && Number(v) >= 1 ? Math.min(3000, Number(v)) : null; };
  $('li-note-cap').addEventListener('input', () => { const n = typedCap(); if (n !== null) applyCap(n); });
  $('li-note-cap').addEventListener('change', async () => {
    try { await apply('connectSettings', {noteCap: $('li-note-cap').value}); } catch (e) {
      status(e.message, 'error');
      if (shown) { $('li-note-cap').value = String(shown.settings.noteCap); applyCap(shown.settings.noteCap); }
    }
  });
  $('li-autosend').addEventListener('change', async () => {
    try { await apply('connectSettings', {autoSend: !!$('li-autosend').checked}); } catch (e) { status(e.message, 'error'); }
  });
  $('li-template-select').addEventListener('change', async () => {
    revision++;
    chosen = String($('li-template-select').value || '');
    const t = shown?.templates.find(x => x.name === chosen);
    if (t) { load(t); status('Loaded "' + t.name + '".'); }
    try { await mutate({type: 'select', name: chosen}); } catch (e) { status('Could not remember the choice: ' + e.message, 'error'); }
  });
  $('li-note-save').addEventListener('click', async () => {
    if (mutating) return;
    const name = String($('li-note-name').value || '').trim();
    if (!name) { status('Enter a name to save this note.', 'error'); return; }
    const captured = editor();
    const mine = revision;
    setBusy(true);
    status('Saving "' + name + '"…');
    try {
      const result = await mutate({type: 'save', name, text: captured.text});
      if (mine === revision && JSON.stringify(captured) === JSON.stringify(editor())) { chosen = result.selected; baseline = editor(); }
      await refresh();
      // A note chosen meanwhile keeps its own "Loaded" line.
      if (mine === revision) status(draft() ? `Saved "${name}", but newer changes are not saved yet.` : `Saved "${name}".`, draft() ? '' : 'ok');
    } catch (e) { status('Could not save the note: ' + e.message, 'error'); } finally { setBusy(false); }
  });
  $('li-template-delete').addEventListener('click', async () => {
    if (mutating) return;
    const name = String($('li-template-select').value || '');
    if (!name) { status('Pick a saved note to delete.', 'error'); return; }
    if (!globalThis.confirm(`Delete the saved note "${name}"? This cannot be undone.`)) { status('Not deleted.'); return; }
    setBusy(true);
    try {
      await mutate({type: 'delete', name});
      chosen = '';
      baseline = editor();
      await refresh();
      status(`Deleted "${name}".`);
    } catch (e) { status('Could not delete the note: ' + e.message, 'error'); } finally { setBusy(false); }
  });

  $('li-connect-btn').addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    showButton();
    $('li-details').hidden = true;
    let stopped = false;
    status(shown?.settings.autoSend ? 'Working in the LinkedIn tab (Auto-send on)…' : 'Working in the LinkedIn tab…');
    try {
      const r = await ask('connect', {note: String($('li-note-text').value || '').trim()});
      // One line: the reason alone (it names the step); a title only over LinkedIn's own words.
      // LinkedIn's stop for the day is said once, in its own box (Stopped for today, in LinkedIn's words).
      const title = WORDS[r.step] || r.step;
      const text = r.linkedin ? 'LinkedIn said: "' + r.linkedin + '"' : r.reason || '';
      status(text || title, r.ok ? 'ok' : 'error', r.linkedin ? title : '');
      stopped = DAY_STOPS.includes(r.step);
      $('li-debug').textContent = r.debug || '';
      $('li-details').hidden = !r.debug;
    } catch (e) {
      status(e.message, 'error');
    } finally {
      busy = false;
      await refresh();
      if (stopped && !$('li-stopday').hidden) status('', 'error'); // its box says it (the tab's dot still says it went wrong)
    }
  });
  $('li-stop').addEventListener('click', async () => {
    status('Stopping at the next step…');
    try { await ask('connectStop'); } catch (e) { status(e.message, 'error'); }
  });

  // Saved notes or settings changed in another window's panel; the panel seen again.
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some(k => k.startsWith('hyplugLi'))) void refresh();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  globalThis.addEventListener?.('focus', () => { void refresh(); });
  globalThis.addEventListener?.('pageshow', () => { void refresh(); });

  globalThis.hyplugPanelConnect = {ask, apply, refresh, update, show, status, state: () => shown, WORDS};
  // panel.js may have shown the tab before this file loaded: ask for it once (panel.js tells every change after).
  let told = false;
  const tell = update;
  globalThis.hyplugPanelConnect.update = t => { told = true; tell(t); };
  void (async () => {
    await globalThis.hyplugDock?.ready;
    try { const s = await ask('panelState'); if (!told) update(s.tab); } catch { void refresh(); }
  })();
})();

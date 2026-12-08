// The side panel's two tasks (1.16.0): Add | Connect, one shown at a time.
// The tab chosen is kept in chrome.storage.local, so the panel opens on it
// again; until one is chosen it opens on Connect. The tabs are buttons
// (role tab, aria-selected); the arrow keys, Home and End move between them.
// Each tab carries a dot for what happens in it while the other is shown:
// busy, done, or went wrong.
(() => {
  const $ = id => document.getElementById(id);
  const KEY = 'hyplugPanelTab';
  const ORDER = ['add', 'connect'];
  const tabs = {add: [$('tab-add'), $('pane-add')], connect: [$('tab-connect'), $('pane-connect')]};
  let chosen = false; // a click or key before the kept choice was read wins over it
  let current = 'connect';

  function show(name) {
    current = name;
    for (const [key, [tab, pane]] of Object.entries(tabs)) {
      const on = key === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      pane.hidden = !on;
    }
  }
  // Storage that fails (or is missing) only means the choice is not kept.
  const keep = name => Promise.resolve().then(() => chrome.storage.local.set({[KEY]: name})).catch(() => {});
  function pick(name) {
    chosen = true;
    show(name);
    return keep(name);
  }

  for (const [key, [tab]] of Object.entries(tabs)) tab.addEventListener('click', () => pick(key));
  $('tabs').addEventListener('keydown', e => {
    const at = ORDER.indexOf(current);
    const to = {ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: ORDER.length - 1}[e.key];
    if (to === undefined) return;
    e.preventDefault?.();
    const next = ORDER[(to + ORDER.length) % ORDER.length];
    void pick(next);
    tabs[next][0].focus();
  });

  show('connect');
  const ready = Promise.resolve().then(() => chrome.storage.local.get(KEY))
    .then(got => { const kept = got?.[KEY]; if (!chosen && ORDER.includes(kept)) show(kept); })
    .catch(() => {});

  const badge = (key, kind) => { $('badge-' + key).className = 'badge' + (kind ? ' ' + kind : ''); };
  function marks() {
    badge('add', $('add-progress').textContent ? 'busy' : $('add-error').textContent ? 'bad' : !$('add-result').hidden ? 'ok' : '');
    const s = $('li-status').className;
    badge('connect', !$('li-stop').hidden ? 'busy' : s === 'error' ? 'bad' : s === 'ok' ? 'ok' : '');
  }
  if (typeof MutationObserver === 'function') {
    const watch = {attributes: true, childList: true, subtree: true, characterData: true};
    new MutationObserver(marks).observe($('add'), watch);
    new MutationObserver(marks).observe($('li-status'), watch);
    new MutationObserver(marks).observe($('li-stop'), {attributes: true});
  }
  marks();
  globalThis.hyplugPanelTabs = {pick, marks, ready, shown: () => current};
})();

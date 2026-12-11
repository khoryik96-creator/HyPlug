// The side panel's pages (1.20.0, the owner's choice A of three): Profile
// (the tab in front: Add to HyPlug, Save this job ad), Connect (Connect +
// note, with the person it acts on) and Owl (its chat filling the panel), as
// tabs under the header. The page used last is remembered; arrow keys move
// between the tabs.
(() => {
  const $ = id => document.getElementById(id);
  const KEY = 'hyplugPanelPage';
  const PAGES = ['profile', 'connect', 'owl'];
  let current = 'profile';

  function show(page, remember = true) {
    if (!PAGES.includes(page)) page = 'profile';
    current = page;
    for (const p of PAGES) {
      const on = p === page;
      $('page-' + p).hidden = !on;
      $('tab-' + p).setAttribute('aria-selected', String(on));
      $('tab-' + p).tabIndex = on ? 0 : -1;
    }
    document.body?.setAttribute('data-page', page); // Owl fills the panel (panel.css)
    if (page === 'owl') { const log = $('owl-log'); log.scrollTop = log.scrollHeight; void globalThis.hyplugOwlPanel?.refresh(); }
    if (remember) chrome.storage.local.set({[KEY]: page}).catch(() => {});
  }

  /** The person Connect acts on, as the Profile page shows them (panel.js), or none. */
  function person(name, initials) {
    $('connect-who').hidden = !name;
    $('connect-name').textContent = name || '';
    $('connect-initials').textContent = initials || '';
  }

  for (const p of PAGES) {
    const tab = $('tab-' + p);
    tab.addEventListener('click', () => { show(p); });
    tab.addEventListener('keydown', e => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const next = PAGES[(PAGES.indexOf(current) + step + PAGES.length) % PAGES.length];
      show(next);
      $('tab-' + next).focus();
    });
  }
  show('profile', false);
  // A profile panel.js drew before this script ran (its answer can come first).
  if (!$('profile').hidden) person($('profile-name').textContent, $('initials').textContent);
  chrome.storage.local.get(KEY).then(got => { if (got?.[KEY]) show(got[KEY], false); }).catch(() => {});
  // A file dragged over the panel goes to Owl, which takes it (panelowlfiles.js): its page opens.
  document.addEventListener('dragenter', e => {
    if (current !== 'owl' && Array.from(e.dataTransfer?.types || []).includes('Files')) show('owl');
  });
  globalThis.hyplugPanelTabs = {show, person, current: () => current};
})();

// Add to HyPlug in the side panel (1.15.0; sidepanelimport.js is the worker's
// side): on a LinkedIn profile, one click makes them a candidate in the open
// HyPlug (LinkedIn's own PDF, read like any CV, Source LinkedIn). The click
// names the profile the panel shows (a tab changed since is refused), and the
// worker answers at once; the panel then asks how it goes every second until
// it ends (HyPlug asked, the PDF saved, HyPlug reading it), which also keeps
// the worker awake, and shows "Added: <name>" or "Already in HyPlug: <name>"
// with Open, or why not. Stop ends it until the file is with HyPlug. A panel
// opened again while one runs follows it the same way. Since 1.16.1 the
// button, its progress and its result sit in the profile card, under the
// LinkedIn address (no Add tab); not on a profile, there is no button.
(() => {
  const $ = id => document.getElementById(id);
  const POLL_MS = 1000;
  const view = {tab: null, signedIn: false, run: null, outcome: null}; // run: {id, phase, name, stopping}; outcome: for the profile at its url
  let poll = null;
  const ask = (action, args) => globalThis.hyplugPanel.ask(action, args);

  const doing = run => (run.stopping ? 'Stopping…' : run.phase === 'pdf' ? `Saving LinkedIn's PDF of ${run.name || 'this profile'}…`
    : run.phase === 'hyplug' ? 'HyPlug is reading their profile…' : 'Asking HyPlug…');

  function render() {
    const {tab, run} = view;
    const here = view.outcome && tab && view.outcome.url === tab.url ? view.outcome : null;
    $('add').hidden = !tab && !run;
    $('add-profile').hidden = !!run;
    $('add-profile').disabled = !view.signedIn;
    $('add-hint').textContent = !run && !view.signedIn ? 'Open HyPlug in a tab, signed in, to add them.' : '';
    $('add-stop').hidden = !run || run.phase === 'hyplug' || !!run.stopping;
    $('add-progress').textContent = run ? doing(run) : '';
    $('add-error').textContent = here?.error || '';
    const done = here && !here.error;
    $('add-result').hidden = !done;
    $('add-result').className = 'result' + (done && here.status === 'duplicate' ? ' already' : '');
    if (done) {
      const name = here.name || (here.status === 'duplicate' ? '' : 'their profile');
      $('add-text').textContent = here.status === 'duplicate'
        ? (name ? `Already in HyPlug: ${name}` : here.why || 'Already in HyPlug.')
        : `Added: ${name}` + (here.status === 'reading' ? ' (HyPlug is still reading it)' : '');
      $('add-open').hidden = !here.link || (here.status === 'duplicate' && !here.name);
    }
  }

  const shape = (url, result, error) => (error ? {url, error} : {url, status: result.status, name: result.name, link: result.url, why: result.why});

  /** One round: how the run goes; once it has ended, its outcome (for the profile it was for) and the button again. */
  async function check() {
    const run = view.run;
    if (!run) { clearInterval(poll); return; }
    let now;
    try { now = await ask('importStatus'); } catch { return; } // the next round asks again
    if (view.run !== run) return; // ended meanwhile
    if (now.busy && now.id === run.id) { view.run = {...run, phase: now.phase, name: now.name}; render(); return; }
    clearInterval(poll);
    view.run = null;
    const ended = !now.busy && now.last?.id === run.id ? now.last : null;
    view.outcome = ended ? shape(ended.url, ended.result, ended.error)
      : {url: run.url, error: "The companion lost track of this one (it was restarted). Look in HyPlug's Import page."};
    render();
  }

  function follow() {
    clearInterval(poll);
    poll = setInterval(check, POLL_MS);
  }

  $('add-profile').addEventListener('click', async () => {
    if (view.run || !view.tab) return;
    const {url, name} = view.tab;
    view.outcome = null;
    view.run = {id: '', phase: 'check', name, url};
    render();
    try {
      const {id} = await ask('importProfile', {url}); // the profile shown: refused if the tab changed meanwhile
      view.run = {...view.run, id};
      follow();
    } catch (e) {
      view.outcome = shape(url, null, e.message);
      view.run = null;
      render();
    }
  });
  $('add-stop').addEventListener('click', async () => {
    if (!view.run) return;
    view.run = {...view.run, stopping: true};
    render();
    let answer = null;
    try { answer = await ask('importStop'); } catch { /* it ends on its own */ }
    if (view.run && answer && !answer.stopping) { view.run = {...view.run, stopping: false}; render(); } // the file is with HyPlug already
  });
  $('add-open').addEventListener('click', async () => {
    if (!view.outcome?.link) return;
    try { await ask('openHyPlug', {url: view.outcome.link}); } catch (e) { $('add-error').textContent = e.message; }
  });

  /** What panel.js last learnt: the tab in front (a profile, or null) and whether HyPlug is signed in. */
  function update(tab, app) {
    view.tab = tab?.kind === 'profile' ? {url: tab.url, name: tab.name} : null;
    view.signedIn = !!app?.signedIn;
    render();
  }

  // An Add to HyPlug still running from before this panel opened (the panel was closed meanwhile): followed.
  async function resume() {
    try {
      const now = await ask('importStatus');
      if (view.run) return; // clicked meanwhile
      if (now.busy) { view.run = {id: now.id, phase: now.phase, name: now.name, url: now.url}; render(); follow(); }
      else if (now.last) { view.outcome = shape(now.last.url, now.last.result, now.last.error); render(); }
    } catch { /* nothing to show */ }
  }

  globalThis.hyplugPanelImport = {update, resume, render, view, check};
  // panel.js may have had its first answer before this loaded: shown here too.
  const first = globalThis.hyplugPanel?.shown();
  if (first) update(first.tab, first.hyplug);
  void resume();
})();

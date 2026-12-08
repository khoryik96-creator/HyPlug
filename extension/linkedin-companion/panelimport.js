// Add to HyPlug in the side panel (1.15.0; sidepanelimport.js is the worker's
// side): on a LinkedIn profile, one click makes them a candidate in the open
// HyPlug (LinkedIn's own PDF, read like any CV, Source LinkedIn). The panel
// shows how it goes (HyPlug asked, the PDF saved, HyPlug reading it), then
// "Added: <name>" or "Already in HyPlug: <name>" with Open, or why not; Stop
// ends it until the file is with HyPlug. While it runs the panel asks how it
// goes every few seconds, which also keeps the companion's worker awake.
(() => {
  const $ = id => document.getElementById(id);
  const POLL_MS = 2000;
  const view = {tab: null, signedIn: false, run: null, outcome: null}; // run: {phase, name}; outcome: for the profile at its url
  let poll = null;
  const ask = (action, args) => globalThis.hyplugPanel.ask(action, args);

  const doing = run => (run.phase === 'pdf' ? `Saving LinkedIn's PDF of ${run.name || 'this profile'}…`
    : run.phase === 'hyplug' ? 'HyPlug is reading their profile…' : 'Asking HyPlug…');

  function render() {
    const {tab, run} = view;
    const here = view.outcome && tab && view.outcome.url === tab.url ? view.outcome : null;
    $('add').hidden = !tab && !run;
    $('add-profile').hidden = !!run;
    $('add-profile').disabled = !view.signedIn;
    $('add-hint').textContent = !run && !view.signedIn ? 'Open HyPlug in a tab, signed in, to add them.' : '';
    $('add-stop').hidden = !run || run.phase === 'hyplug';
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

  function follow() {
    clearInterval(poll);
    poll = setInterval(async () => {
      try {
        const now = await ask('importStatus');
        if (now.busy && view.run) { view.run = {phase: now.phase, name: now.name}; render(); }
        if (!now.busy && view.run && view.run.reopened) { // started before this panel opened: its outcome, once ended
          clearInterval(poll);
          view.run = null;
          if (now.last) view.outcome = shape(now.last.url, now.last.result, now.last.error);
          render();
        }
      } catch { /* the next round asks again */ }
    }, POLL_MS);
  }

  const shape = (url, result, error) => (error ? {url, error} : {url, status: result.status, name: result.name, link: result.url, why: result.why});

  $('add-profile').addEventListener('click', async () => {
    if (view.run || !view.tab) return;
    const {url, name} = view.tab;
    view.outcome = null;
    view.run = {phase: 'check', name};
    render();
    follow();
    try {
      view.outcome = shape(url, await ask('importProfile'));
    } catch (e) {
      view.outcome = shape(url, null, e.message);
    } finally {
      clearInterval(poll);
      view.run = null;
      render();
    }
  });
  $('add-stop').addEventListener('click', async () => {
    $('add-progress').textContent = 'Stopping…';
    $('add-stop').hidden = true;
    try { await ask('importStop'); } catch { /* it ends on its own */ }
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
      if (now.busy) { view.run = {phase: now.phase, name: now.name, reopened: true}; render(); follow(); }
      else if (now.last) { view.outcome = shape(now.last.url, now.last.result, now.last.error); render(); }
    } catch { /* nothing to show */ }
  }

  globalThis.hyplugPanelImport = {update, resume, render, view};
  // panel.js may have had its first answer before this loaded: shown here too.
  const first = globalThis.hyplugPanel?.shown();
  if (first) update(first.tab, first.hyplug);
  void resume();
})();

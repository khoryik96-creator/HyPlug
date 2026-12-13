// Save this job ad in the side panel (1.17.0; sidepaneljob.js is the
// worker's side): on a LinkedIn job ad (its own page, or the one shown beside
// a jobs search), one click reads that ad and saves it to HyPlug's Job leads,
// then shows "Saved to Leads" or "Already in Leads" with Open in HyPlug, or
// why not. The button is disabled while it saves, so a double click saves
// once. The ad saved is the one the panel shows: switching jobs in the search
// moves the panel to the new ad (the result shown is each ad's own). The
// result names the ad HyPlug saved ("Saved to Leads: Finance Manager · Maju
// Foods Bhd"), so the recruiter sees which one it was. An owner or admin may
// turn it off for the agency (1.187.0): the button is then disabled, with
// "Turned off by your HyPlug admin for now."
(() => {
  const $ = id => document.getElementById(id);
  const view = {tab: null, signedIn: false, off: false, saving: '', outcomes: new Map()}; // outcomes: by the ad's address
  const ask = (action, args) => globalThis.hyplugPanel.ask(action, args);
  const number = url => url.split('/').pop();

  function render() {
    const {tab} = view;
    const here = tab ? view.outcomes.get(tab.url) : null;
    $('job').hidden = !tab;
    $('job-save').hidden = !tab;
    if (!tab) return;
    $('job-title').textContent = tab.title || `LinkedIn job ${number(tab.url)}`;
    $('job-url').textContent = tab.title ? tab.url.replace(/^https:\/\/www\./, '') : 'The job shown in this LinkedIn tab';
    const busy = view.saving === tab.url;
    $('save-job').disabled = !view.signedIn || !!view.saving || view.off;
    $('save-job').hidden = !!here && !here.error && !here.noText; // saved without its text (not drawn yet): it can be saved again
    $('job-progress').textContent = busy ? 'Reading the ad and saving it to HyPlug…' : '';
    $('job-hint').textContent = view.off ? 'Turned off by your HyPlug admin for now.' : !view.signedIn ? 'Open HyPlug in a tab, signed in, to save it.' : view.saving && !busy ? 'Saving another ad…'
      : here?.noText ? "The ad's text had not loaded on LinkedIn: once it shows, save it again to keep its text." : '';
    $('job-error').textContent = here?.error || '';
    const done = !!here && !here.error;
    $('job-result').hidden = !done;
    $('job-result').className = 'result' + (done && here.status === 'existing' ? ' already' : '');
    if (done) {
      const named = [here.title, here.company].filter(Boolean).join(' · ');
      $('job-text').textContent = (here.status === 'existing' ? 'Already in Leads' : 'Saved to Leads') + (named ? ': ' + named : '');
      $('job-open').hidden = !here.link;
    }
  }

  $('save-job').addEventListener('click', async () => {
    if (view.saving || !view.tab) return; // one at a time: a second click does nothing
    const {url} = view.tab;
    view.saving = url;
    view.outcomes.delete(url);
    render();
    try {
      const r = await ask('jobAdSave', {url}); // the ad shown: refused if the tab moved to another job meanwhile
      view.outcomes.set(url, {status: r.status, link: r.url, title: r.title || '', company: r.company || '', noText: r.no_text === true});
    } catch (e) {
      view.outcomes.set(url, {error: e.message});
    } finally {
      view.saving = '';
      render();
    }
  });
  $('job-open').addEventListener('click', async () => {
    const link = view.tab && view.outcomes.get(view.tab.url)?.link;
    if (!link) return;
    try { await ask('openHyPlug', {url: link}); } catch (e) { $('job-error').textContent = e.message; }
  });

  /** What panel.js last learnt: the tab in front (a job ad, or not) and whether HyPlug is signed in. */
  function update(tab, app) {
    view.tab = tab?.kind === 'job' ? {url: tab.url, title: tab.title || ''} : null;
    view.signedIn = !!app?.signedIn;
    view.off = Array.isArray(app?.off) && app.off.includes('save_job_ad');
    render();
  }

  globalThis.hyplugPanelJob = {update, render, view};
  const first = globalThis.hyplugPanel?.shown();
  if (first) update(first.tab, first.hyplug);
})();

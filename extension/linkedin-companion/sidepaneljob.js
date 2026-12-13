/*
 * Save this job ad, in the side panel (1.17.0; paneljob.js is the panel's
 * side): the LinkedIn job ad in the panel's window's active tab becomes a
 * lead in HyPlug's Job leads with one click (the owner's "One ad per click").
 *
 * - Only the ad the recruiter has in front: its own page
 *   (linkedin.com/jobs/view/<id>), or the one shown beside a jobs search or
 *   collection (?currentJobId=<id>). The click names the ad the panel shows;
 *   a tab moved to another job since is refused, so the ad saved is the one
 *   chosen, never the next one.
 * - The open HyPlug tab (signed in) is asked first, then the ad is read in
 *   place (reader.js readJobPick: title, company and its LinkedIn page,
 *   location, posted date, the description; nothing is opened, clicked or
 *   scrolled), checked again to be the same ad, and handed to that HyPlug
 *   tab, which saves it with its own sign-in (POST /v1/job-leads/capture,
 *   from LinkedIn, its description as the ad's text) and answers: Saved to
 *   Leads or Already in Leads, with the lead's page.
 * - One at a time, as every read (worker.js `current`): a second click while
 *   one saves is refused, so an ad is never saved twice by a double click
 *   (and HyPlug keeps one lead per ad anyway).
 */
(() => {
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

  /** The ad's details as HyPlug's capture takes them (no page text beyond the ad's own). */
  function forHyPlug(ad) {
    const posted = ad.date_posted; // LinkedIn's "2 weeks ago" is never kept as a posted day
    return {url: ad.url + '/', companyName: ad.company, title: ad.role, ...(ad.location ? {location: ad.location} : {}),
      ...(posted ? {postedAt: posted + 'T00:00:00Z'} : {}), ...(ad.company_url ? {companyUrl: ad.company_url} : {}),
      ...(ad.description ? {adText: ad.description.slice(0, 40000)} : {})};
  }

  /** What HyPlug answered: its words, and a link only into that HyPlug. */
  function outcome(answer, origin, noText = false) {
    if (!answer) throw safeError('HyPlug did not answer. Refresh its tab (the companion was updated), then try again.');
    if (typeof answer.error === 'string' && answer.error) throw safeError(text(answer.error, 300));
    if (!['created', 'existing'].includes(answer.status)) throw safeError('HyPlug did not say what became of the ad. Look in Leads › Job leads.');
    let url = '';
    try { url = new URL(answer.url).origin === origin ? new URL(answer.url).href : ''; } catch { /* none */ }
    return {status: answer.status, url, company: text(answer.companyName, 200), title: text(answer.title, 240), ...(noText ? {no_text: true} : {})};
  }

  async function save(windowId, shown) {
    await globalThis.hyplugPageLocations.refuseIfOff('save_job_ad'); // turned off by a HyPlug owner or admin (1.187.0)
    if (windowId === undefined) throw safeError('The companion could not tell which window this is. Undock, then Dock again.');
    const [tab] = await chrome.tabs.query({active: true, windowId}).catch(() => []);
    const url = globalThis.hyplugJobs.jobURL(tab?.url || '');
    if (!url) throw safeError('Open a LinkedIn job ad in this tab first.');
    if (url !== shown) throw safeError('The tab moved to another job: check the ad, then save it again.');
    await globalThis.hyplugJobs.expire(); // a job search HyPlug left (reloaded mid-run) is over
    if (current) throw safeError(current.jobs ? 'The companion is busy with a LinkedIn job search. Wait for it, or stop it in HyPlug.' : 'The companion is busy with another read. Wait for it, or stop it.');
    const op = {operation: 'save-' + url, cancelled: false};
    current = op; // worker.js: one at a time (a second click is refused above)
    try {
      const page = await globalThis.hyplugProfileImport.takingPage(); // sidepanelimport.js: the signed-in HyPlug tab
      const origin = new URL(page.url).origin;
      const stillShown = async () => globalThis.hyplugJobs.jobURL((await chrome.tabs.get(tab.id).catch(() => ({}))).url || '') === url;
      const ad = await globalThis.hyplugJobs.readAd(tab.id, url, stillShown);
      if (!(await stillShown())) throw safeError('The LinkedIn tab moved to another job. Nothing was saved; try again.');
      return outcome(await askPage(page.id, {step: 'jobAdSave', ad: forHyPlug(ad)}), origin, !ad.description);
    } finally {
      if (current === op) current = null;
    }
  }

  async function handle(action, windowId, args = {}) {
    return save(windowId, typeof args.url === 'string' ? args.url : '');
  }

  globalThis.hyplugJobAd = {handle, actions: ['jobAdSave'], forHyPlug};
})();

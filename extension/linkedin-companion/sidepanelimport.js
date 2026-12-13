/*
 * Add to HyPlug, in the side panel (1.15.0; panelimport.js is the panel's
 * side): the LinkedIn profile in the panel's window's active tab becomes a
 * candidate in HyPlug with one click.
 *
 * - Only the profile the recruiter has in front (linkedin.com/in/<them>, the
 *   active tab of the panel's own window), one at a time, on their click.
 * - HyPlug is asked first, through its open tab (the one used last that is
 *   signed in): whether this person may import CVs, and whether the profile
 *   is in HyPlug already (then nothing is saved).
 * - Then LinkedIn's own PDF of the profile is saved as Get PDF saves it
 *   (profilePdf, profilepdf.js: More › Save to PDF in a background tab of
 *   ours, never in Downloads), and handed to that HyPlug tab with the
 *   profile's address. HyPlug imports it as a LinkedIn PDF (Source
 *   LinkedIn), the server skipping a profile it already has, and answers once
 *   it is read: who, and their page. The companion holds no HyPlug sign-in:
 *   the page sends it with its own.
 * - The panel names the profile it shows; a tab changed since is refused
 *   (the recruiter adds the person they chose, never the tab now in front).
 * - The click is answered at once (started); the panel then asks how it goes
 *   until it ends (importStatus), so no one message waits on HyPlug's read.
 *   While it runs the worker keeps itself awake, the panel open or not.
 * - Stop ends it at once while HyPlug is asked or the PDF is saved; once the
 *   file is with HyPlug, HyPlug finishes it (Stop says it cannot stop then).
 * - Nothing is kept: the PDF passes through memory only, and the last answer
 *   is kept only while this worker runs (a panel opened again shows it).
 * - Put on a job (1.187.0): the panel may name one of HyPlug's open jobs
 *   (importJobs: HyPlug's own list, through its tab, so only jobs the
 *   recruiter may see); HyPlug then puts the person on it once added (or, when
 *   they are in HyPlug already, the one it found), with the recruiter's own
 *   permissions. Left empty, they are added as before.
 * - An owner or admin may turn Add to HyPlug off for the agency (pagelocations.js).
 */
(() => {
  const AWAKE_MS = 20000; // a call to Chrome now and then keeps the worker from sleeping mid-run (Chrome 110+)
  let running = null; // {id, op, phase: 'check' | 'pdf' | 'hyplug', url, name}
  let last = null; // the last one ended: {id, url, result} or {id, url, error}

  const stopped = () => safeError('Stopped. Nothing was added to HyPlug.');
  const JOB = /^jo_[0-9a-hjkmnp-tv-z]{26}$/; // a HyPlug job's id (contracts/modules/jobs.yaml, JobOrderId)
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

  /** An operation id as HyPlug's own (32 hex), for the read's lock and its Stop. */
  function newOperation() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  }

  /** The HyPlug tab that can take a file: the one used last that answers ready (signed in). */
  async function takingPage() {
    const pages = await hyplugTabs(); // callshortcuts.js
    if (!pages.length) throw safeError('Open HyPlug in a tab (signed in), then try again.');
    const ready = await Promise.all(pages.map(async p => ((await askPage(p.id, {step: 'importReady'}))?.ready ? p : null)));
    const page = ready.find(Boolean);
    if (!page) throw safeError('Sign in to HyPlug in its tab (or refresh it), then try again.');
    return page;
  }

  /** What HyPlug answered, for the panel: only its words, and a link only into that HyPlug. */
  function outcome(answer, origin) {
    if (!answer) throw safeError('HyPlug did not answer. Refresh its tab (the companion was updated), then try again.');
    if (typeof answer.error === 'string' && answer.error) throw safeError(text(answer.error, 300));
    const status = ['created', 'added', 'unread', 'reading', 'duplicate'].includes(answer.status) ? answer.status : '';
    if (!status) throw safeError('HyPlug did not say what became of the profile. Look in its Import page.');
    let url = '';
    try { url = new URL(answer.url).origin === origin ? new URL(answer.url).href : ''; } catch { /* none */ }
    // The job asked for: whether HyPlug put them on it, or why not.
    const job = answer.job && typeof answer.job === 'object'
      ? {added: answer.job.added === true, title: text(answer.job.title, 240), why: text(answer.job.why, 300)} : null;
    return {status, name: text(answer.candidateName, 200), url, why: text(answer.why, 500), ...(job ? {job} : {})};
  }

  /** HyPlug's open jobs (its own list, through its tab: only those the recruiter may see), for the panel's picker. */
  async function openJobs() {
    const page = await takingPage();
    const answer = await askPage(page.id, {step: 'openJobs'});
    if (!answer || answer.error) return {jobs: []}; // an older HyPlug, or one that cannot list them: no picker
    const jobs = (Array.isArray(answer.jobs) ? answer.jobs : []).filter(j => j && JOB.test(j.id) && text(j.title, 240)).slice(0, 100)
      .map(j => ({id: j.id, title: text(j.title, 240), company: text(j.company, 200)}));
    return {jobs};
  }

  /** Checks with HyPlug, saves LinkedIn's PDF and hands it over: {status, name, url, why}. */
  async function run(op, url, jobId) {
    const onJob = jobId ? {jobId} : {}; // the job to put them on, when one was chosen
    const halted = new Promise(resolve => { op.stop = resolve; }); // Stop ends a wait on HyPlug at once
    const unlessStopped = async work => {
      const done = await Promise.race([work, halted]);
      if (op.cancelled) throw stopped();
      return done;
    };
    const page = await unlessStopped(takingPage());
    const origin = new URL(page.url).origin;
    op.source = {id: page.id, windowId: page.windowId}; // its tab joins HyPlug's group, as when HyPlug asks
    const check = await unlessStopped(askPage(page.id, {step: 'importCheck', from: 'linkedin', linkedinUrl: url, ...onJob}));
    if (!check?.ready) return outcome(check, origin); // already in HyPlug, not allowed, or an older HyPlug
    running.phase = 'pdf';
    const pdf = await profilePdf(op, {url}); // profilepdf.js, as Get PDF
    if (op.cancelled) throw stopped();
    running.phase = 'hyplug';
    running.name = text(pdf.name, 120) || running.name;
    return outcome(await askPage(page.id, {
      step: 'import', what: 'cv', from: 'linkedin', linkedinUrl: url,
      file: {name: pdf.file_name, type: 'application/pdf', data: pdf.pdf}, ...onJob,
    }), origin);
  }

  /** Starts adding the profile in front in windowId, which must still be shown: the panel's url. {started, id} */
  async function importProfile(windowId, shown, jobId = '') {
    await globalThis.hyplugPageLocations.refuseIfOff('add_to_hyplug'); // turned off by a HyPlug owner or admin (1.187.0)
    const tab = await globalThis.hyplugSidePanel.activeTab(windowId);
    if (tab.kind === 'unknown') throw safeError('The companion could not tell which window this is. Undock, then Dock again.');
    if (tab.kind !== 'profile' || !profileRe.test(tab.url)) throw safeError("Open a person's LinkedIn profile in this tab first.");
    if (tab.url !== shown) throw safeError('The tab changed: check the profile, then try again.');
    if (jobId && !JOB.test(jobId)) throw safeError('Choose the job again.');
    await globalThis.hyplugJobs?.expire(); // a job search HyPlug left (jobsearch.js) is over
    if (current) throw safeError('The companion is busy with another check. Wait for it, or stop it.');
    const op = {operation: newOperation(), cancelled: false, rolePolls: 0, source: null};
    const id = op.operation;
    current = op; // worker.js: one read at a time, HyPlug's or the panel's
    running = {id, op, phase: 'check', url: tab.url, name: tab.name};
    const awake = setInterval(() => { chrome.runtime.getPlatformInfo?.().catch(() => {}); }, AWAKE_MS);
    void run(op, tab.url, jobId).then(result => { last = {id, url: tab.url, result}; }, e => {
      last = {id, url: tab.url, error: publicError(op.cancelled ? stopped() : e).error}; // said as what it is: stopped
    }).finally(() => {
      clearInterval(awake);
      if (current === op) current = null;
      if (running?.id === id) running = null;
    });
    return {started: true, id};
  }

  async function handle(action, windowId, args = {}) {
    if (action === 'importStatus') {
      return running ? {busy: true, id: running.id, phase: running.phase, url: running.url, name: running.name} : {busy: false, last};
    }
    if (action === 'importStop') { // nothing to stop once the file is with HyPlug
      const can = !!running && running.phase !== 'hyplug';
      if (can) { running.op.cancelled = true; running.op.stop?.(); }
      return {stopping: can};
    }
    if (action === 'importJobs') return openJobs();
    return importProfile(windowId, typeof args.url === 'string' ? args.url : '', typeof args.jobId === 'string' ? args.jobId : '');
  }

  globalThis.hyplugProfileImport = {handle, actions: ['importProfile', 'importStatus', 'importStop', 'importJobs'], takingPage}; // takingPage: Save this job ad's too
})();

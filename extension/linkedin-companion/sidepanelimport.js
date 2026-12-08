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
 * - Stop ends it while HyPlug is asked or the PDF is saved; once the file is
 *   with HyPlug, HyPlug finishes it.
 * - Nothing is kept: the PDF passes through memory only, and the last answer
 *   is kept only while this worker runs (a panel opened again shows it).
 */
(() => {
  let running = null; // {op, phase: 'check' | 'pdf' | 'hyplug', url, name}
  let last = null; // the last one ended: {url, result} or {url, error}

  const stopped = () => safeError('Stopped. Nothing was added to HyPlug.');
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
    return {status, name: text(answer.candidateName, 200), url, why: text(answer.why, 500)};
  }

  /** Adds the profile in front in windowId to HyPlug: {status, name, url, why}. */
  async function importProfile(windowId) {
    const tab = await globalThis.hyplugSidePanel.activeTab(windowId);
    if (tab.kind === 'unknown') throw safeError('The companion could not tell which window this is. Undock, then open it beside the page again.');
    if (tab.kind !== 'profile' || !profileRe.test(tab.url)) throw safeError("Open a person's LinkedIn profile in this tab first.");
    if (current) throw safeError('The companion is busy with another check. Wait for it, or stop it.');
    const op = {operation: newOperation(), cancelled: false, rolePolls: 0, source: null};
    current = op; // worker.js: one read at a time, HyPlug's or the panel's
    running = {op, phase: 'check', url: tab.url, name: tab.name};
    try {
      const page = await takingPage();
      const origin = new URL(page.url).origin;
      op.source = {id: page.id, windowId: page.windowId}; // its tab joins HyPlug's group, as when HyPlug asks
      const check = await askPage(page.id, {step: 'importCheck', from: 'linkedin', linkedinUrl: tab.url});
      if (op.cancelled) throw stopped();
      if (!check?.ready) return outcome(check, origin); // already in HyPlug, not allowed, or an older HyPlug
      running.phase = 'pdf';
      const pdf = await profilePdf(op, {url: tab.url}); // profilepdf.js, as Get PDF
      if (op.cancelled) throw stopped();
      running.phase = 'hyplug';
      running.name = text(pdf.name, 120) || running.name;
      return outcome(await askPage(page.id, {
        step: 'import', what: 'cv', from: 'linkedin', linkedinUrl: tab.url,
        file: {name: pdf.file_name, type: 'application/pdf', data: pdf.pdf},
      }), origin);
    } catch (e) {
      throw op.cancelled ? stopped() : e; // said as what it is: stopped, not "the check"
    } finally {
      if (current === op) current = null;
      running = null;
    }
  }

  async function handle(action, windowId) {
    if (action === 'importStatus') {
      return running ? {busy: true, phase: running.phase, url: running.url, name: running.name} : {busy: false, last};
    }
    if (action === 'importStop') {
      if (running && running.phase !== 'hyplug') running.op.cancelled = true;
      return {stopping: !!running};
    }
    const asked = await globalThis.hyplugSidePanel.activeTab(windowId).catch(() => ({}));
    try {
      const result = await importProfile(windowId);
      last = {url: asked.url || '', result};
      return result;
    } catch (e) {
      last = {url: asked.url || '', error: publicError(e).error};
      throw e;
    }
  }

  globalThis.hyplugProfileImport = {handle, actions: ['importProfile', 'importStatus', 'importStop']};
})();

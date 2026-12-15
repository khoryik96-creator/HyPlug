/*
 * HyPlug's page locations, its off switches and how the reads went (1.187.0;
 * loaded by worker.js, after linkedinfind.js).
 *
 * - Page locations: the connected HyPlug serves where things are on
 *   LinkedIn's pages (GET /v1/companion/page-locations, asked through its
 *   open tab, which sends its own sign-in: the companion holds none). Asked
 *   when the worker starts, then about hourly (on a read, the side panel's
 *   state or a click), kept in storage.local (the last answer, so a
 *   LinkedIn tab's own scripts use it too) and checked by linkedinfind.js:
 *   only a newer, valid table is put over the companion's own; on any error
 *   its own are used.
 * - Off switches: an owner or admin may turn a companion action off for the
 *   whole agency (Settings › LinkedIn companion). The same answer says which;
 *   the action then says "Turned off by your HyPlug admin for now." (the side
 *   panel shows it beside its button, the worker refuses it). Before such a
 *   click an answer older than 5 minutes is asked again, waited for 2 seconds
 *   at most (a HyPlug older than 1.187.0 never answers): then the last one.
 * - How the reads went: each LinkedIn read counts as worked or failed (counts
 *   only, by read and this companion's version), and a failed one keeps a
 *   private sample of the page (1.207.0, pagesample.js: its elements and
 *   LinkedIn's own words, never a name, title, message or link to someone,
 *   and the places the read looked for). HyPlug is told with the hourly ask,
 *   and soon after a failure, so its alert email and Settings can say when
 *   LinkedIn changed a page, and suggest a fix.
 */
(() => {
  const KEY = globalThis.HyplugFind.KEY; // {version, find, off, at}: HyPlug's last answer
  const COUNTS = 'hyplugReadCounts'; // {reads: {name: {worked, failed}}, sample: {read, nodes, keys, cut} | null}
  const FRESH_MS = 60 * 60 * 1000; // asked again about hourly
  const CLICK_MS = 5 * 60 * 1000; // before a click on an action that may be off
  const CLICK_WAIT_MS = 2000; // how long such a click waits for HyPlug's answer (the bridge gives up only after 5 s a tab)
  const TELL_MS = 2 * 60 * 1000; // after a failure, HyPlug is told at most this often
  const ACTIONS = ['connect', 'add_to_hyplug', 'whatsapp_import', 'linkedin_messages', 'save_job_ad'];
  const OFF = 'Turned off by your HyPlug admin for now.';
  const READ = /^[a-z][a-z_]{1,39}$/;
  let saved = null; // the last answer kept
  let counts = {reads: {}, sample: null};
  let asking = null;
  let told = 0;
  const loaded = chrome.storage.local.get([KEY, COUNTS]).then(got => {
    saved = got?.[KEY] && typeof got[KEY] === 'object' ? got[KEY] : null;
    if (got?.[COUNTS]?.reads && typeof got[COUNTS].reads === 'object') counts = {reads: got[COUNTS].reads, sample: got[COUNTS].sample || null};
  }).catch(() => undefined);

  const offList = value => (Array.isArray(value) ? [...new Set(value.filter(a => ACTIONS.includes(a)))] : []);

  /** HyPlug's answer as kept: a valid table (else none: the companion's own) and the actions turned off. */
  function keep(answer) {
    const ok = globalThis.HyplugFind.valid(answer);
    return {version: ok ? ok.version : 0, find: ok ? ok.find : {}, off: offList(answer?.off), at: Date.now()};
  }

  /** The HyPlug tabs to ask, used last first (callshortcuts.js). */
  const pages = async () => (await hyplugTabs().catch(() => [])).slice(0, 3);

  /** Asks HyPlug again when the last answer is older than maxAge (and tells it how the reads went). */
  async function refresh(maxAge = FRESH_MS) {
    await loaded;
    if (saved && Date.now() - (saved.at || 0) < maxAge) return saved;
    if (!asking) {
      asking = (async () => {
        for (const page of await pages()) {
          const answer = await askPage(page.id, {step: 'pageLocations'});
          if (!answer || typeof answer !== 'object' || answer.error || !Number.isInteger(answer.version)) continue;
          saved = keep(answer);
          await chrome.storage.local.set({[KEY]: saved}).catch(() => undefined);
          await tell(page);
          break;
        }
        return saved;
      })().finally(() => { asking = null; });
    }
    return asking;
  }

  /** The page locations to use now: HyPlug's newer ones over the companion's own (linkedinfind.js). */
  const table = () => globalThis.HyplugFind.merged(saved);
  /** Which table a tab was given: the companion's own, or HyPlug's (by its version and when it came). */
  const stamp = () => (saved && saved.version > globalThis.HyplugFind.VERSION ? `v${saved.version}@${saved.at}` : 'builtin');
  const given = new Map(); // tab id -> stamp

  /**
   * Gives a LinkedIn tab the page locations to use, once per tab and table (fresh: linkedinfind.js was just put
   * in, with the companion's own). Nothing to give while HyPlug has none newer.
   */
  async function give(tabId, fresh = false) {
    if (fresh) given.set(tabId, 'builtin');
    const now = stamp();
    if (now === 'builtin' && !given.has(tabId)) given.set(tabId, 'builtin');
    if (given.get(tabId) === now) return;
    await chrome.scripting.executeScript({target: {tabId}, func: function useFind(found) { return !!globalThis.HyplugFind?.use(found); }, args: [table()]});
    given.set(tabId, now);
  }
  chrome.tabs.onRemoved?.addListener(tabId => { given.delete(tabId); });

  /**
   * Whether an owner or admin turned this action off (asked again first when the answer is older than 5 minutes, waited
   * for CLICK_WAIT_MS at most: the ask goes on, and the last answer is used meanwhile).
   */
  async function off(action, maxAge = CLICK_MS) {
    await Promise.race([refresh(maxAge).catch(() => undefined), new Promise(resolve => { setTimeout(resolve, CLICK_WAIT_MS); })]);
    await loaded;
    return !!saved?.off?.includes(action);
  }
  /** Refuses an action turned off, with the line the recruiter sees. */
  async function refuseIfOff(action) {
    if (await off(action)) throw safeError(OFF); // worker.js
  }
  /** The actions turned off, as last answered (asked again hourly). */
  async function offNow() {
    void refresh().catch(() => undefined);
    await loaded;
    return offList(saved?.off);
  }

  /** What a LinkedIn address is read for, by its page. */
  function readOf(url) {
    let path = '';
    try { path = new URL(url).pathname; } catch { return 'page'; }
    if (/^\/in\/[^/]+\/details\/experience\/?$/.test(path)) return 'experience';
    if (/^\/in\/[^/]+\/?$/.test(path)) return 'profile';
    if (/^\/company\/[^/]+\/people\/?$/.test(path)) return 'company_people';
    if (/^\/company\/[^/]+\/about\/?$/.test(path)) return 'company_about';
    if (/^\/search\/results\/people\/?$/.test(path)) return 'people_search';
    if (/^\/search\/results\/companies\/?$/.test(path)) return 'company_search';
    if (/^\/talent\//.test(path)) return 'recruiter';
    return 'page';
  }

  /**
   * The private sample of the page in a tab (pagesample.js, put in now), with the places its read looked for
   * (linkedinfind.js); asked: what HyPlug asked the read for ({company, country, keywords}), kept as {{company}}...
   */
  async function sampleOf(tabId, asked = {}) {
    try {
      await chrome.scripting.executeScript({target: {tabId}, files: ['pagesample.js']});
      const [read] = await chrome.scripting.executeScript({target: {tabId}, args: [asked && typeof asked === 'object' ? asked : {}],
        func: function pageSample(what) { return globalThis.HyplugSample?.sample?.(what, globalThis.HyplugFind?.used?.() || []) || null; }});
      const got = read?.result;
      return got && Array.isArray(got.nodes) && got.nodes.length ? {nodes: got.nodes.slice(0, 1500), keys: Array.isArray(got.keys) ? got.keys.slice(0, 60) : [], cut: got.cut === true} : null;
    } catch { return null; }
  }

  /** Counts one read: worked, or failed (with the page's sample, when there was one). */
  async function note(read, worked, sample = null) {
    if (!READ.test(read)) return;
    await loaded;
    const c = counts.reads[read] || (counts.reads[read] = {worked: 0, failed: 0});
    if (worked) c.worked = Math.min(c.worked + 1, 100000);
    else {
      c.failed = Math.min(c.failed + 1, 100000);
      if (sample && Array.isArray(sample.nodes) && sample.nodes.length) counts.sample = {read, ...sample};
    }
    await chrome.storage.local.set({[COUNTS]: counts}).catch(() => undefined);
    if (!worked && Date.now() - told >= TELL_MS) {
      told = Date.now();
      const [page] = await pages();
      if (page) await tell(page);
    }
  }

  let telling = Promise.resolve();
  /**
   * Tells HyPlug how the reads went since it was last told (counts only); kept to tell again when it does not take them.
   * One at a time: a second (a failure while HyPlug is asked again) waits, so the same counts never reach it twice.
   */
  function tell(page) {
    telling = telling.then(() => tellNow(page)).catch(() => undefined);
    return telling;
  }
  async function tellNow(page) {
    const names = Object.keys(counts.reads).filter(n => counts.reads[n].worked || counts.reads[n].failed).slice(0, 40);
    if (!names.length) return;
    const sample = counts.sample;
    const report = {
      companionVersion: chrome.runtime.getManifest().version,
      reads: names.map(read => ({read, worked: counts.reads[read].worked, failed: counts.reads[read].failed})),
      ...(sample ? {sample} : {}),
    };
    const answer = await askPage(page.id, {step: 'companionReads', report});
    if (!answer?.ok) return;
    for (const r of report.reads) { // only those told are taken off: more may have come meanwhile
      const c = counts.reads[r.read];
      if (!c) continue;
      c.worked = Math.max(0, c.worked - r.worked); c.failed = Math.max(0, c.failed - r.failed);
      if (!c.worked && !c.failed) delete counts.reads[r.read];
    }
    if (counts.sample === sample) counts.sample = null;
    await chrome.storage.local.set({[COUNTS]: counts}).catch(() => undefined);
  }

  // When the worker starts: HyPlug asked (if it has an open tab), so a change there is used at once.
  void loaded.then(() => refresh()).catch(() => undefined);

  globalThis.hyplugPageLocations = {refresh, table, give, off, refuseIfOff, offNow, note, sampleOf, readOf, ACTIONS, OFF,
    counts: () => counts, saved: () => saved};
})();

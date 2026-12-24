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
 * - Healing (1.26.0): an answer with a heal block (HyPlug's fixes for single
 *   places, HyplugFind.validHeal) is kept with it, and the table is built
 *   from it (heal.js). Told to such a HyPlug: rescued and doubted reads, up
 *   to 4 page samples (the newest failed one per read; a rescued or doubted
 *   one a day; a worked one when HyPlug's baseline asks), each with what the
 *   read's places found, and how each fix did. To a HyPlug without one, the
 *   report is as before.
 */
(() => {
  const KEY = globalThis.HyplugFind.KEY; // {version, find, off, at}: HyPlug's last answer
  const COUNTS = 'hyplugReadCounts'; // {reads: {name: {worked, failed, rescued?, doubted?}}, sample: {read, nodes, keys, cut} | null}
  const HEAL_COUNTS = 'hyplugHealCounts'; // {samples: [{read, kind, nodes, keys, cut, found?}], fixes: {fix: {reads: {name: {worked, failed, fellBack}}, dropped?}}}
  const FRESH_MS = 60 * 60 * 1000; // asked again about hourly
  const CLICK_MS = 5 * 60 * 1000; // before a click on an action that may be off
  const CLICK_WAIT_MS = 2000; // how long such a click waits for HyPlug's answer (the bridge gives up only after 5 s a tab)
  const TELL_MS = 2 * 60 * 1000; // after a failure, HyPlug is told at most this often
  const ACTIONS = ['connect', 'add_to_hyplug', 'whatsapp_import', 'linkedin_messages', 'save_job_ad'];
  const OFF = 'Turned off by your HyPlug admin for now.';
  const READ = /^[a-z][a-z_]{1,39}$/;
  const MAX = {samples: 4, sampleBytes: 700 * 1024, fixes: 20, fixReads: 12};
  let saved = null; // the last answer kept
  let counts = {reads: {}, sample: null};
  let healed = {samples: [], fixes: {}};
  let asking = null;
  let told = 0;
  const loaded = chrome.storage.local.get([KEY, COUNTS, HEAL_COUNTS]).then(got => {
    saved = got?.[KEY] && typeof got[KEY] === 'object' ? got[KEY] : null;
    if (got?.[COUNTS]?.reads && typeof got[COUNTS].reads === 'object') counts = {reads: got[COUNTS].reads, sample: got[COUNTS].sample || null};
    const h = got?.[HEAL_COUNTS];
    if (h && Array.isArray(h.samples) && h.fixes && typeof h.fixes === 'object') healed = {samples: h.samples.slice(0, MAX.samples), fixes: h.fixes};
  }).catch(() => undefined);
  const healing = () => Number.isInteger(saved?.heal?.v) && saved.heal.v >= 1;

  const offList = value => (Array.isArray(value) ? [...new Set(value.filter(a => ACTIONS.includes(a)))] : []);

  /** HyPlug's answer as kept: a valid table (else none: the companion's own), its valid heal block, the actions turned off. */
  function keep(answer) {
    const ok = globalThis.HyplugFind.valid(answer);
    const heal = globalThis.HyplugFind.validHeal(answer);
    return {version: ok ? ok.version : 0, find: ok ? ok.find : {}, ...(heal ? {heal} : {}), off: offList(answer?.off), at: Date.now()};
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
          await globalThis.hyplugHeal.table(saved); // for a LinkedIn tab's own scripts too
          await tell(page);
          break;
        }
        return saved;
      })().finally(() => { asking = null; });
    }
    return asking;
  }

  /** The page locations to use now: HyPlug's newer ones and fixes over the companion's own (heal.js). */
  const table = () => globalThis.hyplugHeal.effective(saved).find;
  const given = new Map(); // tab id -> the stamp of the table it was given (heal.js)
  const held = new Set(); // tabs held to the companion's own places (ownOnly)
  const useOwn = tabId => chrome.scripting.executeScript({target: {tabId}, func: function useBuiltin() { return !!globalThis.HyplugFind?.use({builtin: true}); }});

  /**
   * Brings the kept table up to date (a fix left out here since, a trial over), before linkedinfind.js is put into a tab:
   * it reads that table itself.
   */
  async function sync() { await loaded; await globalThis.hyplugHeal.table(saved); }

  /**
   * Gives a LinkedIn tab the page locations to use, once per tab and table (fresh: linkedinfind.js was just put
   * in, with the companion's own). Nothing to give while HyPlug has none newer.
   */
  async function give(tabId, fresh = false) {
    await loaded;
    if (held.has(tabId)) { if (fresh) await useOwn(tabId); return; }
    if (fresh) given.set(tabId, 'builtin');
    const t = await globalThis.hyplugHeal.table(saved);
    if (t.stamp === 'builtin' && !given.has(tabId)) given.set(tabId, 'builtin');
    if (given.get(tabId) === t.stamp) return;
    await chrome.scripting.executeScript({target: {tabId}, func: function useFind(found, heal) { return !!globalThis.HyplugFind?.use(found, heal); },
      args: [t.find, {served: t.served}]});
    given.set(tabId, t.stamp);
  }
  /** Holds a tab to the companion's own places, whatever HyPlug serves (pagefallback.js: a read tried again), until forget. */
  async function ownOnly(tabId) { held.add(tabId); await useOwn(tabId); }
  /** The tab is given HyPlug's table again on its next read. */
  const forget = tabId => { held.delete(tabId); given.set(tabId, 'own'); };
  chrome.tabs.onRemoved?.addListener(tabId => { given.delete(tabId); held.delete(tabId); });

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
  async function sampleOf(tabId, asked = {}, kind = 'failed') {
    await loaded;
    // To a HyPlug that takes them (1.26.0): the About page's labels too, and what the read's places found.
    const heal = healing();
    try {
      await chrome.scripting.executeScript({target: {tabId}, files: ['linkedinwords.js', 'pagesample.js']});
      const [read] = await chrome.scripting.executeScript({target: {tabId}, args: [asked && typeof asked === 'object' ? asked : {}, {words2: heal, found: heal}],
        func: function pageSample(what, how) { return globalThis.HyplugSample?.sample?.(what, globalThis.HyplugFind?.used?.() || [], how) || null; }});
      const got = read?.result;
      if (!got || !Array.isArray(got.nodes) || !got.nodes.length) return null;
      const found = heal && got.found && typeof got.found === 'object' && !Array.isArray(got.found) ? foundOf(got.found) : null;
      return {nodes: got.nodes.slice(0, 1500), keys: Array.isArray(got.keys) ? got.keys.slice(0, 60) : [], cut: got.cut === true,
        ...(heal ? {kind: ['failed', 'rescued', 'worked'].includes(kind) ? kind : 'failed'} : {}), ...(found ? {found} : {})};
    } catch { return null; }
  }
  // What the read's places found, as node indexes: at most 60 places, 40 nodes each.
  function foundOf(raw) {
    const out = {};
    for (const [key, list] of Object.entries(raw).slice(0, 60)) {
      if (!/^[a-z][A-Za-z0-9.]{0,63}$/.test(key) || !Array.isArray(list)) continue;
      const nodes = [...new Set(list.filter(i => Number.isInteger(i) && i >= 0 && i < 1500))].slice(0, 40);
      if (nodes.length) out[key] = nodes;
    }
    return Object.keys(out).length ? out : null;
  }

  /** Whether a read's page sample of this kind is wanted (failed: always; heal.js says for the others). */
  async function wants(read, kind) {
    await loaded;
    if (kind === 'failed') return true;
    return healing() && READ.test(read) && globalThis.hyplugHeal.wants(read, kind, saved);
  }

  /** Whether a read (how its places were found, HyplugFind.take) used a fix HyPlug has not applied, only tried. */
  const trying = took => globalThis.hyplugHeal.tried(took, saved);

  // A sample kept for HyPlug (1.26.0): one per read (a failed one is never replaced by another kind), 4 reads at most.
  function keepSample(read, sample) {
    const waiting = healed.samples.find(s => s.read === read);
    if (waiting?.kind === 'failed' && sample.kind !== 'failed') return;
    const list = [...healed.samples.filter(s => s.read !== read), {read, ...sample}];
    while (list.length > MAX.samples) { // the oldest that is not failed goes first; never a failed one for a newer that is not
      const i = list.findIndex(s => s.kind !== 'failed');
      list.splice(i >= 0 && i < list.length - 1 ? i : sample.kind !== 'failed' ? list.length - 1 : 0, 1);
    }
    healed.samples = list;
  }

  /**
   * Counts one read: worked, or failed (with the page's sample, when there was one). how (1.26.0): rescued (a generic
   * recipe found a place), doubted (its value did not look right), took (how its places were found, HyplugFind.take:
   * each fix it used is counted), result (for those fixes: worked, failed or fellBack; a doubted value counts as failed
   * for a fix it was read with).
   */
  async function note(read, worked, sample = null, how = {}) {
    if (!READ.test(read)) return;
    await loaded;
    const c = counts.reads[read] || (counts.reads[read] = {worked: 0, failed: 0});
    const up = name => { c[name] = Math.min((c[name] || 0) + 1, 100000); };
    const nodes = sample && Array.isArray(sample.nodes) && sample.nodes.length;
    if (worked) {
      up('worked');
      if (how.rescued) up('rescued');
      if (how.doubted) up('doubted');
    } else {
      up('failed');
      if (nodes) counts.sample = {read, nodes: sample.nodes, keys: sample.keys, cut: sample.cut};
    }
    if (nodes && sample.kind) keepSample(read, worked && !how.doubted ? sample : {...sample, kind: 'failed'});
    const result = how.result || (!worked ? 'failed' : how.doubted ? 'doubted' : 'worked');
    const {tell: trialTell} = how.took ? await globalThis.hyplugHeal.outcome(healed, how.took, read, result, saved) : {tell: false};
    await chrome.storage.local.set({[COUNTS]: counts, [HEAL_COUNTS]: healed}).catch(() => undefined);
    if ((!worked || trialTell) && Date.now() - told >= TELL_MS) {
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
    const heal = healing();
    if (!names.length && !(heal && Object.keys(healed.fixes).length)) return;
    const sample = counts.sample;
    const reads = names.map(read => {
      const c = counts.reads[read];
      return {read, worked: c.worked, failed: c.failed, ...(heal && c.rescued ? {rescued: c.rescued} : {}), ...(heal && c.doubted ? {doubted: c.doubted} : {})};
    });
    const samples = heal ? fitted(healed.samples) : [];
    const fixes = heal ? Object.entries(healed.fixes).slice(0, MAX.fixes).map(([fix, f]) => ({fix,
      reads: Object.entries(f.reads || {}).slice(0, MAX.fixReads).map(([read, c]) => ({read, worked: c.worked, failed: c.failed, fellBack: c.fellBack})),
      ...(f.dropped ? {dropped: true} : {})})) : [];
    // To a HyPlug before 1.26.0's heal block: exactly as before (one sample, the newest failed one).
    const report = heal ? {companionVersion: chrome.runtime.getManifest().version, reads, samples, fixes}
      : {companionVersion: chrome.runtime.getManifest().version, reads, ...(sample ? {sample} : {})};
    const answer = await askPage(page.id, {step: 'companionReads', report});
    if (!answer?.ok) return;
    for (const r of report.reads) { // only those told are taken off: more may have come meanwhile
      const c = counts.reads[r.read];
      if (!c) continue;
      for (const name of ['worked', 'failed', 'rescued', 'doubted']) if (r[name] && c[name]) c[name] = Math.max(0, c[name] - r[name]);
      for (const name of ['rescued', 'doubted']) if (name in c && !c[name]) delete c[name];
      if (!c.worked && !c.failed) delete counts.reads[r.read];
    }
    if (counts.sample === sample) counts.sample = null;
    if (heal) {
      healed.samples = healed.samples.filter(s => !samples.includes(s));
      for (const t of fixes) {
        const f = healed.fixes[t.fix];
        if (!f) continue;
        for (const r of t.reads) {
          const c = f.reads?.[r.read];
          if (!c) continue;
          for (const name of ['worked', 'failed', 'fellBack']) c[name] = Math.max(0, (c[name] || 0) - (r[name] || 0));
          if (!c.worked && !c.failed && !c.fellBack) delete f.reads[r.read];
        }
        if (t.dropped) delete f.dropped;
        if (!Object.keys(f.reads || {}).length && !f.dropped) delete healed.fixes[t.fix];
      }
    }
    await chrome.storage.local.set({[COUNTS]: counts, [HEAL_COUNTS]: healed}).catch(() => undefined);
  }
  // The samples to tell, failed ones first, within MAX.sampleBytes (those left out wait for the next time).
  function fitted(list) {
    const order = {failed: 0, rescued: 1, worked: 2};
    const out = [];
    let bytes = 0;
    for (const s of [...list].sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3))) {
      const size = JSON.stringify(s).length;
      if (bytes + size > MAX.sampleBytes) continue;
      out.push(s); bytes += size;
    }
    return out;
  }

  // When the worker starts: HyPlug asked (if it has an open tab), so a change there is used at once.
  void loaded.then(() => refresh()).catch(() => undefined);

  globalThis.hyplugPageLocations = {refresh, table, sync, give, ownOnly, forget, off, refuseIfOff, offNow, note, wants, trying, sampleOf, readOf, ACTIONS, OFF,
    counts: () => counts, healCounts: () => healed, saved: () => saved};
})();

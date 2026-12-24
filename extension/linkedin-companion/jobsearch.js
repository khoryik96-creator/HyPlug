/*
 * LinkedIn jobs for HyPlug's Job leads (1.17.0): Find on LinkedIn, CV
 * Studio's Job leads search (its jobSearchBegin and bound "jobs" run), in
 * HyPlug's style. HyPlug's page drives the run (linkedinJobSearch.ts) and
 * saves only the jobs the recruiter picks; this side opens and reads.
 *
 * - jobSearchTabs: the LinkedIn job searches open in the recruiter's tabs
 *   (their titles), for "Use a search already open".
 * - jobSearchBegin: binds the run to one tab: a new search it builds
 *   (https://www.linkedin.com/jobs/search/?keywords=..&location=..&f_C=..)
 *   and opens in a background tab of the HyPlug tab's window, which it keeps
 *   open afterwards (the recruiter's results, as CV Studio does), or a search
 *   the recruiter already has open (use_open). It never navigates any tab.
 * - jobSearchRead: on that tab only, reads the results (readJobSearch),
 *   scrolls the list (scrollJobSearch) or clicks Next (nextJobSearch), as
 *   reader.js does. Bounded: the pages asked for (1 to 15), 8 scrolls a page,
 *   10 minutes. The search is the one bound while its keywords and filters
 *   are (LinkedIn's tracking and paging parameters aside; a location or sort
 *   LinkedIn fills in as it loads is pinned then): changed, the run stops.
 *   A sign-in, check or restriction page stops it; nothing of a page's text
 *   leaves in an error.
 * - jobSearchEnd: unbinds (the tab stays). A run is the companion's one read
 *   at a time (worker.js `current`): Stop in HyPlug ends it. A run HyPlug
 *   abandoned (its tab reloaded or closed mid-run, so no jobSearchEnd comes)
 *   is ended by expire(): its HyPlug tab gone, no read for IDLE_MS, or past
 *   its 10 minutes; every other read checks it first, so the companion is
 *   never left busy.
 * - jobAdRead: Read ad on a lead: the ad open in one of the recruiter's tabs
 *   (its own page, or shown beside a search), read in place, not opened.
 * The binding is kept in session storage, so a restarted worker keeps its
 * limits (a run never starts over with new ones).
 */
(() => {
  const KEY = 'hyplugJobSearch';
  const RUN_MS = 600000;
  const MAX_PAGES = 15;
  const SCROLLS = 8; // a page
  const READ_POLLS = 24; // an ad's details, 350 ms apart
  const IDLE_MS = 90000; // no read for this long: HyPlug left the run (a reload, say); Chrome slows a hidden tab's timers to one a minute
  let bound = null; // {operation, tabId, hyplugTab, key, started, lastRead, pages, nexts, scrolls, initial, location, loading?}

  const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const day = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const linkedin = value => { try { return new URL(value).origin === 'https://www.linkedin.com'; } catch { return false; } };
  const STOPPED = 'The LinkedIn job search was stopped. The jobs found are kept in HyPlug.';
  const REFRESH = Symbol('refresh');
  // Says what changed, as CV Studio does: the names of LinkedIn's search settings only, never their values.
  const changed = what => `The LinkedIn job search changed (${what}). The jobs found are kept: start again to read more.`;
  const LEFT = 'the tab left LinkedIn Jobs search';
  const READ_FAILED = 'LinkedIn job results could not be read. Refresh the LinkedIn tab and try again. If this repeats, update the companion.';
  const ACCESS = 'LinkedIn needs you to sign in or pass a check. Sort it out in the LinkedIn tab, then start again.';

  /** A LinkedIn job as its plain address (https://www.linkedin.com/jobs/view/<id>), from its page or a search showing it; else ''. */
  function jobURL(value) {
    try {
      const u = new URL(value);
      if (!linkedin(value) || u.username || u.password) return '';
      const view = u.pathname.match(/^\/jobs\/view\/(?:[^/]*-)?([0-9]{1,24})\/?$/);
      const ids = u.searchParams.getAll('currentJobId');
      const id = view ? view[1] : /^\/jobs(?:\/search(?:-results)?|\/collections\/[^/]+)?\/?$/.test(u.pathname) && ids.length === 1 ? ids[0] : '';
      return /^[0-9]{1,24}$/.test(id) ? 'https://www.linkedin.com/jobs/view/' + id : '';
    } catch { return ''; }
  }

  const filter = /^(?:keywords|location|geoId|distance|sortBy|f_[A-Za-z0-9]{1,20})$/;
  const companyIds = v => { const ids = typeof v === 'string' ? v.split(',') : []; return ids.length <= 20 && new Set(ids).size === ids.length && ids.every(id => /^[0-9]{1,24}$/.test(id)) ? ids : []; };
  /** A jobs search by what decides its jobs and their order (keywords, location, filters), or '' if it is not one. */
  function jobSearchKey(value) {
    try {
      if (typeof value !== 'string' || value.length > 2048) return '';
      const url = new URL(value);
      if (!linkedin(value) || url.username || url.password || !/^\/jobs\/search(?:-results)?\/?$/.test(url.pathname)) return '';
      url.pathname = '/jobs/search/'; url.hash = '';
      for (const name of [...new Set(url.searchParams.keys())]) {
        if (!filter.test(name) || url.searchParams.getAll(name).every(v => v === '')) url.searchParams.delete(name);
      }
      if (url.searchParams.getAll('f_C').length === 1) { const ids = companyIds(url.searchParams.get('f_C')); if (ids.length) url.searchParams.set('f_C', ids.sort().join(',')); }
      url.searchParams.sort();
      return url.href;
    } catch { return ''; }
  }
  const accessPage = v => { try { return linkedin(v) && /^\/(?:login|uas\/|checkpoint\/|authwall)/.test(new URL(v).pathname); } catch { return false; } };

  async function persist() { await chrome.storage.session.set({[KEY]: bound}); }
  const restored = (async () => {
    const b = (await chrome.storage.session.get(KEY))[KEY];
    if (b && typeof b.operation === 'string' && Number.isInteger(b.tabId) && jobSearchKey(b.key) === b.key && Number.isFinite(b.started) &&
        Date.now() - b.started < RUN_MS && [b.pages, b.nexts, b.scrolls].every(Number.isInteger) && b.pages >= 1 && b.pages <= MAX_PAGES) {
      bound = {...b, lastRead: Number.isFinite(b.lastRead) ? b.lastRead : b.started};
      if (!current) current = {operation: b.operation, cancelled: false, jobs: true}; // worker.js: still the one read
    } else await chrome.storage.session.remove(KEY);
  })().catch(() => { bound = null; });

  async function unbind() {
    if (current?.jobs && current.operation === bound?.operation) current = null;
    bound = null;
    await persist().catch(() => {});
  }

  /** Ends a run HyPlug no longer drives: its HyPlug tab closed, no read for IDLE_MS (HyPlug reloaded), or past its 10 minutes. */
  async function expire() {
    await restored;
    if (!bound) return;
    const now = Date.now();
    const gone = Number.isInteger(bound.hyplugTab) && !(await chrome.tabs.get(bound.hyplugTab).catch(() => null));
    if (gone || now - bound.started > RUN_MS || now - bound.lastRead > IDLE_MS) { await stillLoading(); await unbind(); }
  }

  /**
   * A list LinkedIn still showed as loading when its run ended counts as one failed read, with its page's sample (1.26.0:
   * a loading list on its own is no read yet, worked or failed).
   */
  async function stillLoading() {
    if (!bound?.loading) return;
    const {tabId, loading: took} = bound;
    bound.loading = null;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    await failedRead('job_search', tab ? tabId : null, took).catch(() => undefined);
  }
  /** Counts a failed read, with its page's sample and how it found its places (readtab.js; took: when already asked). */
  async function failedRead(kind, tabId, took = null) {
    const pages = globalThis.hyplugPageLocations;
    const how = took || (tabId === null ? null : await globalThis.hyplugReadTab.takeFind(tabId));
    await pages.note(kind, false, tabId === null ? null : await pages.sampleOf(tabId), how ? {took: how} : {});
  }

  /** The bound run, still going: its operation, not stopped, within its 10 minutes. */
  async function live(operation) {
    await restored;
    if (!bound || bound.operation !== operation) throw safeError('The LinkedIn job search has ended. Start it again from HyPlug.');
    if (current?.operation === operation && current.cancelled) { await unbind(); throw safeError(STOPPED); }
    if (Date.now() - bound.started > RUN_MS) { await unbind(); throw safeError('The LinkedIn job search ran for 10 minutes and stopped. The jobs found are kept.'); }
  }

  async function boundTab() {
    const tab = await chrome.tabs.get(bound.tabId).catch(() => null);
    if (!tab) { await unbind(); throw safeError('The LinkedIn job search tab was closed. The jobs found are kept.'); }
    if (accessPage(tab.url) || accessPage(tab.pendingUrl)) { await unbind(); throw safeError(ACCESS); }
    return tab;
  }

  // What a search means, for telling a real change from LinkedIn tidying its
  // address: the keywords whatever their case and spacing, the filters and the
  // sort. Its place (location, geoId, distance) LinkedIn fills in and rewrites
  // as the page loads, so it is checked once, on the page, when the search opens.
  const words = v => (v || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}#+.&]+/gu, ' ').trim();
  function meaning(key) {
    const url = new URL(key);
    for (const name of ['location', 'geoId', 'distance']) url.searchParams.delete(name);
    if (url.searchParams.has('keywords')) url.searchParams.set('keywords', words(url.searchParams.get('keywords')));
    url.searchParams.sort();
    return url.href;
  }
  const sameSearch = (value, key) => { const k = jobSearchKey(value); return !!k && meaning(k) === meaning(key); };
  /** Which of LinkedIn's search settings differ between two searches (names only), e.g. "keywords, sortBy". */
  function differs(a, b) {
    const x = new URL(meaning(a)), y = new URL(meaning(b));
    const names = [...new Set([...x.searchParams.keys(), ...y.searchParams.keys()])]
      .filter(n => JSON.stringify(x.searchParams.getAll(n)) !== JSON.stringify(y.searchParams.getAll(n))).sort();
    return names.length ? names.join(', ') : 'its address';
  }

  async function same(tab) {
    for (const value of [tab.url, tab.pendingUrl]) {
      if (value === tab.pendingUrl && !value) continue;
      if (sameSearch(value, bound.key)) continue;
      const key = jobSearchKey(value), what = key ? differs(bound.key, key) : LEFT; // before unbind: it clears bound
      await unbind();
      throw safeError(changed(what));
    }
  }

  /** The page's reader, run with values; its own errors come back as a kind (no page text). */
  // LinkedIn redrawing the list mid-read (the script could not run, or the page broke under it) is read again,
  // twice at most (1.187.0); each read is counted for HyPlug, worked or failed (pagelocations.js).
  // A list that broke or does not look right with HyPlug's fixes is read again with the companion's own (1.26.0, readtab.js).
  async function run(tabId, method, values) {
    const reads = globalThis.hyplugReadTab, list = method === 'readJobSearch';
    for (let tries = 0; ; tries++) {
      let out;
      try { out = await runOnce(tabId, method, values); } catch (e) {
        if (e?.redrawn && tries < 2) { await pause(300); continue; }
        if (e?.redrawn) await failedRead('job_search', tabId);
        throw e;
      }
      if (out === LAYOUT && tries < 2) { await pause(300); continue; }
      const took = list ? await reads.takeFind(tabId) : null; // how this read found its places, on its own
      // A list still loading is counted once the run ends still so (stillLoading); the jobs read are checked (readtab.js).
      if (bound) bound.loading = list && out?.loading === true ? took : null;
      if (list && (out === LAYOUT || out?.loading === true)) {
        const other = await otherWay(tabId, out, took); // the second way (secondway.js, 1.27.0)
        if (other) return other;
      }
      if (out === LAYOUT || (list && Array.isArray(out?.jobs) && out.loading !== true)) {
        if (out !== LAYOUT) {
          const good = await reads.agreedRead(null, tabId, 'job_search', SEARCH, out, took,
            async () => { const v = await runOnce(tabId, method, values); return Array.isArray(v?.jobs) && v.loading !== true ? v : null; });
          if (good.value) { second = null; if (bound) bound.good = true; return good.value; }
        }
        const again = list ? await reads.fellBack(null, tabId, 'job_search', id => runOnce(id, method, values), took) : null;
        if (again) return again;
        await failedRead('job_search', tabId, took);
        throw safeError(READ_FAILED);
      }
      return out; // its place shown, a scroll, the next page: steps of the search, not reads of its list
    }
  }
  const SEARCH = {read: 'job_search', args: {}};
  let second = null; // the second way's looks at one page of a run: {tabId, url, rescuer}
  /**
   * The list as the second way reads it, once today's reader gave nothing for a fair wait (HyPlug asks every half second;
   * a list it cannot read at all is waited for here; twice as long in a run whose lists today's reader read). Only what is drawn: the companion scrolls and turns pages by
   * today's reader alone, so there is no next page.
   */
  async function otherWay(tabId, out, took) {
    const ways = globalThis.hyplugSecondWay, {url} = await chrome.tabs.get(tabId).catch(() => ({}));
    if (second?.tabId !== tabId || second.url !== url) second = {tabId, url, rescuer: ways.rescuer('job_search', SEARCH, bound?.good ? ways.FAIR * 2 : ways.FAIR)};
    for (let n = 0; n < (out === LAYOUT ? ways.FAIR + ways.SAME : 1); n++) {
      if (n) await pause(500);
      if (current?.cancelled) return null;
      const value = await second.rescuer.look(tabId, out);
      if (!value) continue;
      if (bound) bound.loading = null;
      await globalThis.hyplugReadTab.secondRead(null, tabId, 'job_search', took);
      return {...value, hasNext: false, atBottom: true};
    }
    return null;
  }
  const LAYOUT = Symbol('layout'); // the read broke under a page not as expected

  async function runOnce(tabId, method, values) {
    const out = await inject(tabId, (name, args) => { // worker.js: the reader once, then this
      try { return {value: globalThis.SourcerReader[name](...args)}; } catch (e) {
        const m = String(e?.message || '');
        // "changed before scrolling/paging": LinkedIn loaded more cards since the last read,
        // the same search; HyPlug reads again and retries (as CV Studio does), the run goes on.
        return {failed: /sign in|verification|restrict|unusual activity|too many requests|reached/i.test(m) ? 'access'
          : /changed before (?:scrolling|paging)/i.test(m) ? 'refresh' : /changed/i.test(m) ? 'changed' : 'layout'};
      }
    }, [method, values], READ_FAILED);
    if (out?.failed === 'access') { await unbind(); throw safeError(ACCESS); }
    if (out?.failed === 'changed') { await unbind(); throw safeError(changed('on the page')); }
    if (out?.failed === 'refresh') return REFRESH;
    if (out?.failed === 'layout') return LAYOUT;
    if (!out || out.failed) throw safeError(READ_FAILED);
    return out.value;
  }

  /** The first complete load of a new search: LinkedIn's own location and sort are pinned, any other change stops it. */
  async function settle(tab) {
    const actual = jobSearchKey(tab.url);
    if (!actual) { await unbind(); throw safeError(changed(LEFT)); }
    if (tab.pendingUrl && jobSearchKey(tab.pendingUrl) !== actual) return false;
    const asked = new URL(bound.key), got = new URL(actual);
    for (const name of ['location', 'sortBy']) asked.searchParams.delete(name);
    for (const name of ['location', 'geoId', 'distance', 'sortBy']) got.searchParams.delete(name);
    if (!asked.searchParams.has('keywords')) got.searchParams.delete('keywords'); // a company's jobs: LinkedIn may fill keywords in
    // LinkedIn may tidy the keywords as the search opens ("sap mANAGER" as "sap manager",
    // or with words of its own added): every word typed must still be there.
    const typed = words(asked.searchParams.get('keywords')).split(' ').filter(Boolean);
    const shownWords = new Set(words(got.searchParams.get('keywords')).split(' '));
    if (typed.length && typed.every(w => shownWords.has(w))) { asked.searchParams.delete('keywords'); got.searchParams.delete('keywords'); }
    if (meaning(asked.href) !== meaning(got.href)) { await unbind(); throw safeError(changed(differs(asked.href, got.href))); }
    const context = await run(tab.id, 'jobSearchContext', []);
    if (typeof context?.location !== 'string') throw safeError(READ_FAILED);
    if (bound.location) {
      if (!context.location) return false; // still drawing its location box
      const norm = v => v.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      const shown = norm(context.location), typed = norm(bound.location);
      // LinkedIn may spell the place out: "Kuala Lumpur" shows as "Kuala Lumpur, Federal Territory of Kuala Lumpur, Malaysia".
      if (shown !== typed && !shown.startsWith(typed + ',')) {
        const wanted = bound.location;
        await unbind();
        throw safeError(`LinkedIn is showing jobs in ${clip(context.location, 80)}, not ${wanted}. Set the location on LinkedIn, then use the search already open.`);
      }
    }
    Object.assign(bound, {key: actual, initial: false, location: ''});
    await persist();
    return true;
  }

  /** One result as HyPlug takes it, or null: an unexpected one is left out. */
  function row(r) {
    const url = r && jobURL(r.url);
    const company = clip(r?.company, 200), role = clip(r?.role, 240);
    if (!url || url !== r.url || !company || !role) return null;
    const page = typeof r.company_url === 'string' ? companyPage(r.company_url) : ''; // companyreads.js
    return {url, company, ...(page ? {company_url: page} : {}), role, location: clip(r.location, 240), date_posted: day(r.date_posted),
      date_posted_estimate: day(r.date_posted_estimate), summary: clip(r.description, 2000)};
  }

  async function begin(args, sender) {
    await restored;
    if (!operationRe.test(args.operation_id || '')) throw safeError('Start the search from HyPlug.');
    if (!Number.isInteger(args.max_pages) || args.max_pages < 1 || args.max_pages > MAX_PAGES) throw safeError(`Choose 1 to ${MAX_PAGES} pages.`);
    if (bound?.operation === args.operation_id) return {tab_id: bound.tabId}; // asked again: the same run, its limits kept
    await expire();
    if (current) throw safeError('The companion is busy with another read. Wait for it, or stop it.');
    let url = '', tab = null;
    if (args.use_open) {
      tab = Number.isInteger(args.source_tab_id) ? await chrome.tabs.get(args.source_tab_id).catch(() => null) : null;
      if (!tab || !jobSearchKey(tab.url)) throw safeError('Choose a LinkedIn job search open in a tab (refresh the list).');
    } else {
      const company = args.company_id === undefined ? '' : args.company_id;
      const bad = v => typeof v !== 'string' || /[\x00-\x1f]/.test(v);
      if (company !== '' && (typeof company !== 'string' || !/^[0-9]{1,24}$/.test(company))) throw safeError('Choose a company with a LinkedIn page.');
      if (bad(args.query) || bad(args.location) || args.query.length > 240 || args.location.length > 160 || (!args.query.trim() && !company)) {
        throw safeError('Type the job keywords (and a location, if you like).');
      }
      const target = new URL('https://www.linkedin.com/jobs/search/');
      if (args.query.trim()) target.searchParams.set('keywords', args.query.trim());
      if (company) target.searchParams.set('f_C', company);
      if (args.location.trim()) target.searchParams.set('location', args.location.trim());
      url = target.href;
      if (!jobSearchKey(url)) throw safeError('Shorten the job keywords or location.');
    }
    const op = {operation: args.operation_id, cancelled: false, jobs: true};
    current = op; // worker.js: the one read at a time
    try {
      if (!tab) {
        tab = await chrome.tabs.create({url, active: false, windowId: sender.tab.windowId, openerTabId: sender.tab.id});
        await group(tab.id, sender.tab.id); // worker.js: in HyPlug's tab group, for looks
      }
      bound = {operation: op.operation, tabId: tab.id, hyplugTab: sender.tab.id, key: jobSearchKey(url || tab.url), started: Date.now(), lastRead: Date.now(), pages: args.max_pages,
        nexts: 0, scrolls: 0, initial: !args.use_open, location: args.use_open ? '' : args.location.trim()};
      await persist();
      return {tab_id: tab.id};
    } catch (e) {
      if (current === op) current = null;
      bound = null;
      throw e;
    }
  }

  async function read(args) {
    await live(args.operation_id);
    bound.lastRead = Date.now(); // HyPlug still drives the run (expire)
    const method = args.method;
    if (args.tab_id !== bound.tabId || !['readJobSearch', 'scrollJobSearch', 'nextJobSearch'].includes(method) ||
        (method !== 'readJobSearch' && (typeof args.signature !== 'string' || !args.signature || args.signature.length > 4096))) {
      throw safeError('The companion does not read this. Start the search again from HyPlug.');
    }
    let tab = await boundTab();
    if (bound.initial) {
      if (tab.status !== 'complete' || !(await settle(tab))) return {loading: true};
      tab = await boundTab();
    }
    if (tab.status === 'loading' && (!tab.url || tab.url === 'about:blank') && sameSearch(tab.pendingUrl, bound.key)) return {loading: true};
    await same(tab);
    if (tab.status !== 'complete') return {loading: true};
    if (method === 'nextJobSearch') {
      if (bound.nexts + 1 >= bound.pages) throw safeError('All the pages asked for were read.');
      bound.nexts++; await persist();
    }
    if (method === 'scrollJobSearch') {
      if (bound.scrolls >= bound.pages * SCROLLS) throw safeError('The LinkedIn list was scrolled as far as allowed for these pages.');
      bound.scrolls++; await persist();
    }
    const value = await run(tab.id, method, method === 'readJobSearch' ? [] : [args.signature]);
    await live(args.operation_id);
    await same(await boundTab());
    if (value === REFRESH) { // nothing moved: it does not count against the pages or scrolls asked for
      if (method === 'nextJobSearch') bound.nexts--; else bound.scrolls--;
      await persist();
      return {refresh: true};
    }
    if (method !== 'readJobSearch') {
      if (typeof value !== 'boolean') throw safeError(READ_FAILED);
      return value;
    }
    if (!value || (!Array.isArray(value.jobs) && value.loading !== true) || (value.jobs?.length ?? 0) > 40) throw safeError(READ_FAILED);
    const jobs = (value.jobs || []).map(row).filter(Boolean);
    return {jobs, page: Number.isInteger(value.page) && value.page > 0 && value.page <= 10000 ? value.page : 0, signature: jobs.length ? clip(value.signature, 4096) : '',
      empty: value.empty === true, loading: value.loading === true, has_next: value.hasNext === true, at_bottom: value.atBottom !== false};
  }

  async function end(args) {
    await restored;
    if (bound && bound.operation === args.operation_id) { await stillLoading(); await unbind(); }
    return true;
  }

  async function tabs() {
    const open = await chrome.tabs.query({url: ['https://www.linkedin.com/*']});
    return open.filter(t => jobSearchKey(t.url)).slice(0, 20)
      .map(t => ({id: t.id, title: clip(t.title, 160) || 'LinkedIn job search', search: clip(new URL(t.url).searchParams.get('keywords') || '', 240),
        location: clip(new URL(t.url).searchParams.get('location') || '', 160)}));
  }

  /** An ad's details as read: {url, company, company_url, role, location, date_posted, date_posted_estimate, description, truncated}. */
  function ad(r, url) {
    const base = row(r);
    if (!base || base.url !== url) return null;
    const description = typeof r.description === 'string' ? r.description.replace(/\r\n?/g, '\n').trim().slice(0, 20000) : '';
    const {summary, ...rest} = base;
    return {...rest, description, truncated: r.description_truncated === true};
  }

  /** Reads the job ad shown in tab tabId (its own page, or beside a search), polling while LinkedIn draws it. */
  async function readAd(tabId, url, stillShown) {
    const pages = globalThis.hyplugPageLocations, reads = globalThis.hyplugReadTab;
    const pick = () => inject(tabId, expected => {
      try { return {value: globalThis.SourcerReader.readJobPick(expected)}; } catch (e) {
        const m = String(e?.message || '');
        return /sign in|verification|restrict|unusual activity/i.test(m) ? {failed: 'access'} : {loading: true};
      }
    }, [url], 'The LinkedIn job ad could not be read. Refresh it and try again.');
    // The ad read again with the companion's own places, when it was read with HyPlug's fixes (readtab.js): with its text.
    const again = took => reads.fellBack(null, tabId, 'job_ad', async () => {
      const out = await pick(), got = whole(out);
      return got?.description ? got : {loading: true};
    }, took);
    const spec = {read: 'job_ad', args: {url}}, second = globalThis.hyplugSecondWay.rescuer('job_ad', spec);
    const whole = out => (out?.value && out.value.from_card !== true ? ad(out.value, url) : null);
    let redraws = 0, took = null;
    for (let poll = 0; poll < READ_POLLS; poll++) {
      if (!(await stillShown())) throw safeError('The LinkedIn tab moved to another job. Nothing was saved; try again.');
      let out;
      try { out = await pick(); } catch (e) { // LinkedIn redrew the ad as it was read: read again, twice at most (1.187.0)
        if (!e?.redrawn || redraws++ >= 2) { await failedRead('job_ad', tabId); throw e; }
        await pause(350);
        continue;
      }
      if (out?.failed) throw safeError(ACCESS);
      took = await reads.takeFind(tabId); // how this poll found its places, on its own
      const read = out?.value ? ad(out.value, url) : null;
      // Only the results card (reader.js readJobPick: the ad beside it not drawn yet): its summary is never the ad's text.
      const card = out?.value?.from_card === true;
      if (read && !card && (read.description || poll >= 8)) { // the text can draw after the title
        const held = await reads.agreedRead(null, tabId, 'job_ad', spec, read, took, () => pick().then(whole, () => null));
        if (!(await stillShown())) throw safeError('The LinkedIn tab moved to another job. Nothing was saved; try again.');
        const good = held.neither ? null : held.value || await again(took);
        if (good) return good;
        await failedRead('job_ad', tabId, took);
        throw safeError(held.neither ? globalThis.hyplugSecondWay.DISAGREE : 'LinkedIn showed this job ad in a way the companion could not read for sure. Nothing was saved; try again.');
      }
      const other = ad(await second.look(tabId, out?.value), url); // nothing but a card, or no ad: the second way
      if (other?.description) { await reads.secondRead(null, tabId, 'job_ad', took); return other; }
      // Only the card, never the ad (1.26.0): worked, and doubted, with the page's sample (once a day), so HyPlug hears of it.
      if (read && card && poll === READ_POLLS - 1) {
        const full = await again(took);
        if (full) return full;
        const sample = (await pages.wants('job_ad', 'doubted')) ? await pages.sampleOf(tabId, {}, 'failed') : null;
        // The ad itself was not found: whatever fix was in use for it did not help.
        await pages.note('job_ad', true, sample, {took, doubted: true, result: 'failed'});
        return {...read, description: '', truncated: false, from_card: true};
      }
      await pause(350);
    }
    const last = await again(took || {served: false});
    if (last) return last;
    await failedRead('job_ad', tabId, took);
    throw safeError('LinkedIn did not finish showing this job ad. Wait for it to load, then try again.');
  }

  async function readOpen(args) {
    const url = jobURL(args.url || '');
    if (!url || url !== args.url) throw safeError('This lead is not a LinkedIn job ad.');
    await expire();
    if (current) throw safeError('The companion is busy with another read. Wait for it, or stop it.');
    const open = (await chrome.tabs.query({url: ['https://www.linkedin.com/*']})).find(t => jobURL(t.url) === url && t.status === 'complete');
    if (!open) throw safeError('Open the ad on LinkedIn in a tab first, then Read ad again.');
    const op = {operation: 'read-' + url, cancelled: false};
    current = op;
    try {
      return await readAd(open.id, url, async () => jobURL((await chrome.tabs.get(open.id).catch(() => ({}))).url) === url);
    } finally { if (current === op) current = null; }
  }

  async function handle(action, args, sender) {
    if (action === 'jobSearchTabs') return tabs();
    if (action === 'jobSearchBegin') return begin(args, sender);
    if (action === 'jobSearchRead') return read(args);
    if (action === 'jobSearchEnd') return end(args);
    return readOpen(args);
  }

  // The search's tab closed, or the HyPlug tab driving it: the run ends.
  chrome.tabs.onRemoved.addListener(tabId => { void restored.then(() => (bound && [bound.tabId, bound.hyplugTab].includes(tabId) ? unbind() : undefined)); });

  globalThis.hyplugJobs = {handle, actions: ['jobSearchTabs', 'jobSearchBegin', 'jobSearchRead', 'jobSearchEnd', 'jobAdRead'], jobURL, jobSearchKey, readAd, expire, busy: () => !!bound};
})();

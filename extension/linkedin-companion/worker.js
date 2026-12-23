/*
 * HyPlug LinkedIn companion: in the recruiter's own browser, reads from a
 * contact's LinkedIn profile the dates of their time at one company, from
 * a company's About page its name, industry, size and website, and pages of
 * a people search at a company (Find HR), the companies a companies search
 * shows for a name (Find HR for a lead), a person's name and current
 * roles (a new contact), and a person's profile as LinkedIn's own PDF (a new
 * candidate: More > Save to PDF, as the recruiter would), for the
 * HyPlug address the recruiter connected (and no other site). Adapted
 * from CV Studio's LinkedIn companion (its employment check); reader.js is
 * CV Studio's reader (HyPlug's few changes in it are marked).
 *
 * - One read at a time. Each opens LinkedIn in a new background tab that the
 *   companion owns, and closes it afterwards, unless the recruiter looked at
 *   it (then it is theirs and stays open). It never touches other tabs.
 * - Like CV Studio, it puts the HyPlug tab that asked and the tabs it
 *   opens in one "HyPlug" tab group (in that window). Grouping is only
 *   for looks: it gives no authority, and a check never fails because of it.
 * - Bounded: up to 100 half-second polls per read, 8 scrolls, 40 reads of
 *   the page; it stops at a sign-in, check or restriction page.
 * - The identity of the profile and the company is checked before and after
 *   reading; a name or job title alone is never evidence.
 * - No AI, no LinkedIn messages, nothing sent anywhere but back to the page.
 *   The one thing it does on LinkedIn for the recruiter: Connect + note
 *   (connect/, 1.16.0), on their click, in their own tab, within their limits.
 *   A profile's PDF is taken before it reaches the Downloads folder and goes
 *   only to the HyPlug page that asked for it.
 * - Two keyboard shortcuts start or end recording a call in HyPlug: the call's
 *   tab (WhatsApp Web) or the screen's sound (the WhatsApp app); see
 *   callshortcuts.js. The HyPlug page records; the companion only hands it
 *   the sound the recruiter chose.
 * - It opens beside the page, in Chrome's side panel (sidepanel.js, 1.14.0),
 *   which it answers only from its own panel.html; there, Add to HyPlug
 *   saves the profile in front as LinkedIn's PDF and hands it to the open
 *   HyPlug tab, which imports it as a candidate (1.15.0).
 * - LinkedIn jobs (1.17.0): Find on LinkedIn in HyPlug's Job leads reads a
 *   LinkedIn job search page by page (jobsearch.js: a new search in a
 *   background tab it keeps open, or one already open; bounded to the pages
 *   asked for, 8 scrolls a page, 10 minutes; stopped if the search changes),
 *   and Save this job ad in the side panel saves the ad in front as a lead
 *   (sidepaneljob.js). HyPlug saves only the jobs the recruiter picks.
 */
const ORIGINS_KEY = 'hiringplugOrigins';
const TABS_KEY = 'hiringplugTabs';
const owned = new Map();  // tab id -> the LinkedIn address it was opened at (ours to close)
const viewed = new Map(); // tabs the recruiter looked at: still readable, never closed by us
let current = null;       // the read in progress: {operation, cancelled}

const operationRe = /^(?:[a-z]{2,8}_[0-9a-hjkmnp-tv-z]{26}|[a-f0-9]{32})$/;
const profileRe = /^https:\/\/www\.linkedin\.com\/in\/[A-Za-z0-9_%~-]+$/;
const companyRe = /^https:\/\/www\.linkedin\.com\/company\/(?:[A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+\/$/;

/**
 * A company's LinkedIn page as the companion opens it (https://www.linkedin.com/company/<name>/), however HyPlug
 * saved it: no last slash, a country's own LinkedIn (my.linkedin.com), an /about/ or /people/ after it, a ?trk=, a
 * character written encoded (%C2%AE) or not (1.20.1); "" when it is no company page.
 */
function companyPageOf(raw) {
  try {
    const s = String(raw || '').trim();
    const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s);
    const m = /^\/company\/((?:[A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+)(?:\/.*)?$/.exec(new URL(u.href).pathname);
    return /(^|\.)linkedin\.com$/i.test(u.hostname) && m ? `https://www.linkedin.com/company/${m[1]}/` : '';
  } catch { return ''; }
}
const dateRe = /^(?:(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?)?$/;

function safeError(message) { const e = Error(message); e.hiringplugSafe = true; return e; }
function publicError(e) {
  return {error: e?.hiringplugSafe ? e.message : 'The companion stopped. Check the LinkedIn tab, or reload the companion on the browser Extensions page.'};
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// Find HR's reads answer within their time (companion 1.24.0), even when a LinkedIn tab or a step in Chrome never
// finishes: the read is stopped, its message says so, and the companion is free for the next one. Under HyPlug's own
// wait for an answer (90 seconds), so the message is the companion's, never a silent page.
// The time is measured on the clock, looked at every second, so a timer Chrome runs early or late changes nothing.
// noNumber: how long a People page with its members card drawn must go on showing no number before companyId says so.
const DEADLINES = {companyId: 80000, peoplePage: 80000, noNumber: 15000};
function withDeadline(op, ms, work) {
  if (!ms) return work;
  const start = Date.now();
  let timer;
  const late = new Promise((resolve, reject) => {
    const check = () => {
      if (Date.now() - start < ms) { timer = setTimeout(check, Math.min(ms, 1000)); return; }
      op.cancelled = true;
      // Its tab is closed now (unless the recruiter looked at it), not when a step Chrome never finishes returns.
      for (const id of op.tabs || []) if (owned.has(id)) void closeOwned(id, owned.get(id)).then(persist, () => undefined);
      reject(safeError(`LinkedIn did not answer within ${String(Math.round(ms / 1000))} seconds. Check the LinkedIn tab (are you signed in, did the page load?), then try again.`));
    };
    timer = setTimeout(check, Math.min(ms, 1000));
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function connectedOrigins() {
  const saved = (await chrome.storage.local.get(ORIGINS_KEY))[ORIGINS_KEY];
  return Array.isArray(saved) ? saved.filter(o => typeof o === 'string') : [];
}

async function persist() {
  await chrome.storage.session.set({[TABS_KEY]: {owned: [...owned], viewed: [...viewed]}});
}

// After the service worker was stopped mid-read, its tabs are closed (unless
// looked at): a read never resumes on its own.
const ready = (async () => {
  const saved = (await chrome.storage.session.get(TABS_KEY))[TABS_KEY];
  for (const [id, url] of Array.isArray(saved?.owned) ? saved.owned : []) {
    if (Number.isInteger(id) && typeof url === 'string') owned.set(id, url);
  }
  for (const [id, url] of [...owned]) await closeOwned(id, url);
  await persist();
})().catch(() => { owned.clear(); viewed.clear(); });

// A people or companies search is the same while its filters and page are
// (LinkedIn adds tracking options such as origin to the address as it loads).
function searchKey(value) {
  try {
    const url = new URL(value);
    if (url.origin !== 'https://www.linkedin.com' || !/^\/search\/results\/(?:people|companies)$/.test(url.pathname.replace(/\/$/, ''))) return '';
    for (const name of ['origin', 'lipi', 'trk', 'sid', 'skipRedirect', 'spellCorrectionEnabled', 'prioritizeMessage']) url.searchParams.delete(name);
    url.searchParams.sort(); url.hash = '';
    return url.pathname.replace(/\/$/, '') + '?' + url.searchParams.toString();
  } catch { return ''; }
}

// A company's page (/company/<name>/people/, …): its name and which of its pages, whatever options or tracking
// LinkedIn adds to the address as it loads (?viewAsMember=true, #…) (companion 1.23.2).
function companyKey(value) {
  try {
    const url = new URL(value);
    const m = /^\/company\/([^/]+)(\/.*)?$/.exec(url.pathname);
    if (url.origin !== 'https://www.linkedin.com' || !m) return null;
    const page = (m[2] || '/').replace(/\/?$/, '/');
    return {name: decodeURIComponent(m[1]).toLowerCase(), page: page.toLowerCase(), as: m[1], asPage: page}; // as: written as LinkedIn has it
  } catch { return null; }
}

function samePage(value, expected) {
  if (typeof value !== 'string') return false;
  if (searchKey(expected)) return searchKey(value) === searchKey(expected);
  const company = companyKey(expected);
  if (company) {
    const now = companyKey(value);
    return !!now && now.name === company.name && now.page === company.page;
  }
  return !/[?#]/.test(value) && value.replace(/\/$/, '') === expected.replace(/\/$/, '');
}

// LinkedIn sending a company's page we opened, before anyone looked at it, to the same page under the company's
// own name (a page saved as /company/12345/, or under an old name): kept as the page it is now (companion 1.23.2).
function movedCompany(id, tab) {
  const asked = companyKey(owned.get(id) || '');
  const now = companyKey(tab?.pendingUrl || tab?.url || '');
  if (!owned.has(id) || !asked || !now || now.page !== asked.page || now.name === asked.name) return false;
  owned.set(id, `https://www.linkedin.com/company/${now.as}${now.asPage}`);
  return true;
}

// The company a tab we opened shows now (as LinkedIn names it), for a reader to check the page against.
function companyOfTab(id, fallback) {
  const now = companyKey(owned.get(id) || viewed.get(id) || '');
  return now ? `https://www.linkedin.com/company/${now.as}/` : fallback;
}

// The tab, if it is still on the page it was opened at; looking at it makes it the recruiter's.
async function ownedTab(id) {
  const tab = await chrome.tabs.get(id).catch(() => null);
  if (movedCompany(id, tab)) await persist();
  const expected = owned.get(id) || viewed.get(id);
  const loading = tab?.status === 'loading' && samePage(tab.pendingUrl, expected);
  if (!expected || !tab || (!samePage(tab.url, expected) && !loading) || (tab.pendingUrl && !samePage(tab.pendingUrl, expected))) {
    owned.delete(id); viewed.delete(id); await persist();
    throw safeError('The LinkedIn tab was changed or closed. Nothing was saved; check again.');
  }
  if (tab.active && owned.has(id)) { viewed.set(id, owned.get(id)); owned.delete(id); await persist(); }
  return tab;
}

async function closeOwned(id, expected) {
  try {
    const tab = await chrome.tabs.get(id);
    if (owned.get(id) === expected && !tab.active && (samePage(tab.url, expected) || samePage(tab.pendingUrl, expected))) await chrome.tabs.remove(id);
  } catch { /* closed already */ }
  if (owned.get(id) === expected) owned.delete(id);
  if (viewed.get(id) === expected) viewed.delete(id);
}

chrome.tabs.onActivated.addListener(({tabId}) => {
  void ready.then(async () => { if (owned.has(tabId)) { viewed.set(tabId, owned.get(tabId)); owned.delete(tabId); await persist(); } });
});
chrome.tabs.onRemoved.addListener(tabId => {
  void ready.then(async () => { if (owned.delete(tabId) || viewed.delete(tabId)) await persist(); });
});

// A script that could not be run in the tab (LinkedIn redrawing or moving the page meanwhile): read again (withTab).
function redrawnError(message) { const e = safeError(message); e.redrawn = true; return e; }

/**
 * Puts a LinkedIn reader into a tab once per page (it stays until the page changes), after FIND (linkedinfind.js,
 * where things are on the page; 1.187.0), gives it the page locations to use (HyPlug's newer ones, pagelocations.js),
 * then runs the read.
 */
async function injectReader(tabId, file, present, func, args, message) {
  try {
    const [there] = await chrome.scripting.executeScript({target: {tabId}, func: present});
    if (!there?.result) await chrome.scripting.executeScript({target: {tabId}, files: ['linkedinfind.js', file]});
    await globalThis.hyplugPageLocations.give(tabId, !there?.result);
    const [read] = await chrome.scripting.executeScript({target: {tabId}, func, args});
    return read?.result;
  } catch { throw redrawnError(message); }
}

async function inject(tabId, func, args, message) {
  return injectReader(tabId, 'reader.js', () => !!globalThis.SourcerReader && !!globalThis.HyplugFind, func, args, message);
}

// Puts a tab we opened in the asking HyPlug tab's group (or a new
// "HyPlug" group with it), in the same window only.
async function group(tabId, sourceId) {
  if (typeof chrome.tabs.group !== 'function' || typeof chrome.tabGroups?.update !== 'function') return;
  try {
    const tab = await chrome.tabs.get(tabId);
    let anchor = null;
    try { anchor = await chrome.tabs.get(sourceId); } catch { /* the HyPlug tab was closed */ }
    if (anchor && anchor.windowId !== tab.windowId) anchor = null;
    if (anchor && Number.isInteger(anchor.groupId) && anchor.groupId >= 0) {
      if (tab.groupId !== anchor.groupId) await chrome.tabs.group({tabIds: [tabId], groupId: anchor.groupId});
      return;
    }
    const groupId = await chrome.tabs.group({tabIds: anchor ? [anchor.id, tabId] : [tabId], createProperties: {windowId: tab.windowId}});
    await chrome.tabGroups.update(groupId, {title: 'HyPlug', color: 'purple'});
  } catch { /* only for looks */ }
}

// Opens url in a background tab of ours and polls read until it answers;
// timedOut names what never finished (read's last answer). A read LinkedIn cut short by redrawing the page (the
// script could not run, or the page was not what it read a moment before) is read again, twice at most (1.187.0).
// Each read is counted for HyPlug, worked or failed (pagelocations.js; op.read names it, else its page).
const REDRAWS = 2;
async function withTab(op, url, read, prepare, timedOut = () => 'LinkedIn did not finish loading. Check again.', maxReads = 40) {
  await ready;
  const source = op.source;
  const tab = await chrome.tabs.create({url, active: false, ...(source ? {windowId: source.windowId, openerTabId: source.id} : {})});
  owned.set(tab.id, url); (op.tabs ||= new Set()).add(tab.id); await persist();
  if (source) await group(tab.id, source.id);
  const pages = globalThis.hyplugPageLocations, kind = op.read || pages.readOf(url);
  let scrolls = 0, reads = 0, redraws = 0, last, failed = false;
  try {
    for (let attempt = 0; attempt < maxReads + 60; attempt++) {
      if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
      const now = await ownedTab(tab.id);
      if (now.status === 'complete') {
        let value;
        try { value = await read(tab.id); } catch (e) {
          if (!e?.redrawn || op.cancelled) throw e;
          if (redraws++ < REDRAWS) { await pause(300); continue; }
          failed = true; throw e;
        }
        last = value;
        if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
        if (typeof value?.blocked === 'string') throw safeError(value.blocked.slice(0, 200));
        if (value?.failed) {
          if (redraws++ < REDRAWS) { await pause(300); continue; }
          failed = true; throw safeError('LinkedIn needs you to sign in, or the profile or company could not be confirmed.');
        }
        if (value && !value.loading) { void pages.note(kind, true); return value; }
        if (value?.settled || ++reads >= maxReads) break; // settled: the page shows all it will, and no answer
        if (prepare && scrolls < 8 && !viewed.has(tab.id)) { scrolls++; await prepare(tab.id); }
      }
      await pause(500);
    }
    failed = true;
    throw safeError(timedOut(last));
  } catch (e) {
    if (failed && !op.cancelled) await pages.note(kind, false, await pages.sampleOf(tab.id, op.asked)).catch(() => undefined);
    throw e;
  } finally {
    op.tabs.delete(tab.id);
    await closeOwned(tab.id, owned.get(tab.id) || viewed.get(tab.id) || url); await persist();
  }
}

// The roles shown as current at other companies (roles.js); none if unreadable.
async function currentRoles(tabId, url, leftCompany) {
  try {
    const result = await injectReader(tabId, 'roles.js', () => !!globalThis.HiringplugRoles && !!globalThis.HyplugFind, (u, c) => {
      try { return globalThis.HiringplugRoles.readCurrentRoles(u, c); } catch { return []; }
    }, [url, leftCompany], '');
    const read = {result};
    const text = (v, n) => typeof v === 'string' && v.length <= n;
    return (Array.isArray(read?.result) ? read.result : []).filter(r => r && companyRe.test(r.company_url) && text(r.company_name, 200) && r.company_name &&
      text(r.title, 200) && typeof r.since === 'string' && /^(?:(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?)?$/.test(r.since)).slice(0, 3)
      .map(r => ({company_url: r.company_url, company_name: r.company_name, title: r.title, since: r.since}));
  } catch { return []; }
}

// LinkedIn's number for a company, from its People page. A page that links only to the people of several pages
// together (the company's and related ones) names no one number: said as such (companion 1.24.0), not as a page that
// did not load. So is a page with its members card drawn that shows no number, or numbers that disagree (1.25.1):
// once the reader has said so for DEADLINES.noNumber without a break, the read stops with that, not after its 40 reads.
// So does a page drawn with no company name where the reader looks (changed, 1.25.3): LinkedIn changed it.
async function companyId(op, args) {
  if (!companyRe.test(args.company_url || '')) throw safeError("Add the company's LinkedIn page in HyPlug first.");
  let since = 0;
  const value = await withTab(op, args.company_url + 'people/', async tabId => {
    const read = await inject(tabId, expected => {
      try { return globalThis.SourcerReader.readHRCompany(expected, '', true); } catch { return {failed: true}; }
    }, [companyOfTab(tabId, args.company_url)], 'The LinkedIn company page could not be read.');
    since = read?.loading && (read.no_number || read.changed) ? since || Date.now() : 0;
    return since && Date.now() - since >= DEADLINES.noNumber ? {...read, settled: true} : read;
  }, undefined,
  last => (Array.isArray(last?.company_ids) && last.company_ids.length > 1
    ? `LinkedIn shows this company's people together with ${String(last.company_ids.length - 1)} related ${last.company_ids.length === 2 ? 'page' : 'pages'}, so it gave no one number for the company. Check that the LinkedIn page saved in HyPlug is the company's own.`
    : last?.conflict ? "LinkedIn's People page for this company shows more than one company number, so HyPlug cannot tell which is the company's. Check that the LinkedIn page saved in HyPlug is the company's own."
      : last?.changed ? "The page loaded, but LinkedIn has changed how it shows a company's people and HyPlug cannot read it yet. Nothing is wrong on your side: an owner or admin can copy its page sample under Problems for the developer."
        : last?.no_number ? "LinkedIn's People page for this company shows no link HyPlug can read the company's number from."
          : "LinkedIn did not finish loading the company's People page. Check the LinkedIn tab (are you signed in?), then try again."));
  if (!/^[0-9]{1,24}$/.test(value.company_id || '')) throw safeError('LinkedIn showed no single number for this company.');
  const name = typeof value.company_name === 'string' ? value.company_name.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  return {company_url: args.company_url, company_id: value.company_id, company_name: name};
}

// A person's profile, for a new contact: their name (profile page) and the
// roles shown as current, each with its company's exact LinkedIn page and
// since when (Experience page). Two background tabs, one after the other.
async function profile(op, args) {
  if (!profileRe.test(args.url || '')) throw safeError('Enter their LinkedIn profile (linkedin.com/in/…) first.');
  const top = await withTab(op, args.url + '/', tabId => inject(tabId, url => {
    try { return globalThis.SourcerReader.readProfile(url); } catch { return {failed: true}; }
  }, [args.url], 'The LinkedIn profile could not be read.'), undefined,
  last => (last?.wait_reason === 'name' ? 'LinkedIn showed no name on this profile.' : 'LinkedIn did not finish loading. Check again.'));
  const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const name = clip(top.name, 150);
  if (!name) throw safeError('LinkedIn showed no name on this profile.');
  if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
  let roles = [];
  await withTab(op, args.url + '/details/experience/', async tabId => {
    roles = await currentRoles(tabId, args.url, '');
    // The Experience page can draw its roles after the page loads: wait a little for them.
    return roles.length || ++op.rolePolls > 12 ? {roles} : {loading: true};
  });
  return {url: args.url, name, roles};
}

// One page of a people search at a company (Find HR): the people whose title
// matches a keyword, with their profile link, title and location. The page is
// its own address (&page=N), so a page that failed is simply read again. It
// searches by the company's number, read from its saved LinkedIn page, and the
// country's (currentCompany, geoUrn): the reader checks the page's address
// still holds exactly those (companion 1.24.0), so a company LinkedIn's filter
// bar names otherwise, or does not draw, no longer stops it.
async function peoplePage(op, args) {
  const text = (v, n) => typeof v === 'string' && v.trim() && v.length <= n;
  if (!/^[0-9]{1,24}$/.test(args.company_id || '') || !text(args.company_name, 200) || !text(args.query, 300) || !text(args.keywords, 800) ||
      !Number.isInteger(args.page) || args.page < 1 || args.page > 10 ||
      (args.geo_id !== undefined && (!/^[0-9]{1,24}$/.test(args.geo_id) || !text(args.country, 100)))) {
    throw safeError('Start Find HR from the company in HyPlug.');
  }
  const url = new URL('https://www.linkedin.com/search/results/people/');
  url.searchParams.set('currentCompany', JSON.stringify([args.company_id]));
  if (args.geo_id) url.searchParams.set('geoUrn', JSON.stringify([args.geo_id]));
  url.searchParams.set('keywords', args.query);
  url.searchParams.set('origin', 'FACETED_SEARCH');
  if (args.page > 1) url.searchParams.set('page', String(args.page));
  let waiting = '';
  let shown = [], said = [], bar = true;
  let value;
  op.asked = {company: args.company_name, country: args.country || '', keywords: `${args.keywords}, ${args.query}`}; // kept as {{company}}... in a failed page's sample
  try {
    value = await withTab(op, url.href, async tabId => {
      // The numbers in the search's address (companion 1.24.0): the company's, from its LinkedIn page, and the country's.
      const read = await inject(tabId, (company, country, keywords, pinned) => {
        try { return globalThis.SourcerReader.readHRSearch(company, country, keywords, pinned); } catch { return {failed: true}; }
      }, [args.company_name, args.country || '', args.keywords, {company_id: args.company_id, geo_id: args.geo_id || ''}], 'The LinkedIn results could not be read.');
      waiting = read?.wait_stage || '';
      const words = list => (Array.isArray(list) ? list.filter(l => typeof l === 'string' && l).slice(0, 8) : []);
      shown = words(read?.shown); said = words(read?.said); bar = read?.bar !== false;
      return read;
    });
  } catch (e) {
    // What the filter bar showed instead (companion 1.23.2), so a company LinkedIn names otherwise can be seen; else what
    // it showed not as chosen, or that there was no filter bar (1.23.3).
    const quoted = list => list.filter(l => !args.country || l !== args.country.toLocaleLowerCase()).map(l => `"${l.slice(0, 80)}"`).join(', ');
    const instead = quoted(shown), offered = quoted(said.filter(l => !shown.includes(l)));
    if (waiting === 'company_filter') {
      const what = instead ? ` (it showed ${instead})` : offered ? ` (it showed ${offered}, not as a chosen filter)`
        : bar ? '' : ' (the companion could not find its filter bar)';
      throw safeError(`LinkedIn did not show the company filter as ${args.company_name}${what}. Check the company's LinkedIn page.`);
    }
    if (waiting === 'country_filter') throw safeError(`LinkedIn did not show the location filter as ${args.country}.`);
    throw e;
  }
  const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const people = (Array.isArray(value.people) ? value.people : []).slice(0, 40)
    .filter(p => p && profileRe.test(p.url) && clip(p.name, 200))
    .map(p => ({url: p.url, name: clip(p.name, 200), title: clip(p.title, 500), location: clip(p.location, 240)}));
  return {people, has_next: value.hasNext === true && !value.empty};
}

// The dates of the profile's time at the company: current, former or unknown.
async function employment(op, args) {
  if (!profileRe.test(args.url || '') || !companyRe.test(args.company_url || '') || !/^[0-9]{1,24}$/.test(args.company_id || '')) {
    throw safeError('Choose a contact with a LinkedIn profile, at a company with a LinkedIn page.');
  }
  // The company's names (in HyPlug, on LinkedIn), for a role linked to no LinkedIn page.
  const names = Array.isArray(args.company_names)
    ? args.company_names.filter(n => typeof n === 'string' && n.trim() && n.length <= 200).slice(0, 3) : [];
  let moves = [];
  let absent = 0;
  const value = await withTab(op, args.url + '/details/experience/', async tabId => {
    const read = await inject(tabId, (url, company, id, known) => {
      try { return globalThis.SourcerReader.readHRJoined(url, company, id, known); } catch { return {failed: true}; }
    }, [args.url, args.company_url, args.company_id, names], 'The LinkedIn profile could not be read.');
    // Every role shown with its dates, none at the company's page: twice in a row, so not a page still drawing.
    if (read?.absent === true) { // (a role matching by name is never absent)
      if (++absent >= 2) throw safeError("Their LinkedIn Experience shows no role at this company's LinkedIn page, nor one typed in under the company's name. Check the company's LinkedIn page and name in HyPlug, or update the contact by hand.");
      return {loading: true};
    }
    absent = 0;
    // Their time there ended: where they work now, from the same page (best effort).
    if (read && !read.loading && !read.failed && read.current === false) moves = await currentRoles(tabId, args.url, args.company_url);
    return read;
  },
  tabId => inject(tabId, url => (document.visibilityState === 'visible' ? false : globalThis.SourcerReader.prepareHRJoined(url)),
    [args.url], 'The Experience section could not be loaded.'),
  last => ({
    section: 'LinkedIn did not show their Experience section. Open the profile once to check it loads, then check again.',
    roles: 'LinkedIn did not finish showing their roles. Check again.',
    dates: "LinkedIn did not show the dates of their role at this company. Check again.",
  })[last?.wait] || 'LinkedIn did not finish loading. Check again.');
  const {joined, left, current: now} = value;
  if (!dateRe.test(joined) || !dateRe.test(left) || ![true, false, null].includes(now) ||
      (now === true && (!joined || left)) || (now === false && (!joined || !left)) || (now === null && (joined || left)) ||
      (left && (joined.length === 4 ? joined + '-01' : joined) > (left.length === 4 ? left + '-12' : left))) {
    throw safeError('The employment dates could not be confirmed.');
  }
  return {url: args.url, company_url: args.company_url, company_id: args.company_id, joined, left, current: now,
    ...(value.by_name === true && names.length && now !== null ? {matched_by_name: true} : {}), ...(now === false ? {moved_to: moves} : {})};
}

// HyPlug's company reader (company.js) once per page, then the read.
async function injectCompany(tabId, func, args, message) {
  return injectReader(tabId, 'company.js', () => !!globalThis.HiringplugCompany && !!globalThis.HyplugFind, func, args, message);
}

// A company's own LinkedIn page, as https://www.linkedin.com/company/<slug>/ (or '').
function companyPage(value) {
  try {
    const u = new URL(value);
    const match = u.pathname.match(/^\/company\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    const page = u.origin === 'https://www.linkedin.com' && !u.username && !u.password && match ? u.origin + '/company/' + match[1] + '/' : '';
    return companyRe.test(page) ? page : '';
  } catch { return ''; }
}

// The companies a LinkedIn companies search shows for a name (Find HR for a
// lead whose company is not in HyPlug yet): up to five, each with its page.
async function companySearch(op, args) {
  if (typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200) throw safeError('Start the search from HyPlug.');
  const name = args.name.replace(/\s+/g, ' ').trim();
  const url = new URL('https://www.linkedin.com/search/results/companies/');
  url.searchParams.set('keywords', name);
  url.searchParams.set('origin', 'SWITCH_SEARCH_VERTICAL');
  op.asked = {company: name};
  const value = await withTab(op, url.href, tabId => injectCompany(tabId, n => {
    try { return globalThis.HiringplugCompany.readSearch(n); } catch { return {failed: true}; }
  }, [name], 'The LinkedIn results could not be read.'), undefined,
  last => (last?.cards ? 'LinkedIn showed no company page for this name. Paste its LinkedIn page instead.' : 'LinkedIn did not finish loading. Check again.'));
  const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const companies = [], seen = new Set();
  for (const c of Array.isArray(value.companies) ? value.companies.slice(0, 20) : []) {
    const page = c && typeof c.url === 'string' ? companyPage(c.url) : '';
    const title = clip(c?.name, 200);
    if (!page || !title || seen.has(page.toLowerCase())) continue;
    seen.add(page.toLowerCase());
    companies.push({url: page, name: title, subtitle: clip(c.subtitle, 300)});
    if (companies.length >= 5) break;
  }
  return {companies};
}

// What a company's About page says of it, for a new company in HyPlug.
async function companyAbout(op, args) {
  if (!companyRe.test(args.company_url || '')) throw safeError("Enter the company's LinkedIn page (linkedin.com/company/…) first.");
  const value = await withTab(op, args.company_url + 'about/', tabId => injectCompany(tabId, u => {
    try { return globalThis.HiringplugCompany.readAbout(u); } catch { return {failed: true}; }
  }, [companyOfTab(tabId, args.company_url)], 'The LinkedIn company page could not be read.'));
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const name = text(value.name, 200);
  if (!name) throw safeError('LinkedIn showed no name for this company.');
  return {
    company_url: args.company_url, name, industry: text(value.industry, 200), size: text(value.size, 100),
    website: /^https?:\/\/\S+$|^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(text(value.website, 300)) ? text(value.website, 300) : '',
    headquarters: text(value.headquarters, 200), about: text(value.about, 4000),
  };
}

async function handle(message, sender) {
  if (sender.id !== chrome.runtime.id || !sender.tab || sender.frameId !== 0 || !(await connectedOrigins()).includes(sender.origin)) {
    throw safeError('Connect this HyPlug first: click the companion icon in its tab.');
  }
  const {action, args = {}} = message || {};
  // A company's LinkedIn page in whatever form HyPlug saved it, as the companion opens it (1.20.1).
  if (typeof args.company_url === 'string') args.company_url = companyPageOf(args.company_url) || args.company_url;
  // A LinkedIn job search HyPlug left (reloaded or closed mid-run, jobsearch.js) never keeps the companion busy.
  const expire = async () => { await globalThis.hyplugJobs?.expire(); };
  if (action === 'status') { await expire(); return {version: chrome.runtime.getManifest().version, busy: !!current}; }
  if (action === 'openUpdater') { // HyPlug's "Update the companion": the update page, beside its tab
    if (chrome.runtime.getManifest().update_url) throw safeError('Chrome keeps this companion up to date from the Chrome Web Store.');
    await chrome.tabs.create({url: chrome.runtime.getURL('update.html'), windowId: sender.tab.windowId, index: sender.tab.index + 1});
    return true;
  }
  if (action === 'callEnded') { callEnded(); return true; } // the call recorded by a shortcut was ended in HyPlug
  if (action === 'callStarted') { await callStarted(sender.tab.id); return true; } // and started there
  if (action === 'callShortcuts') return await callShortcutKeys();
  if (action === 'cancel') {
    if (current && current.operation === args.operation_id) current.cancelled = true;
    return true;
  }
  // LinkedIn jobs for Job leads (jobsearch.js, 1.17.0): a job search's pages, and an ad open in a tab.
  if (globalThis.hyplugJobs?.actions.includes(action)) return globalThis.hyplugJobs.handle(action, args, sender);
  if (!['companyId', 'employment', 'companyAbout', 'companySearch', 'peoplePage', 'profile', 'profilePdf'].includes(action)) throw safeError('The companion does not know this action. Update it.');
  if (!operationRe.test(args.operation_id || '')) throw safeError('Start the check from HyPlug.');
  await expire();
  if (current) throw safeError('The companion is busy with another check. Wait for it, or stop it.');
  const op = {operation: args.operation_id, cancelled: false, rolePolls: 0, source: {id: sender.tab.id, windowId: sender.tab.windowId}};
  current = op;
  try {
    if (action === 'companyAbout') return await companyAbout(op, args);
    if (action === 'companySearch') return await companySearch(op, args);
    if (action === 'peoplePage') return await withDeadline(op, DEADLINES.peoplePage, peoplePage(op, args));
    if (action === 'profile') return await profile(op, args);
    if (action === 'profilePdf') return await profilePdf(op, args);
    return action === 'companyId' ? await withDeadline(op, DEADLINES.companyId, companyId(op, args)) : await employment(op, args);
  } finally {
    if (current === op) current = null;
  }
}

// The side panel's Connect + note (connect/, 1.16.0): its rails, saved notes and actions.
importScripts('connect/limits.js', 'connect/templates.js', 'connect/worker.js');

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  // The side panel (sidepanel.js, 1.14.0): only the companion's own panel.html, never a tab.
  if (globalThis.hyplugSidePanel?.from(sender)) {
    const panel = globalThis.hyplugConnect?.actions.includes(message?.action) ? globalThis.hyplugConnect : globalThis.hyplugSidePanel;
    panel.handle(message).then(result => reply({result}), error => reply(publicError(error)));
    return true;
  }
  // WhatsApp Web's Import CV and Create job (whatsappimport.js): only from WhatsApp's own page.
  if (globalThis.hyplugWhatsAppImport?.from(sender)) {
    globalThis.hyplugWhatsAppImport.handle(message, sender).then(reply, () => reply({error: 'The companion stopped. Try again.'}));
    return true;
  }
  // Import CV and Create job in LinkedIn messages (linkedinmessagesimport.js, 1.19.0): only from LinkedIn's own page.
  if (['linkedinMessageImport', 'linkedinMessageCatch', 'linkedinMessageCaught'].includes(message?.action) && globalThis.hyplugLinkedInMessages?.from(sender)) {
    globalThis.hyplugLinkedInMessages.handle(message).then(reply, () => reply({error: 'The companion stopped. Try again.'}));
    return true;
  }
  handle(message, sender).then(result => reply({result}), error => reply(publicError(error)));
  return true;
});

// A profile's PDF, for a new candidate (profilePdf); a call recorded with a shortcut; a file from WhatsApp Web,
// whose scripts are registered again with this version's files after an update (whatsappsetup.js); the side panel,
// and its Add to HyPlug (sidepanelimport.js, 1.15.0).
importScripts('linkedinfind.js', 'pagelocations.js', 'profilepdf.js', 'callshortcuts.js', 'whatsappimport.js', 'whatsappsetup.js', 'sidepanel.js', 'sidepanelimport.js');
// LinkedIn jobs for Job leads: a job search read page by page, and Save this job ad in the side panel (1.17.0).
importScripts('jobsearch.js', 'sidepaneljob.js', 'sideowl.js', 'linkedinmessagesimport.js');
chrome.runtime.onInstalled.addListener(({reason}) => (reason === 'update' ? globalThis.hiringplugWhatsApp.refresh().catch(() => false) : undefined));
// Tabs open before an install, update or reload get this version's page scripts, with no reload: LinkedIn's messages
// (1.19.0), WhatsApp Web and the HyPlug bridge (opentabs.js, 1.21.0; once per loaded companion, from the worker's start too).
importScripts('opentabs.js');
chrome.runtime.onInstalled.addListener(() => globalThis.hyplugOpenTabs.once().catch(() => undefined));
// The store's companion connects its own HyPlug by itself (home.js, 1.22.0): when installed, updated and the browser starts.
importScripts('hyplugcheck.js', 'home.js');
// At each start of the worker too: an update asking for the new address leaves the
// companion off until it is allowed, and Chrome may not tell it it was installed then.
globalThis.hyplugHome.connect();
chrome.runtime.onInstalled.addListener(() => globalThis.hyplugHome.connect());
chrome.runtime.onStartup?.addListener(() => globalThis.hyplugHome.connect());

globalThis.hiringplugCompanion = {handle, owned, viewed, callShortcut, companyPageOf, DEADLINES}; // for tests

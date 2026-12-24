/*
 * Where things are on LinkedIn's pages (1.187.0): the one table of the page
 * locations the companion's LinkedIn readers use (reader.js, company.js,
 * roles.js, pdf.js and linkedinmessages.js). Each place is a list of CSS
 * selectors: where one element is wanted the first selector that finds one
 * is used, where all are wanted any of them counts.
 *
 * - These are the companion's own (VERSION). HyPlug's server serves the same
 *   table as its page locations (backend/internal/modules/companion/
 *   pagelocations.json, shipped with the server): a newer table there (a
 *   higher version) is put over these with no new companion and no Chrome
 *   Web Store review (pagelocations.js fetches it).
 * - Healing (1.26.0): HyPlug may also serve fixes for single places (its
 *   answer's heal block, validHeal; heal.js builds the table from it), as
 *   selectors or find recipes (findrecipe.js; for a place one element or
 *   pairs are read from). Each place tries HyPlug's trial, then its fixed
 *   value, then its newer file's, then the companion's own: first, all and
 *   pairs (places read by recipe, linkedinplaces.js) keep a find only when it
 *   is the right kind of thing (findcheck.js), one and closest a served
 *   element only when it fits. take() says how this read found its places (a
 *   served fix used or fallen back from, a generic recipe that rescued it),
 *   found() what each found (for a page sample).
 *   PINNED places are never served: what is pressed, scrolled, typed in or
 *   sent with stays the companion's own (own()).
 * - Only data is taken, each part checked (a known place, at most 12
 *   selectors of at most 300 characters, no markup, no code; recipes as
 *   findrecipe.js checks them); in a page a selector the browser cannot read
 *   is dropped (its place falls back to the companion's own). Nothing in it
 *   is ever run as code, and it can only find elements.
 * - used(): the places this page's reads looked for (1.207.0): with a failed
 *   read's page sample (pagesample.js), so HyPlug can say which places
 *   LinkedIn's change broke and suggest new selectors for them.
 * - Runs in the worker (importScripts), in LinkedIn tabs (put in with the
 *   readers, or before linkedinmessages.js) and in tests.
 */
(() => {
  const VERSION = 1;
  const KEY = 'hyplugPageLocations'; // chrome.storage.local: HyPlug's last answer (pagelocations.js)
  const DEFAULTS = Object.freeze({
    // A verification check LinkedIn shows (a captcha the recruiter can see stops every read).
    'access.captcha': ['iframe[src*="captcha" i]', '[data-test-id="captcha-internal"]', '#captcha-internal'],
    // A people search (standard, Recruiter Lite, Recruiter): its results, cards, names and pages.
    'search.primary': ['main [aria-label="Primary content"]'],
    'search.card.standard': ['li.reusable-search__result-container', '[data-view-name="search-entity-result-universal-template"]', '.entity-result'],
    'search.card.lite': ['[data-test-search-result]', '[data-test-candidate-card]', '[data-live-test-candidate-card]', '.candidate-card', '.artdeco-list__item'],
    'search.card.recruiter': ['[data-test-candidate-card]', '[data-test-search-result]', '[data-live-test-candidate-card]', '.candidate-card', '.artdeco-list__item'],
    'search.cardName': ['[data-test-candidate-name]', '[data-test-search-result-name]'],
    'search.pageList': ['main [aria-label="Primary content"] [data-testid="pagination-controls-list"]'],
    'search.next': ['.artdeco-pagination__button--next', '[data-test-pagination-next]', '[data-test-pagination-page-btn="next"]'],
    'search.pagination': ['.artdeco-pagination', '.pagination', '[data-test-pagination]', 'nav[aria-label*="pagination" i]'],
    'search.pageButton': ['ul button[aria-label^="Page "]'],
    'recruiter.keywords': ['input[placeholder*="keyword" i]', 'input[aria-label*="keyword" i]', 'textarea[placeholder*="keyword" i]', 'input[data-test-keywords-input]'],
    // A person's profile: its top card, public link and name.
    'profile.topCard': ['[data-test-profile-topcard]', '[data-test-candidate-profile-header]', '.profile-topcard', 'header'],
    'profile.publicLink': ['[data-test-public-profile-link]', '[data-test-profile-public-url]', 'a[aria-label*="public profile" i]'],
    'profile.name': ['h1', '[data-test-profile-name]'],
    // A job ad: its panel (older layouts), title, company, place, text and date; the newer layout's parts.
    'job.panel': ['.jobs-search__job-details--container', '.jobs-details', '.job-view-layout', '.top-card-layout'],
    'job.title': ['.job-details-jobs-unified-top-card__job-title', '.jobs-unified-top-card__job-title', '.top-card-layout__title'],
    'job.company': ['.job-details-jobs-unified-top-card__company-name', '.jobs-unified-top-card__company-name', '.topcard__org-name-link'],
    'job.location': ['.job-details-jobs-unified-top-card__primary-description-container .tvm__text', '.jobs-unified-top-card__bullet', '.topcard__flavor--bullet'],
    'job.description': ['#job-details', '.jobs-description__content', '.description__text'],
    'job.descriptionAnywhere': ['.description__text'],
    'job.posted': ['time[itemprop="datePosted"]', 'meta[itemprop="datePosted"]', 'time[data-test-job-posted-date]'],
    'job.postedAgo': ['.job-details-jobs-unified-top-card__primary-description-container', '.jobs-unified-top-card__primary-description', '.topcard__flavor-row'],
    'job.workspace': ['main#workspace', 'main'],
    'job.about': ['[componentkey="JobDetails_AboutTheJob_{id}"]'], // {id}: the ad's number
    'job.verified': ['[role="img"][aria-label="Verified job"]'],
    'job.notHeader': ['aside', 'nav', '[role="complementary"]', '[role="navigation"]', '[componentkey^="job-card-component-ref-"]', '.job-card-container'],
    // A job search: its list, scrolling, pages and cards.
    'jobs.list': ['.jobs-search-results-list', '.jobs-search__results-list', '.scaffold-layout__list', '[componentkey="SearchResultsMainContent"]'],
    'jobs.scroller': ['.jobs-search-results-list', '.scaffold-layout__list'],
    'jobs.pagination': ['.jobs-search-pagination', '.jobs-search-results-list .artdeco-pagination', '.scaffold-layout__list .artdeco-pagination'],
    'jobs.nextButton': ['.jobs-search-pagination__button--next', '.artdeco-pagination__button--next'],
    'jobs.activePage': ['.jobs-search-pagination__indicator-button--active', '.artdeco-pagination__indicator--number.active button'],
    'jobs.modernCard': ['[role="button"][componentkey^="job-card-component-ref-"]'],
    'jobs.modernCardFor': ['[role="button"][componentkey="job-card-component-ref-{id}"]'], // {id}: the ad's number
    'jobs.card': ['.jobs-search-results__list-item', '.job-card-container', '.job-card-list', '.base-search-card', 'li'],
    'jobs.cardTitle': ['.job-card-list__title--link', '.job-card-list__title', '.base-search-card__title', '.job-search-card__title', '.job-card-container__link'],
    'jobs.cardCompany': ['.job-card-container__primary-description', '.artdeco-entity-lockup__subtitle', '.base-search-card__subtitle', '.job-card-container__company-name'],
    'jobs.cardLocation': ['.job-card-container__metadata-item', '.artdeco-entity-lockup__caption', '.job-search-card__location'],
    'jobs.header': ['[componentkey="searchResultsHeaderComponent"]'],
    'jobs.locationField': ['.jobs-search-box__location input', 'input[aria-label*="location" i]', 'input[aria-label*="City" i]'],
    // A company's page: its header; a companies search's results.
    'company.header': ['section', '.org-top-card'],
    'company.primary': ['[aria-label="Primary content"]'],
    'company.card': ['[componentkey^="SearchResults_"] [role="listitem"]', 'li.reusable-search__result-container', '.entity-result'],
    'company.cardNested': ['[role="list"] > [role="listitem"]', '[role="list"] > * > [role="listitem"]'],
    'company.cardName': ['.entity-result__title-text a[href]'],
    'company.cardSubtitle': ['.entity-result__primary-subtitle'],
    'company.notResults': ['aside', '.scaffold-layout__aside', 'nav', 'header'],
    // Find HR: a people search's filter bar, its pop-ups, location field and result cards.
    'hr.toolbar': ['[componentkey="SearchResults_SearchResultsFilterBar"]', '[role="toolbar"]', '.search-reusables__filters-bar'],
    'hr.popover': ['[popover]', '[role="dialog"]'],
    'hr.locationField': ['input[placeholder="Add a location"]', 'input[aria-label="Add a location"]'],
    'hr.card': ['[componentkey^="SearchResults_"] [role="listitem"]', '[role="list"] > [role="listitem"]', 'li.reusable-search__result-container', '.entity-result'],
    'hr.cardNested': ['[role="list"] > * > [role="listitem"]'],
    'hr.cardName': ['.entity-result__title-text a[href*="/in/"]'],
    'hr.cardTitle': ['.entity-result__primary-subtitle'],
    'hr.cardPlace': ['.entity-result__secondary-subtitle'],
    // A profile's Experience (its section, or its own page): the roles and their dates.
    'experience.section': ['[componentkey^="profileCardsExperienceOnly"]', '#experience'],
    'experience.details': ['[componentkey$="ExperienceDetailsSection"]'],
    'experience.detailsTop': ['[componentkey="profileExperienceDetails_top_anchor"]'],
    'experience.emptyAnchor': ['[componentkey="ProfileNullStateCardAnchor_Experience"]'],
    'experience.legacy': ['#experience'],
    'experience.card': ['[componentkey^="entity-collection-item-"]', 'li.artdeco-list__item'],
    'experience.legacyCard': ['li.artdeco-list__item'],
    'experience.caption': ['p', '.pvs-entity__caption-wrapper', 'span[aria-hidden="true"]', 'time'],
    'experience.roleDates': ['a[href*="/company/"] p', 'a[href*="/company/"] span[aria-hidden="true"]', '.pvs-entity__caption-wrapper'],
    'experience.legacyCaption': ['.pvs-entity__caption-wrapper'],
    // A profile's More › Save to PDF (pdf.js): what can be pressed, what is not the profile's, a menu's item.
    'pdf.clickable': ['[role="menuitem"]', '[role="button"]', 'button', 'a', '[componentkey]', '[aria-haspopup]', '[tabindex]'],
    'pdf.elsewhere': ['nav', '[role="banner"]', '[role="navigation"]', '.global-nav', 'aside', '.scaffold-layout__aside', '.feed-shared-update-v2', '.update-components-actor', '[data-urn*="activity"]'],
    'pdf.menuItem': ['[role="menuitem"]', '[role="button"]', 'button', 'a'],
    // LinkedIn messages (linkedinmessages.js): a file sent, its card and name; a chat box, the messaging page and their titles.
    'messages.link': ['a.ui-attachment__download-button', 'a[download]', 'a[href*="/dms/"]', 'a[href*="messaging-attachment"]'],
    // Since December 2026 a file sent is a download button (no link): Import clicks it and catches the download.
    'messages.fileButton': ['button.msg-s-event-listitem__download-attachment-button', 'button[class*="download-attachment"]'],
    'messages.card': ['.msg-s-event-listitem__attachment-item', '.ui-attachment', '[class*="attachment-item"]', '[class*="ui-attachment"]'],
    'messages.fileName': ['.ui-attachment__filename', '[class*="attachment__filename"]', '[class*="filename"]', '[title]'],
    'messages.bubble': ['.msg-overlay-conversation-bubble', '[class*="msg-overlay-conversation"]'],
    'messages.thread': ['.msg-convo-wrapper', '.msg-thread'],
    'messages.bubbleTitle': ['.msg-overlay-bubble-header__title', 'h2'],
    'messages.title': ['.msg-entity-lockup__entity-title', '.msg-thread__link-to-profile', 'h2'],
  });
  // Places HyPlug never changes by a fix, trial or healing (linkedinplaces.js cls "pin", a test keeps them equal): what
  // the companion presses, scrolls, types in or sends with, and LinkedIn's messages. What is pressed, scrolled or typed in
  // is read with own(), the companion's own whatever is served; the others only a developer's file may move (a find of
  // version FILE_MAX or below, or heal.fileVersion above VERSION).
  const PINNED = Object.freeze(['access.captcha', 'hr.toolbar', 'company.header', 'search.next', 'search.pageButton', 'search.pagination',
    'search.pageList', 'recruiter.keywords', 'jobs.scroller', 'jobs.pagination', 'jobs.nextButton', 'jobs.activePage', 'jobs.locationField',
    'hr.popover', 'hr.locationField', 'experience.section', 'pdf.clickable', 'pdf.elsewhere', 'pdf.menuItem', 'messages.link',
    'messages.fileButton', 'messages.card', 'messages.fileName', 'messages.bubble', 'messages.thread', 'messages.bubbleTitle', 'messages.title']);
  const MAX = {places: 400, list: 12, selector: 300, found: 40, keys: 60, fixed: 100, trial: 20, baseline: 10};
  const FILE_MAX = 1000; // a find above this version was made from fixes (for older companions), never a developer's file
  const TABLE = 'hyplugFindTable'; // chrome.storage.local: the table the worker uses (heal.js), so a tab's own scripts agree
  const FIX = /^cfx_[0-9a-hjkmnp-tv-z]{26}$/;
  const READ = /^[a-z][a-z_]{1,39}$/;
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const pinned = key => PINNED.includes(key);
  const places = () => globalThis.HyplugPlaces?.PLACES || {};
  const known = key => Object.hasOwn(DEFAULTS, key) || Object.hasOwn(places(), key);
  const modeOf = key => places()[key]?.mode || 'first';

  /** A selector as a page locations file may hold it: plain CSS, no markup or code ({id} is the one placeholder). */
  function selector(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > MAX.selector) return false;
    const plainCss = value.replaceAll('{id}', '0');
    return !/[\x00-\x1f\x7f`;{}<\\]/.test(plainCss) && !/url\s*\(|expression\s*\(|javascript:/i.test(plainCss);
  }

  /**
   * HyPlug's page locations ({version, find}) when every part follows the rules: {version, find} with the
   * places this companion knows (another's are left out), or null.
   */
  function valid(file) {
    if (!plain(file)) return null;
    if (!Number.isInteger(file.version) || file.version < 1 || file.version > 1000000) return null;
    const find = file.find;
    if (!plain(find) || Object.keys(find).length > MAX.places) return null;
    const out = {};
    for (const [key, list] of Object.entries(find)) {
      if (!/^[a-z][A-Za-z0-9.]{0,63}$/.test(key)) return null;
      if (!Array.isArray(list) || !list.length || list.length > MAX.list || !list.every(selector)) return null;
      if (Object.hasOwn(DEFAULTS, key)) out[key] = [...list];
    }
    return {version: file.version, find: out};
  }

  /**
   * The table to use: a newer valid file's places over the companion's own; its own on any error. A pinned place is
   * taken only from a developer's file (developer: true, or a version of FILE_MAX or below).
   */
  function merged(file, developer = false) {
    const ok = valid(file);
    if (!ok || ok.version <= VERSION) return {...DEFAULTS};
    const mine = developer || ok.version <= FILE_MAX;
    return {...DEFAULTS, ...Object.fromEntries(Object.entries(ok.find).filter(([key]) => mine || !pinned(key)))};
  }

  // In a page, a selector the browser cannot read is dropped (its place falls back to the companion's own).
  const readable = s => {
    if (typeof document === 'undefined' || typeof document.createDocumentFragment !== 'function') return true;
    try { document.createDocumentFragment().querySelector(s.replaceAll('{id}', '0')); return true; } catch { return false; }
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let table = DEFAULTS; // each place's selectors (list, css)
  // key -> what HyPlug serves for it, in the order tried: [{fix ('' for a newer file's), tier: 'trial' | 'fixed' | 'find', value}]
  let served = {};
  let alone = false; // told to use the companion's own only (pagefallback.js), until given a table again
  const tiersOf = key => served[key] || [];

  /** A served value for a place, checked (findrecipe.js): recipes only where one element or pairs are read; null when it breaks a rule. */
  function valueFor(key, value) {
    const Recipe = globalThis.HyplugRecipe;
    if (!Recipe || typeof key !== 'string' || !known(key) || pinned(key)) return null;
    const got = Recipe.placeValue(value, modeOf(key) === 'pairs');
    return got && value.recipes && !['first', 'pairs'].includes(modeOf(key)) ? null : got;
  }
  function servedTier(key, s, tiers) {
    if (!plain(s) || !FIX.test(s.fix) || !tiers.includes(s.tier)) return null;
    const value = valueFor(key, s.value);
    return value && !value.skip ? {fix: s.fix, tier: s.tier, value} : null;
  }

  /**
   * Uses a table for this page's reads: given, the places' selectors (merged's, or heal.js's); extra (1.26.0),
   * HyPlug's fixes the worker took ({served: {key: {fix, tier, value, under?}}}, under: the applied fix below a trial;
   * checked again here: never a pinned place), or {builtin: true}: the companion's own only (pagefallback.js). Anything
   * not valid is left out (its place's own stay).
   */
  function use(given, extra) {
    const options = plain(extra) ? extra : plain(given) && given.builtin === true ? given : {};
    const next = {...DEFAULTS};
    const nextServed = {};
    alone = options.builtin === true;
    if (!alone) {
      const all = plain(options.served) ? options.served : {};
      for (const key of new Set([...Object.keys(DEFAULTS), ...Object.keys(all)])) {
        const list = Object.hasOwn(DEFAULTS, key) && Array.isArray(given?.[key]) ? given[key].filter(s => selector(s) && readable(s)).slice(0, MAX.list) : [];
        const tiers = [servedTier(key, all[key], ['trial', 'fixed']), servedTier(key, all[key]?.under, ['fixed']),
          list.length && !same(list, DEFAULTS[key]) ? {fix: '', tier: 'find', value: {selectors: list}} : null].filter(Boolean);
        if (!tiers.length) continue;
        nextServed[key] = tiers;
        const first = tiers.find(t => t.value.selectors);
        if (first && Object.hasOwn(DEFAULTS, key)) next[key] = first.value.selectors;
      }
    }
    table = Object.freeze(next);
    served = nextServed;
    return true;
  }

  // ---- what this page's reads looked for, and how each place was found (take, found)

  const looked = new Set(); // the places looked for in this page (used)
  const look = key => { if (looked.size < MAX.keys) looked.add(key); };
  const fresh = () => ({tiers: {}, tally: new Map(), rescued: false, served: false});
  let taken = fresh();
  let finds = new Map(); // key -> elements found (at most 40 each), for a page sample's found
  let stale = false; // taken since: the next find starts a new read's
  function noteFound(key, els) {
    if (stale) { finds = new Map(); stale = false; }
    const list = finds.get(key) || [];
    for (const el of els) if (el && !list.includes(el) && list.length < MAX.found) list.push(el);
    if (list.length && (finds.has(key) || finds.size < MAX.keys)) finds.set(key, list);
  }
  // How a served fix did at a place, counted by place, since a place is found once a card: used (it found what nothing
  // below it does), idle (what is below it finds the same: the page did not need it), fellBack (it found nothing right).
  function count(key, s, what) {
    if (!s.fix) return;
    const at = `${key} ${s.fix}`, c = taken.tally.get(at) || {fix: s.fix, used: 0, idle: 0, fellBack: 0};
    c[what]++;
    taken.tally.set(at, c);
  }
  /**
   * How a place was found: tier (trial, fixed, find, own, fallback, none), els what it found, by: the served value that
   * found it, idle: the same is found without it, passed: the served ones tried before it that found nothing right.
   */
  function note(key, tier, els = [], by = null, passed = [], idle = false) {
    noteFound(key, els);
    if (taken.tiers[key] !== 'fallback') taken.tiers[key] = tier;
    if (tier === 'fallback') taken.rescued = true;
    if (by && !idle) taken.served = true;
    if (by) count(key, by, idle ? 'idle' : 'used');
    for (const s of passed) count(key, s, 'fellBack');
  }

  const fill = (list, id) => (id === undefined ? [...list] : list.map(s => s.replaceAll('{id}', String(id).replace(/[^0-9]/g, ''))));
  const selectorsOf = (key, id) => {
    const found = table[key] || DEFAULTS[key];
    if (!found) throw Error(`No page location ${key}.`);
    return fill(found, id);
  };
  // What a list of selectors finds anywhere on the page, each the place's kind.
  function onPage(key, sels) {
    try { return [...document.querySelectorAll(sels.join(', '))].filter(el => fits(key, el)); } catch { return []; }
  }
  const alike = (a, b) => a.length === b.length && a.every((el, i) => el === b[i]);
  /**
   * A place's selectors, in order ({id} filled in when given). In a page, a fix that finds nothing of the place's kind on
   * it gives way to what is below it (a newer file's, a developer's own word, stands), else the companion's own.
   */
  function list(key, id) {
    const found = selectorsOf(key, id);
    look(key);
    const tiers = tiersOf(key).filter(t => t.value.selectors);
    if (!tiers.length) return found;
    if (typeof document !== 'object' || !document) { note(key, tiers[0].tier, [], tiers[0]); return found; }
    const ways = [...tiers.map(s => ({s, sels: fill(s.value.selectors, id)})), {s: null, sels: fill(DEFAULTS[key], id)}];
    const passed = [];
    for (const [i, {s, sels}] of ways.entries()) {
      const els = onPage(key, sels);
      if (!els.length && s?.fix) { passed.push(s); continue; }
      const below = s && ways.slice(i + 1).map(w => onPage(key, w.sels)).find(b => b.length);
      if (!els.length) note(key, 'none', [], null, passed);
      else note(key, s?.tier || 'own', [], s, passed, !!below && alike(els, below));
      return els.length || s ? sels : found;
    }
    return found;
  }
  /** A place's selectors as this page uses them, not counted as looked for (linkedinmessages.js, on every page). */
  const peek = (key, id) => selectorsOf(key, id);
  /** The companion's own selectors for a place, whatever HyPlug serves (what is pressed, scrolled or typed in). */
  function own(key, id) {
    if (!Object.hasOwn(DEFAULTS, key)) throw Error(`No page location ${key}.`);
    look(key);
    return fill(DEFAULTS[key], id);
  }
  /** A place as one CSS selector list (any of them), for querySelectorAll, closest and matches. */
  const css = (key, id) => list(key, id).join(', ');

  const fits = (key, el) => globalThis.HyplugCheck?.fits ? globalThis.HyplugCheck.fits(key, el) : true;
  const firstOf = (sels, pick) => { for (const s of sels) { const el = pick(s); if (el) return el; } return null; };
  /**
   * A served place's element (by its selectors, or its recipes from root), or the companion's own when no served one is
   * the place's kind (fits: never a card's whole link as its name) or finds any (counted as fallen back from).
   */
  function gated(key, pick, id, root) {
    if (!Object.hasOwn(DEFAULTS, key)) throw Error(`No page location ${key}.`);
    look(key);
    const tiers = tiersOf(key).filter(s => s.value.selectors || root);
    const by = s => {
      const el = s.value.recipes ? byValue(s.value, root, key, 'first')?.found[0] || null : firstOf(fill(s.value.selectors, id), pick);
      return el && fits(key, el) ? el : null;
    };
    const mine = () => firstOf(fill(DEFAULTS[key], id), pick);
    for (const [i, s] of tiers.entries()) {
      const el = by(s);
      if (el) { note(key, s.tier, [el], s, tiers.slice(0, i), el === (firstOf(tiers.slice(i + 1), by) || mine())); return el; }
    }
    const own = mine();
    if (own) note(key, 'own', [own], null, tiers);
    else if (tiers.length) note(key, 'none', [], null, tiers);
    return own;
  }
  /** The first element the place's selectors find under scope, tried in order. */
  const one = (scope, key, id) => gated(key, s => scope?.querySelector?.(s) || null, id, scope);
  /** The nearest ancestor (or el) a place's selectors find, tried in order. */
  const closest = (el, key) => gated(key, s => el?.closest?.(s) || null);

  // ---- places read by recipe (1.26.0): first, all, pairs

  const Check = () => globalThis.HyplugCheck;
  const right = (key, found) => (Check() ? Check().ok(key, found) : !!(Array.isArray(found) ? found.length : found));
  const label = el => (Check() ? Check().norm(el) : String(el?.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase());
  // One way of finding a place (a recipe, or a selector) as mode wants it, or null when it finds nothing right.
  // Of a label shown twice (another company's facts in a column of their own), the one that shares most of its page with near.
  const shared = (a, b) => { let n = a, deep = 0; while (n && !n.contains(b)) n = n.parentElement; for (; n; n = n.parentElement) deep++; return deep; };
  function byRecipe(recipe, root, key, mode, pairsSeen, near) {
    const Recipe = globalThis.HyplugRecipe;
    if (!Recipe) return null;
    const els = Recipe.run(recipe, root);
    if (mode === 'pairs') {
      const set = places()[key]?.expect?.labels?.set, mine = new Map();
      for (const el of els) {
        const said = label(el), name = set && !set.includes(said) ? Check()?.labelled(el) : said;
        if (pairsSeen.has(name) || (set && !set.includes(name))) continue;
        const deep = near ? shared(near, el) : 0;
        if (mine.has(name) && mine.get(name).deep >= deep) continue;
        const value = Recipe.value(recipe, el, root);
        if (value && (!Check() || Check().element(key, value))) mine.set(name, {deep, pair: {label: name, el, value}});
      }
      for (const [name, {pair}] of mine) pairsSeen.set(name, pair);
      return null;
    }
    const found = mode === 'all' ? els : els.slice(0, 1);
    return found.length && right(key, found) ? found : null;
  }
  function bySelector(s, root, key, mode) {
    let els;
    try { els = mode === 'all' ? [...(root?.querySelectorAll?.(s) || [])] : [root?.querySelector?.(s)].filter(Boolean); } catch { return null; }
    return els.length && right(key, els) ? els : null;
  }
  /** A value's (served or own) find: {found, at} (at: the recipe's index), or null. */
  function byValue(value, root, key, mode, near) {
    if (mode === 'pairs') {
      const seen = new Map();
      let at = -1;
      (value.recipes || []).forEach((r, i) => { const before = seen.size; byRecipe(r, root, key, mode, seen, near); if (seen.size > before) at = i; });
      const found = [...seen.values()];
      return found.length && right(key, found) ? {found, at} : null;
    }
    const ways = value.recipes || value.selectors || [];
    for (let i = 0; i < ways.length; i++) {
      const found = value.recipes ? byRecipe(ways[i], root, key, mode) : bySelector(ways[i], root, key, mode);
      if (found) return {found, at: i};
    }
    return null;
  }
  /** The companion's own find: its recipes (the generic ones from fallbackFrom only for an auto place), else its selectors. */
  function ownFind(root, key, mode, near) {
    const place = places()[key] || {};
    const recipes = globalThis.HyplugPlaces?.RECIPES?.[key];
    if (!recipes) return Object.hasOwn(DEFAULTS, key) ? byValue({selectors: DEFAULTS[key]}, root, key, mode) : null;
    const from = Number.isInteger(place.fallbackFrom) ? place.fallbackFrom : recipes.length;
    const mine = byValue({recipes: recipes.slice(0, from)}, root, key, mode, near);
    if (mine || from >= recipes.length || place.cls !== 'auto') return mine && {...mine, tier: 'own'};
    const rescued = byValue({recipes}, root, key, mode, near);
    return rescued && {...rescued, tier: 'fallback'};
  }
  const elementsOf = (found, mode) => (mode === 'pairs' ? found.flatMap(p => [p.el, p.value]) : found);
  // Tiers: HyPlug's trial, then its fixed value, then its newer file's, then the companion's own; a served find that is
  // not right is replaced by the next one's (counted fallen back from), and one what is below it finds too (its generic
  // recipes aside: a page they rescue needs the fix) was not needed.
  function find(root, key, mode, near) {
    look(key);
    const tiers = tiersOf(key);
    const by = s => byValue(s.value, root, key, mode, near);
    for (const [i, s] of tiers.entries()) {
      const got = by(s);
      if (!got) continue;
      const els = elementsOf(got.found, mode), below = firstOf(tiers.slice(i + 1), by) || ownFind(root, key, mode, near);
      note(key, s.tier, els, s, tiers.slice(0, i), !!below && below.tier !== 'fallback' && alike(els, elementsOf(below.found, mode)));
      return got.found;
    }
    const mine = ownFind(root, key, mode, near);
    note(key, mine ? mine.tier : 'none', mine ? elementsOf(mine.found, mode) : [], null, tiers);
    return mine ? mine.found : null;
  }
  /** The place's element under root (a read's scope: the page, its main part, a card), or null. */
  const first = (root, key) => find(root, key, 'first')?.[0] || null;
  /** All the place's elements under root ([] when none is right). */
  const all = (root, key) => find(root, key, 'all') || [];
  /** A pairs place's labels and values ([{label, el, value}], each label once: of two, the one nearer to near). */
  const pairs = (root, key, near = null) => find(root, key, 'pairs', near) || [];

  /**
   * How this read found its places since the last take ({tiers, fixes, rescued, served}); starts the next read's. fixes:
   * each served fix used at one of its places, or fellBack when at every one more finds fell back from it than found with
   * it (one odd card of ten is not the fix's fault) or the page did not need it: the same was found without it, as while
   * LinkedIn still shows some people the page as it was.
   */
  function take() {
    const {tiers, tally, rescued, served: relied} = taken, fixes = {};
    for (const c of tally.values()) if (fixes[c.fix] !== 'used') fixes[c.fix] = c.used && c.fellBack <= c.used + c.idle ? 'used' : 'fellBack';
    taken = fresh();
    stale = true;
    return {tiers, fixes, rescued, served: relied};
  }
  /** The elements this read's places found ({key: [elements]}), for its page sample (pagesample.js). */
  const found = () => Object.fromEntries(finds);

  // ---- HyPlug's heal block (1.26.0), checked before the worker keeps it

  function servedFix(entry) {
    if (!plain(entry) || Object.keys(entry).some(k => !['key', 'fix', 'base', 'value'].includes(k)) || !FIX.test(entry.fix)) return null;
    return valueFor(entry.key, entry.base) && valueFor(entry.key, entry.value) ? {key: entry.key, fix: entry.fix, base: entry.base, value: entry.value} : null;
  }
  /**
   * The heal block of HyPlug's answer when it follows the rules ({v, fileVersion, fixed, find?, trial?, baseline}, each
   * fix that breaks a rule left out; find: its file's own places, sent when the answer's find has fixes in it), else null.
   */
  function validHeal(answer) {
    const h = answer?.heal;
    if (!plain(h) || !Number.isInteger(h.v) || h.v < 1 || !Number.isInteger(h.fileVersion) || h.fileVersion < 1 || h.fileVersion > 1000000) return null;
    const fixed = (Array.isArray(h.fixed) ? h.fixed.slice(0, MAX.fixed) : []).map(servedFix).filter(Boolean);
    const t = h.trial;
    const trial = plain(t) && FIX.test(t.id) && typeof t.until === 'string' && Number.isFinite(Date.parse(t.until)) && Array.isArray(t.fixed)
      ? {id: t.id, until: t.until, fixed: t.fixed.slice(0, MAX.trial).map(servedFix).filter(Boolean)} : null;
    const baseline = Array.isArray(h.baseline) ? [...new Set(h.baseline.filter(r => typeof r === 'string' && READ.test(r)))].slice(0, MAX.baseline) : [];
    const file = h.find === undefined ? null : valid({version: h.fileVersion, find: h.find});
    return {v: h.v, fileVersion: h.fileVersion, fixed, ...(file ? {find: file.find} : {}), ...(trial ? {trial} : {}), baseline};
  }

  /**
   * In a LinkedIn page: the table the worker uses (heal.js keeps it), else HyPlug's last page locations, used here too,
   * and when they change. Run by this file itself in every page it is put into (the manifest's, the open-tabs pass
   * after an update or browser start, or with a reader): put in again, it starts over from the companion's own, so it
   * reads them again at once.
   */
  function load() {
    const apply = got => {
      if (alone) return; // a read being tried again with the companion's own only
      const t = got?.[TABLE];
      if (plain(t) && plain(t.find)) use(t.find, {served: t.served});
      else use(merged(got?.[KEY]));
    };
    try {
      chrome.storage.local.get([KEY, TABLE]).then(apply, () => undefined);
      chrome.storage.onChanged?.addListener((changes, area) => {
        if (area === 'local' && (changes[KEY] || changes[TABLE])) chrome.storage.local.get([KEY, TABLE]).then(apply, () => undefined);
      });
    } catch { /* the companion's own table stays */ }
  }

  globalThis.HyplugFind = {VERSION, KEY, TABLE, DEFAULTS, PINNED, FILE_MAX, valid, merged, use, list, css, one, closest, own, peek,
    first, all, pairs, take, found, validHeal, load, selector, used: () => [...looked], table: () => table, served: () => Object.fromEntries(Object.entries(served).map(([key, tiers]) => [key, tiers[0]]))};
  if (typeof document === 'object' && document) load(); // a page (not the worker)
})();

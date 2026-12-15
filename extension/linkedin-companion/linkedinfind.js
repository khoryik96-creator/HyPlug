/*
 * Where things are on LinkedIn's pages (1.187.0): the one table of the page
 * locations the companion's LinkedIn readers use (reader.js, company.js,
 * roles.js, pdf.js and linkedinmessages.js). Each place is a list of CSS
 * selectors: where one element is wanted the first selector that finds one
 * is used, where all are wanted any of them counts.
 *
 * - These are the companion's own (VERSION). HyPlug's server serves the same
 *   table as its page locations (backend/internal/modules/companion/
 *   pagelocations.json, shipped with the server): when LinkedIn changes its
 *   page, a newer table there (a higher version) is put over these with no
 *   new companion and no Chrome Web Store review (pagelocations.js fetches
 *   it). A table no newer than these is not used: a companion newer than the
 *   server keeps its own fixes.
 * - Only selector strings are taken, each checked (a known place, at most 12
 *   selectors of at most 300 characters, no markup, no code); a table that
 *   breaks any rule is not used at all, and in a page a selector the browser
 *   cannot read is dropped (its place falls back to the companion's own).
 *   Nothing in it is ever run.
 * - outline(): when a read failed, the shape of the page (its tag names, ids
 *   and classes, and how deep each is) for HyPlug, to see what LinkedIn
 *   changed: never a word of text, a name, a link or any other attribute.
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
  const MAX = {places: 400, list: 12, selector: 300};

  /** A selector as a page locations file may hold it: plain CSS, no markup or code ({id} is the one placeholder). */
  function selector(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > MAX.selector) return false;
    const plain = value.replaceAll('{id}', '0');
    return !/[\x00-\x1f\x7f`;{}<\\]/.test(plain) && !/url\s*\(|expression\s*\(|javascript:/i.test(plain);
  }

  /**
   * HyPlug's page locations ({version, find}) when every part follows the rules: {version, find} with the
   * places this companion knows (another's are left out), or null.
   */
  function valid(file) {
    if (!file || typeof file !== 'object' || Array.isArray(file)) return null;
    if (!Number.isInteger(file.version) || file.version < 1 || file.version > 1000000) return null;
    const find = file.find;
    if (!find || typeof find !== 'object' || Array.isArray(find) || Object.keys(find).length > MAX.places) return null;
    const out = {};
    for (const [key, list] of Object.entries(find)) {
      if (!/^[a-z][A-Za-z0-9.]{0,63}$/.test(key)) return null;
      if (!Array.isArray(list) || !list.length || list.length > MAX.list || !list.every(selector)) return null;
      if (Object.hasOwn(DEFAULTS, key)) out[key] = [...list];
    }
    return {version: file.version, find: out};
  }

  /** The table to use: a newer valid file's places over the companion's own; its own on any error. */
  function merged(file) {
    const ok = valid(file);
    return ok && ok.version > VERSION ? {...DEFAULTS, ...ok.find} : {...DEFAULTS};
  }

  // In a page, a selector the browser cannot read is dropped (its place falls back to the companion's own).
  const readable = s => {
    if (typeof document === 'undefined' || typeof document.createDocumentFragment !== 'function') return true;
    try { document.createDocumentFragment().querySelector(s.replaceAll('{id}', '0')); return true; } catch { return false; }
  };
  let table = DEFAULTS;

  /** Uses a table (merged's) for this page's reads; anything not a known place's valid selectors is left out. */
  function use(given) {
    const next = {...DEFAULTS};
    for (const key of Object.keys(DEFAULTS)) {
      const list = Array.isArray(given?.[key]) ? given[key].filter(s => selector(s) && readable(s)).slice(0, MAX.list) : [];
      if (list.length) next[key] = list;
    }
    table = Object.freeze(next);
    return true;
  }

  /** A place's selectors, in order ({id} filled in when given). */
  function list(key, id) {
    const found = table[key] || DEFAULTS[key];
    if (!found) throw Error(`No page location ${key}.`);
    return id === undefined ? [...found] : found.map(s => s.replaceAll('{id}', String(id).replace(/[^0-9]/g, '')));
  }
  /** A place as one CSS selector list (any of them), for querySelectorAll, closest and matches. */
  const css = (key, id) => list(key, id).join(', ');
  /** The first element the place's selectors find under scope, tried in order. */
  function one(scope, key, id) {
    for (const s of list(key, id)) {
      const el = scope?.querySelector?.(s);
      if (el) return el;
    }
    return null;
  }
  /** The nearest ancestor (or el) a place's selectors find, tried in order. */
  function closest(el, key) {
    for (const s of list(key)) {
      const found = el?.closest?.(s);
      if (found) return found;
    }
    return null;
  }

  /**
   * In a LinkedIn page: HyPlug's last page locations (kept by the worker) used here too, and when they change. Run by
   * this file itself in every page it is put into (the manifest's, the open-tabs pass after an update or browser start,
   * or with a reader): put in again, it starts over from the companion's own, so it reads them again at once.
   */
  function load() {
    const apply = saved => use(merged(saved));
    try {
      chrome.storage.local.get(KEY).then(got => apply(got?.[KEY]), () => undefined);
      chrome.storage.onChanged?.addListener((changes, area) => { if (area === 'local' && changes[KEY]) apply(changes[KEY].newValue); });
    } catch { /* the companion's own table stays */ }
  }

  // An id or class as the outline takes it: a plain name with no long number in it (which could stand for someone).
  const plainName = v => typeof v === 'string' && /^[A-Za-z_-][A-Za-z0-9_-]{0,63}$/.test(v) && !/\d{4,}/.test(v);
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'object', 'embed']);

  /** The page's outline (main, else body): up to 300 elements, 14 deep, as {tag, id?, classes?, depth}. */
  function outline() {
    const nodes = [];
    const walk = (el, depth) => {
      if (!el || nodes.length >= 300 || depth > 14) return;
      const tag = String(el.tagName || '').toLowerCase();
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(tag) || SKIP.has(tag)) return;
      const id = plainName(el.id) ? el.id : '';
      const classes = [...(el.classList || [])].filter(plainName).slice(0, 8);
      nodes.push({tag, ...(id ? {id} : {}), ...(classes.length ? {classes} : {}), depth});
      for (const child of el.children || []) walk(child, depth + 1);
    };
    if (typeof document === 'object') walk(document.querySelector('main') || document.body, 0);
    return nodes;
  }

  globalThis.HyplugFind = {VERSION, KEY, DEFAULTS, valid, merged, use, list, css, one, closest, load, selector, outline, table: () => table};
  if (typeof document === 'object' && document) load(); // a page (not the worker)
})();

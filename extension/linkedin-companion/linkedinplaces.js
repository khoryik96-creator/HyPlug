/*
 * What each place on LinkedIn's pages is (1.26.0), beside where it is
 * (linkedinfind.js): the kind of thing it finds, who may change it, how a
 * read uses it, what a right find looks like, and the companion's own find
 * recipes for the places read by recipe (findrecipe.js).
 *
 * - kind: what one element found is (findcheck.js fits(), the same as the
 *   server's companion_fix_kinds.py): name, line, card, region, control,
 *   field, any.
 * - cls: pin (never served, fixed or healed: it chooses what the companion
 *   presses, scrolls to or types in, or LinkedIn messages; linkedinfind.js
 *   PINNED, a test keeps them equal), owner (decides which person, company
 *   or ad is read: a fix is served only after an owner applies it, and the
 *   companion never heals it by a fallback recipe), auto (every other).
 * - mode: first (one element), all (every element, a list), pairs (label
 *   and value, About's facts), list (selectors tried in order, messages).
 * - scope: the place a scoped place is found in (a result card...);
 *   most: the most elements an all place finds; optional: may well find
 *   nothing on a page that works; expect: what a right find holds
 *   (findcheck.js); fallbackFrom: the first of its own recipes that is a
 *   generic fallback (a read it rescues is told to HyPlug as rescued).
 * - RECIPES: the companion's own recipes, tried in order. READS: the places
 *   each read owns (a fix for a read is only ever asked for its places).
 * - Data only: runs in the worker, in LinkedIn tabs (with the readers) and in
 *   tests. The server mirrors it in pagelocations.json (places, recipes, reads).
 */
(() => {
  const ASIDE = 'aside, nav, header, [role="complementary"], [role="navigation"]';
  // About's facts the companion reads (company.js aboutLabels).
  const LABELS = Object.freeze(['industry', 'industries', 'company size', 'website', 'headquarters']);
  const P = (kind, cls, mode, more = {}) => ({kind, cls, mode, ...more});
  const card = 'card', name = 'name', line = 'line', region = 'region', control = 'control', field = 'field', any = 'any';
  const PLACES = {
    'access.captcha': P(any, 'pin', 'all', {optional: true}),
    'search.primary': P(region, 'owner', 'first'),
    'search.card.standard': P(card, 'auto', 'all', {most: 50}),
    'search.card.lite': P(card, 'auto', 'all', {most: 50, optional: true}),
    'search.card.recruiter': P(card, 'auto', 'all', {most: 50, optional: true}),
    'search.cardName': P(name, 'auto', 'first', {scope: 'search.card.standard', expect: {words: [1, 10]}}),
    'search.pageList': P(region, 'pin', 'all', {most: 6}),
    'search.next': P(control, 'pin', 'all'),
    'search.pagination': P(region, 'pin', 'all', {most: 6}),
    'search.pageButton': P(control, 'pin', 'all', {optional: true}),
    'recruiter.keywords': P(field, 'pin', 'all', {optional: true}),
    'profile.topCard': P(region, 'auto', 'first'),
    'profile.publicLink': P(control, 'auto', 'all', {scope: 'profile.topCard', optional: true}),
    'profile.name': P(name, 'auto', 'first', {expect: {words: [1, 10], named: true}}),
    'job.panel': P(region, 'auto', 'all', {most: 6}),
    'job.title': P(name, 'auto', 'all', {scope: 'job.panel', expect: {words: [1, 16], not: ['about the job']}}),
    'job.company': P(name, 'auto', 'all', {scope: 'job.panel'}),
    'job.location': P(line, 'auto', 'all', {scope: 'job.panel'}),
    'job.description': P(region, 'auto', 'all', {scope: 'job.panel', most: 6}),
    'job.descriptionAnywhere': P(region, 'auto', 'all', {most: 6, optional: true}),
    'job.posted': P(any, 'auto', 'first', {scope: 'job.panel', optional: true}),
    'job.postedAgo': P(line, 'auto', 'all', {optional: true}),
    'job.workspace': P(region, 'auto', 'first'),
    'job.about': P(region, 'owner', 'all', {most: 6}),
    'job.verified': P(any, 'auto', 'all', {optional: true}),
    'job.notHeader': P(any, 'owner', 'all', {optional: true}),
    'jobs.list': P(region, 'auto', 'all', {most: 6}),
    'jobs.scroller': P(region, 'pin', 'all', {most: 6}),
    'jobs.pagination': P(region, 'pin', 'all', {most: 6}),
    'jobs.nextButton': P(control, 'pin', 'all'),
    'jobs.activePage': P(control, 'pin', 'all', {optional: true}),
    'jobs.modernCard': P(card, 'auto', 'all', {scope: 'jobs.list', most: 50}),
    'jobs.modernCardFor': P(card, 'owner', 'all', {optional: true}),
    'jobs.card': P(card, 'auto', 'all', {scope: 'jobs.list', most: 50}),
    'jobs.cardTitle': P(name, 'auto', 'all', {scope: 'jobs.card', expect: {words: [1, 16], not: ['about the job']}}),
    'jobs.cardCompany': P(name, 'auto', 'all', {scope: 'jobs.card'}),
    'jobs.cardLocation': P(line, 'auto', 'all', {scope: 'jobs.card'}),
    'jobs.header': P(region, 'auto', 'first', {optional: true}),
    'jobs.locationField': P(field, 'pin', 'all'),
    'company.header': P(region, 'owner', 'all', {optional: true}),
    'company.primary': P(region, 'owner', 'first'),
    'company.card': P(card, 'auto', 'all', {most: 50}),
    'company.cardNested': P(card, 'auto', 'all', {most: 50, optional: true}),
    'company.cardName': P(name, 'auto', 'first', {scope: 'company.card', expect: {chars: [1, 100]}}),
    'company.cardSubtitle': P(line, 'auto', 'first', {scope: 'company.card'}),
    'company.notResults': P(any, 'owner', 'all', {optional: true}),
    'hr.toolbar': P(region, 'pin', 'first'),
    'hr.popover': P(any, 'pin', 'all', {optional: true}),
    'hr.locationField': P(field, 'pin', 'all', {optional: true}),
    'hr.card': P(card, 'owner', 'all', {most: 50}),
    'hr.cardNested': P(card, 'owner', 'all', {most: 50, optional: true}),
    'hr.cardName': P(name, 'owner', 'first', {scope: 'hr.card', expect: {words: [1, 10]}}),
    'hr.cardTitle': P(line, 'auto', 'first', {scope: 'hr.card'}),
    'hr.cardPlace': P(line, 'auto', 'first', {scope: 'hr.card'}),
    'experience.section': P(region, 'pin', 'first'),
    'experience.details': P(region, 'auto', 'all', {most: 6}),
    'experience.detailsTop': P(any, 'auto', 'all'),
    'experience.emptyAnchor': P(any, 'auto', 'all', {optional: true}),
    'experience.legacy': P(region, 'auto', 'first', {optional: true}),
    'experience.card': P(any, 'auto', 'all', {scope: 'experience.details'}),
    'experience.legacyCard': P(any, 'auto', 'all', {optional: true}),
    'experience.caption': P(line, 'auto', 'all', {scope: 'experience.card'}),
    'experience.roleDates': P(line, 'auto', 'all', {scope: 'experience.card'}),
    'experience.legacyCaption': P(line, 'auto', 'all', {scope: 'experience.legacyCard', optional: true}),
    'pdf.clickable': P(any, 'pin', 'all'),
    'pdf.elsewhere': P(any, 'pin', 'all', {optional: true}),
    'pdf.menuItem': P(control, 'pin', 'all'),
    'messages.link': P(control, 'pin', 'list'),
    'messages.fileButton': P(control, 'pin', 'list'),
    'messages.card': P(card, 'pin', 'list'),
    'messages.fileName': P(name, 'pin', 'list', {scope: 'messages.card'}),
    'messages.bubble': P(region, 'pin', 'list'),
    'messages.thread': P(region, 'pin', 'list'),
    'messages.bubbleTitle': P(name, 'pin', 'list', {scope: 'messages.bubble'}),
    'messages.title': P(name, 'pin', 'list', {scope: 'messages.thread'}),
    // Read by recipe (1.26.0): a company's About page and People page, Experience's heading, a people search's card.
    'company.heading': P(any, 'owner', 'first', {expect: {chars: [1, 100]}}),
    'about.name': P(name, 'auto', 'first', {fallbackFrom: 2, expect: {chars: [1, 100], not: ['overview', 'about'], aside: false}}),
    'about.facts': P(line, 'auto', 'pairs', {fallbackFrom: 2, expect: {labels: {set: LABELS, min: 1}, aside: false}}),
    'about.overview': P(any, 'auto', 'first', {fallbackFrom: 2, optional: true, expect: {aside: false}}),
    'experience.heading': P(line, 'auto', 'first', {fallbackFrom: 1}),
    'hr.person.first': P(line, 'owner', 'first', {scope: 'hr.card'}),
    'hr.person.link': P(any, 'owner', 'first', {scope: 'hr.card', expect: {link: 'in', itself: true}}),
    'hr.person.name': P(name, 'owner', 'first', {scope: 'hr.card', expect: {words: [1, 10], named: true, line: true, not: ['connect', 'message', 'follow']}}),
    'hr.person.title': P(line, 'auto', 'first', {scope: 'hr.card', expect: {line: true}}),
    'hr.person.place': P(line, 'auto', 'first', {scope: 'hr.card', optional: true, expect: {line: true}}),
  };

  const R = (from, steps, value) => ({v: 1, from, steps, ...(value ? {value} : {})});
  const firstP = [{find: 'p'}, {keep: 'visible'}, {nth: 0}];
  const nthP = n => R('scope', [{find: 'p'}, {keep: 'visible'}, {nth: n}]);
  const RECIPES = {
    // The company's name: the older page's heading, the newer one's top card (1.25.2), else the first heading of the
    // page's own column that names something (not "Overview" or "About").
    'about.name': [
      R('main', [{find: 'h1'}, {keep: 'visible'}]),
      R('main', [{find: '[componentkey^="pages.topCard"] h2'}, {keep: 'visible'}, {outside: ASIDE}]),
      R('main', [{find: 'h1, h2, [role="heading"]'}, {outside: ASIDE}, {keep: 'visible'}, {named: true}, {nth: 0}]),
    ],
    // The facts: the older page's list (dt, dd); the newer one's label paragraph with its value in the first paragraph
    // of the part after the label's own (1.25.2); else any label-like element named as a fact, with what follows it, or a part labelled so, with what it holds.
    'about.facts': [
      R('main', [{find: 'dl > dt'}], [{next: 'dd'}, {keep: 'visible'}]),
      R('main', [{find: 'p'}, {text: LABELS}, {keep: 'visible'}, {outside: ASIDE}], [{part: 3}, {next: '*'}, {find: 'p'}, {keep: 'visible'}, {nth: 0}]),
      R('main', [{find: 'dt, p, span, h3, [role="term"]'}, {text: LABELS}, {outside: ASIDE}, {keep: 'visible'}],
        [{part: 4}, {next: 'dd, [role="definition"], p, a, span'}, {keep: 'visible'}, {nth: 0}]),
      R('main', [{find: 'div[aria-label], li[aria-label], dd[aria-label]'}, {label: LABELS}, {outside: ASIDE}, {keep: 'visible'}],
        [{find: 'dd, p, span, a'}, {keep: 'visible'}, {nth: 0}]),
    ],
    // The overview: a section headed "Overview" (older page), else the first paragraph of the part after that heading.
    'about.overview': [
      R('main', [{find: 'section > h2'}, {text: ['overview']}, {up: 'section', max: 1}, {find: 'p'}, {nth: 0}]),
      R('main', [{find: 'h2'}, {text: ['overview']}, {outside: ASIDE}, {part: 3}, {next: '*'}, {find: 'p'}, {keep: 'visible'}, {nth: 0}]),
      R('main', [{find: 'h2, h3, [role="heading"]'}, {text: ['overview']}, {outside: ASIDE}, {part: 4}, {next: '*'}, {find: 'p, span'},
        {keep: 'visible'}, {nth: 0}]),
    ],
    // A company's People page: its heading (the company's name), in the newer page's top card (1.25.3) or the older one's.
    'company.heading': [
      R('document', [{find: '[componentkey^="pages.topCard"]'}, {outside: ASIDE}, {keep: 'visible'}, {nth: 0}, {find: 'h1, h2'}, {keep: 'visible'}]),
      R('document', [{find: 'main h1, h1'}, {keep: 'visible'}]),
    ],
    // A profile's Experience heading (its section, on the profile itself).
    'experience.heading': [
      R('document', [{find: 'main h2, h2'}, {keep: 'visible'}, {text: ['experience']}]),
      R('document', [{find: 'h2, h3, [role="heading"]'}, {keep: 'visible'}, {text: ['experience']}]),
    ],
    // A people search's result card (December 2026, companion 1.23.3): its first line, the profile's link in or around
    // it, the name (a "link" span in that line), then the title and the place.
    'hr.person.first': [R('scope', firstP)],
    'hr.person.link': [
      R('scope', [...firstP, {find: 'a[href*="/in/"]'}, {nth: 0}]),
      R('scope', [...firstP, {up: 'a[href*="/in/"]', max: 12}]),
    ],
    'hr.person.name': [R('scope', [...firstP, {find: '[role="link"]'}, {keep: 'visible'}, {nth: 0}])],
    'hr.person.title': [nthP(1)],
    'hr.person.place': [nthP(2)],
  };

  const keys = Object.keys(PLACES);
  const starting = (...prefixes) => keys.filter(k => prefixes.some(p => k.startsWith(p)));
  const READS = {
    profile: starting('profile.'),
    experience: starting('experience.').filter(k => k !== 'experience.section'),
    profile_pdf: starting('pdf.'),
    company_people: ['company.heading', 'company.header'],
    company_about: ['about.name', 'about.facts', 'about.overview'],
    company_search: ['company.primary', 'company.card', 'company.cardNested', 'company.cardName', 'company.cardSubtitle', 'company.notResults'],
    people_search: ['search.primary', 'hr.card', 'hr.cardNested', 'hr.cardName', 'hr.cardTitle', 'hr.cardPlace', ...starting('hr.person.'),
      'hr.toolbar', 'search.pageList'],
    recruiter: [...starting('search.card.'), 'search.cardName', ...starting('profile.')],
    job_search: starting('jobs.').filter(k => PLACES[k].cls !== 'pin'),
    job_ad: starting('job.'),
  };

  const freeze = value => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  globalThis.HyplugPlaces = freeze({PLACES, RECIPES, READS, ASIDE, LABELS});
})();

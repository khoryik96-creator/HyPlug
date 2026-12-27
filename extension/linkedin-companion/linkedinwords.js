/*
 * LinkedIn's own words (1.26.0, moved out of pagesample.js): the words a
 * private page sample keeps (pagesample.js), the words a served find recipe's
 * text steps may use (findrecipe.js), and what "not only LinkedIn's words"
 * means (a name, findcheck.js and readchecks.js).
 *
 * - WORDS: LinkedIn's words, kept in every sample. WORDS2 (1.26.0): the
 *   About page's labels, kept only for a HyPlug that announced it takes them
 *   (its answer's heal block): an older server refuses a sample holding a word
 *   it does not know, and drops it silently.
 * - Kept equal to the server's samplewords.json ("words" and "words2"; a test).
 * - Runs in the worker (importScripts), in LinkedIn tabs (put in with the
 *   readers and before pagesample.js) and in tests. Data only, but for
 *   suggested(): what LinkedIn suggests in the page's main column (1.27.0).
 */
(() => {
  const WORDS = new Set([
    'a', 'about', 'actions', 'actively', 'activity', 'add', 'ago', 'all', 'an', 'and', 'applicants', 'applied', 'apply',
    'are', 'at', 'attachment', 'back', 'button', 'by', 'cancel', 'categories', 'clear', 'close', 'collapse', 'companies',
    'company', 'connect', 'connected', 'connection', 'connections', 'contact', 'contract', 'current', 'currently', 'day',
    'days', 'degree', 'delete', 'description', 'dismiss', 'done', 'download', 'easy', 'edit', 'education', 'employees',
    'expand', 'experience', 'featured', 'file', 'files', 'filter', 'filters', 'follow', 'followers', 'following', 'for',
    'freelance', 'from', 'full-time', 'highlights', 'hiring', 'home', 'hour', 'hours', 'hybrid', 'in', 'industries',
    'industry', 'info', 'insights', 'interests', 'internship', 'invitation', 'invite', 'is', 'job', 'jobs', 'join',
    'keyword', 'keywords', 'language', 'less', 'list', 'lite', 'loading', 'location', 'locations', 'logo', 'menu',
    'message', 'messages', 'messaging', 'minute', 'minutes', 'month', 'months', 'mutual', 'my', 'network', 'new', 'next',
    'no', 'notifications', 'of', 'on', 'on-site', 'open', 'options', 'or', 'page', 'part-time', 'past', 'pdf', 'pending',
    'people', 'photo', 'post', 'posted', 'posts', 'premium', 'present', 'previous', 'profile', 'profiles', 'promoted',
    'recent', 'recommendations', 'recruiter', 'relevance', 'remote', 'reposted', 'reset', 'result', 'results', 'save',
    'saved', 'schools', 'search', 'see', 'select', 'selected', 'self-employed', 'send', 'sent', 'service', 'services',
    'show', 'sign', 'skills', 'sort', 'the', 'this', 'to', 'today', 'verified', 'view', 'viewed', 'week', 'weeks', 'with',
    'withdraw', 'year', 'years', 'yesterday', 'you', 'your', '1st', '2nd', '3rd', '3rd+', 'attach', 'chat', 'city', 'content',
    'conversation', 'dialog', 'go', 'load', 'main', 'navigation', 'note', 'pagination', 'primary', 'public', 'reply', 'thread',
    'title', 'toolbar', 'write',
  ]);
  // The About page's labels (1.26.0): kept only for a HyPlug whose answer says it takes them.
  const WORDS2 = new Set(['website', 'headquarters', 'overview', 'size', 'founded', 'specialties', 'type', 'associated', 'members']);
  // Months: kept only beside a year, a small number or "Present" (May Lim is a name; May 2021 a date).
  const MONTHS = new Set(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january',
    'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);
  // Words that can also be someone's name ("Rahul More", "Mo Wei"): kept on their own, a unit of time after a number
  // ("3 mos"), and "more" or "me" beside one of a few of LinkedIn's words ("Show more", "About me"); "More" on its own.
  const NAMELIKE = new Set(['more', 'mo', 'mos', 'yr', 'yrs', 'me']);

  /** A phrase a served recipe may compare text with: 1 to 4 lower-case words, each one of LinkedIn's (WORDS or WORDS2). */
  const PHRASE = /^[a-z0-9+'-]+(?: [a-z0-9+'-]+){0,3}$/;
  const phrase = p => typeof p === 'string' && PHRASE.test(p) && p.split(' ').every(w => WORDS.has(w) || WORDS2.has(w));

  /**
   * Whether a word is LinkedIn's, not someone's: one of its words, a month or a name-like word, or a number (never a
   * name). A sample's shape ("Aa·5") or asked value ({{company}}) is not.
   */
  function linkedins(word) {
    const core = String(word).replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, '');
    if (!core) return true;
    if (/^\{\{(?:company|country|keywords)\}\}$/.test(word) || /^[Aa0L#]{1,4}·\d{1,3}$/.test(core)) return /^0·\d{1,3}$/.test(core);
    const lower = core.toLowerCase();
    return /^\d+$/.test(core) || WORDS.has(lower) || WORDS2.has(lower) || MONTHS.has(lower) || NAMELIKE.has(lower);
  }

  const SUGGESTS = /\balso (?:viewed|follow|followed)\b|\byou (?:may|might) (?:also )?(?:know|like|be interested)\b|\b(?:similar|affiliated|suggested|recommended) (?:pages|people|profiles|companies|jobs)\b|\b(?:pages|people|profiles|companies|jobs) for you\b/i;
  /**
   * Whether something in scope is one LinkedIn suggests: a test (el) for the parts under a heading that says so ("People
   * also viewed") and stands in a block of their own, holding none of what comes before it (1.27.0). For today's
   * readers, which took such cards in the results' column for results.
   */
  function suggested(scope, items) {
    const parts = [];
    for (const head of scope.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')) {
      const said = String(head.innerText || '').replace(/\s+/g, ' ').trim();
      if (said.length > 60 || !SUGGESTS.test(said) || items.some(el => el.contains(head))) continue;
      let part = null; // the largest block around the heading that begins with it
      for (let up = head.parentElement; up && up !== scope && !items.some(el => up.contains(el) && head.compareDocumentPosition(el) & 2); up = up.parentElement) part = up;
      if (part) parts.push(part);
    }
    // LinkedIn may write the same as the part's own name, for screen readers.
    for (const part of scope.querySelectorAll('[aria-label]')) if (SUGGESTS.test(part.getAttribute('aria-label')) && !items.some(el => el.contains(part))) parts.push(part);
    return el => parts.some(part => part.contains(el));
  }

  globalThis.HyplugWords = {suggested, WORDS, WORDS2, MONTHS, NAMELIKE, PHRASE, phrase, linkedins};
})();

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
 *   readers and before pagesample.js) and in tests. Data only.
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

  globalThis.HyplugWords = {WORDS, WORDS2, MONTHS, NAMELIKE, PHRASE, phrase, linkedins};
})();

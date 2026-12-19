/*
 * A private sample of a LinkedIn page a read failed on (1.207.0), for HyPlug's
 * early warning: what the page is made of, so a developer (or HyPlug's
 * suggested fix) can see what LinkedIn changed, with nothing personal in it.
 *
 * - The page's elements (its main part, else the body, an open dialog or
 *   pop-up, and up to 3 places the read looked for outside them, such as Find
 *   HR's filter bar), up to 1500 of them and 80 KB, each as {tag, depth,
 *   attrs?, text?}.
 * - Attributes kept: role, aria-*, componentkey, data-test*, data-testid,
 *   data-view-name, data-live-test*, data-urn, id and for (dropped when they
 *   hold a long number or a coded id, such as a member's "ACoAAB…"), type,
 *   name, itemprop, tabindex, popover, download
 *   (that it is there), class (LinkedIn's class names, no long numbers). A
 *   link becomes the kind of page it goes to ("/in/*", "/company/<its page>",
 *   "/dms/*", "/search/results/people/"; any other site: "external"). Labels
 *   (aria-label, placeholder, title, alt) and text keep only LinkedIn's own
 *   words (WORDS: People, Current companies, Connect, Next, Present...) and
 *   the values HyPlug asked the read for, as {{company}}, {{country}} and
 *   {{keywords}}; every other word becomes its shape ("Aa·3": a capital,
 *   then small letters, 3 long). Never a name, title, message, email, phone
 *   number or profile's address; a text that looks like money or a phone
 *   number is one shape. A month is kept only beside a year ("May 2021"), a
 *   word that can be a name ("More", "Mo") only beside LinkedIn's own words.
 * - keys: the page locations (linkedinfind.js) the read looked for.
 * - HyPlug's server checks a sample again before keeping it
 *   (backend/internal/modules/companion/domain_sample.go, the same WORDS in
 *   samplewords.json: a test keeps them equal).
 * - Put into the tab only when a read failed (worker.js), run in the tab.
 */
(() => {
  const MAX = {nodes: 1500, bytes: 80 * 1024, depth: 60, children: 25, text: 300, classes: 16, keys: 60, dialogs: 3, places: 3};
  // LinkedIn's own words, kept in labels and text (lower case). Kept equal to the server's samplewords.json (a test).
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
  // Months: kept only beside a year, a small number or "Present" (May Lim is a name; May 2021 a date).
  const MONTHS = new Set(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'january',
    'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);
  // Words that can also be someone's name ("Rahul More", "Mo Wei"): kept on their own, a unit of time after a number
  // ("3 mos"), and "more" or "me" beside one of a few of LinkedIn's words ("Show more", "About me"); "More" on its own.
  const NAMELIKE = new Set(['more', 'mo', 'mos', 'yr', 'yrs', 'me']);
  const UNITS = new Set(['mo', 'mos', 'yr', 'yrs']);
  const BESIDE = new Set(['show', 'see', 'view', 'load', 'less', 'about', 'actions', 'options', 'filters']);
  const ASKED = ['company', 'country', 'keywords'];
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'head', 'title', 'base']);
  const LEAF = new Set(['svg', 'iframe', 'img', 'video', 'audio', 'canvas', 'object', 'embed', 'picture', 'input', 'textarea', 'select', 'math']);
  const LABELS = new Set(['aria-label', 'aria-description', 'aria-roledescription', 'aria-placeholder', 'aria-valuetext', 'placeholder', 'title', 'alt']);
  const IDREFS = new Set(['aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-owns', 'aria-activedescendant', 'aria-details', 'aria-errormessage', 'aria-flowto']);
  const PRESENCE = new Set(['popover', 'download', 'disabled', 'hidden', 'readonly', 'required', 'multiple']);
  const PUNCT = /^[\p{P}\p{S}]+$/u;
  const MONEY = /\b(?:RM|MYR|SGD|USD|EUR|GBP|INR|IDR|PHP|THB|HKD|AUD|CNY|salary|per (?:month|annum|year|hour))\b|[$€£¥₹]|\/(?:mo|month|yr|year|hr)\b/i;
  // A phone number: 8 digits or more in a row of digits, spaces and dashes (not a year to a year, "2019 - 2021").
  const phone = text => (text.match(/\+?\d[\d\s().-]{6,}\d/g) || [])
    .some(m => (m.match(/\d/g) || []).length >= 8 && !/^(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}$/.test(m.trim()));

  /** A word's shape: its kinds of letter in order (A capital, a small, 0 digit, L another script, # other), and its length. */
  function shape(word) {
    let kinds = '';
    for (const ch of word) {
      const k = /[A-Z]/.test(ch) ? 'A' : /[a-z]/.test(ch) ? 'a' : /[0-9]/.test(ch) ? '0' : /\p{L}/u.test(ch) ? 'L' : '#';
      if (!kinds.endsWith(k)) kinds += k;
    }
    return `${kinds.slice(0, 4) || '#'}·${Math.min([...word].length, 999)}`;
  }

  const year = w => /^(?:19[5-9]\d|20[0-4]\d)$/.test(w);
  const small = w => /^\d{1,2}$/.test(w);

  /** What HyPlug asked the read for ({company, country, keywords}): each value, and each part of a keywords list, longest first. */
  function askedValues(asked) {
    const out = [];
    for (const name of ASKED) {
      const value = typeof asked?.[name] === 'string' ? asked[name].replace(/\s+/g, ' ').trim().slice(0, 2000) : '';
      if (value.length >= 2 && value.length <= 300) out.push([value, name]);
      if (name === 'keywords') {
        for (const part of value.split(/,|\bOR\b|\bAND\b|[()"]/).slice(0, 40)) {
          if (part.trim().length >= 3 && part.trim().length <= 300) out.push([part.trim(), name]);
        }
      }
    }
    return out.sort((a, b) => b[0].length - a[0].length);
  }

  /** Text (or a label) with only LinkedIn's words and the asked values ({{company}}...) left: every other word as its shape. */
  function scrubText(value, asked = {}) {
    let text = String(value ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (MONEY.test(text) || phone(text)) return shape(text);
    for (const [v, name] of askedValues(asked)) {
      text = text.replace(new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ` {{${name}}} `);
    }
    const tokens = text.split(' ').filter(Boolean).map(token => {
      if (/^\{\{(?:company|country|keywords)\}\}$/.test(token)) return {out: token, kind: 'asked'};
      const m = /^([\p{P}\p{S}]*)(.*?)([\p{P}\p{S}]*)$/u.exec(token);
      const [, lead, core, tail] = m || ['', '', token, ''];
      if (!core) return {out: PUNCT.test(token) ? token.slice(0, 3) : '', kind: 'punct'};
      return {lead: lead.slice(0, 3), core, tail: tail.slice(0, 3), lower: core.toLowerCase()};
    });
    const dateWord = t => t && t.core && (year(t.core) || small(t.core) || t.lower === 'present');
    const out = tokens.map((t, i) => {
      if (t.kind) return t.out;
      const before = tokens[i - 1], after = tokens[i + 1];
      let keep = WORDS.has(t.lower) || year(t.core) || small(t.core);
      if (MONTHS.has(t.lower)) keep = dateWord(before) || dateWord(after);
      if (NAMELIKE.has(t.lower)) {
        keep = (tokens.length === 1 && t.lower === 'more') || (UNITS.has(t.lower) ? !!before?.core && small(before.core) : BESIDE.has(before?.lower) || BESIDE.has(after?.lower));
      }
      return `${t.lead}${keep ? t.core : shape(t.core)}${t.tail}`;
    });
    // Cut between words, never inside one: part of a word is no word HyPlug's server takes, and it would refuse the
    // whole sample (1.207.1).
    let kept = '';
    for (const word of out.filter(Boolean)) {
      const next = kept ? `${kept} ${word}` : word;
      if (next.length > MAX.text) break;
      kept = next;
    }
    return kept;
  }

  /** A link as the kind of page it goes to: never a person's address, a message or a query. */
  function scrubHref(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    if (raw.startsWith('#')) return '#';
    let u;
    try { u = new URL(raw, 'https://www.linkedin.com/'); } catch { return 'external'; }
    if (!/^https?:$/.test(u.protocol)) return u.protocol === 'mailto:' || u.protocol === 'tel:' ? 'external' : '#';
    if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return 'external';
    const origin = /^\/\//.test(raw) || /^https?:/i.test(raw) ? 'https://www.linkedin.com' : '';
    const path = u.pathname;
    let kind;
    const company = /^\/company\/([a-z0-9-]{1,100})(?:\/|$)/i.exec(path);
    const search = /^\/search\/results\/([a-z-]{1,30})\/?/i.exec(path);
    const top = /^\/([a-z-]{1,30})(?:\/|$)/i.exec(path);
    if (/^\/in\//i.test(path)) kind = '/in/*';
    else if (company && !/\d{4,}/.test(company[1])) kind = `/company/${company[1].toLowerCase()}/`;
    else if (company) kind = '/company/*';
    else if (search) kind = `/search/results/${search[1].toLowerCase()}/`;
    else if (/^\/dms\//i.test(path)) kind = '/dms/*';
    else if (path === '/' || !path) kind = '/';
    else if (top && ['jobs', 'messaging', 'feed', 'mynetwork', 'talent', 'sales', 'school', 'notifications', 'help', 'learning', 'premium', 'my-items', 'groups', 'events', 'pulse', 'posts', 'showcase'].includes(top[1].toLowerCase())) kind = `/${top[1].toLowerCase()}/*`;
    else kind = '/*';
    return origin + kind;
  }

  // A coded id: a part mixing letters and digits, or a LinkedIn member's id ("ACoAAB…", which opens their profile).
  const MEMBER = /ACoA[A-Za-z0-9_-]{4,}/g;
  const coded = v => /ACoA[A-Za-z0-9_-]{4,}/.test(v) || (v.match(/[A-Za-z0-9]{6,}/g) || []).some(p => /\d/.test(p) && /[A-Za-z]/.test(p));

  /**
   * An id (or for): as it is, unless it is not a plain name, holds a long number or is coded (1.23.3: LinkedIn names a
   * result "SearchResultsACoAAB…" after the member it shows), any of which could stand for someone.
   */
  const scrubId = v => (typeof v === 'string' && /^[A-Za-z_-][A-Za-z0-9_:.-]{0,79}$/.test(v) && !/\d{4,}/.test(v) && !coded(v) ? v : null);

  /**
   * A key-like value (componentkey, data-test*, data-urn...): long numbers become zeros of their length, a part mixing
   * letters and digits (a coded id) becomes "~"; one with spaces or other characters is read as text.
   */
  function scrubKey(v, asked) {
    const value = String(v ?? '');
    if (!value) return '';
    const masked = value.replace(MEMBER, '~').replace(/\d{4,}/g, d => '0'.repeat(Math.min(d.length, 24)))
      .replace(/[A-Za-z0-9]{6,}/g, part => (/\d/.test(part) && /[A-Za-z]/.test(part) ? '~' : part));
    return /^[A-Za-z0-9_:.,()~/-]{1,200}$/.test(masked) ? masked : scrubText(value, asked);
  }

  const plainClass = c => /^[A-Za-z_-][A-Za-z0-9_-]{0,63}$/.test(c) && !/\d{4,}/.test(c);

  /** One element's attributes, scrubbed: those not kept are left out. */
  function attrsOf(el, tag, asked) {
    const out = {};
    for (const {name: rawName, value} of [...(el.attributes || [])].slice(0, 60)) {
      const name = String(rawName).toLowerCase();
      if (!/^[a-z][a-z0-9-]{0,40}$/.test(name)) continue;
      let kept = null;
      if (name === 'class') {
        const classes = String(value).split(/\s+/).filter(plainClass).slice(0, MAX.classes);
        kept = classes.length ? classes.join(' ') : null;
      } else if (name === 'id' || name === 'for') kept = scrubId(value);
      else if (name === 'role') kept = /^[a-z]{1,30}(?: [a-z]{1,30}){0,2}$/.test(value) ? value : null;
      else if (name === 'href') kept = scrubHref(value) || null;
      else if (name === 'src') { // a frame's: the kind of page it goes to (none: no src, 1.207.1)
        const where = tag === 'iframe' ? scrubHref(value) : '';
        kept = where ? where + (/captcha/i.test(value) ? '#captcha' : '') : null;
      }
      else if (LABELS.has(name)) kept = scrubText(value, asked) || (value === '' ? '' : null);
      else if (IDREFS.has(name)) kept = String(value).split(/\s+/).map(scrubId).filter(Boolean).slice(0, 4).join(' ') || null;
      else if (name.startsWith('aria-')) kept = /^[a-z0-9-]{0,30}$/.test(value) ? value : scrubText(value, asked);
      else if (name === 'componentkey' || name === 'data-testid' || name === 'data-view-name' || name === 'data-urn' ||
               name.startsWith('data-test') || name.startsWith('data-live-test')) kept = scrubKey(value, asked);
      else if (name === 'type' || name === 'itemprop' || name === 'name') kept = /^[A-Za-z_-][A-Za-z0-9_-]{0,40}$/.test(value) ? value : null;
      else if (name === 'tabindex') kept = /^-?\d{1,2}$/.test(value) ? value : null;
      else if (PRESENCE.has(name)) kept = '';
      if (kept !== null && kept !== undefined) out[name] = kept;
    }
    return out;
  }

  /** The element's own text (its text nodes, not its children's), scrubbed. */
  function ownText(el, asked) {
    let text = '';
    for (const n of el.childNodes || []) if (n.nodeType === 3) text += ' ' + n.nodeValue;
    return text.trim() ? scrubText(text.slice(0, 2000), asked) : '';
  }

  /**
   * The page's sample: {v, nodes, keys, cut}. asked: what HyPlug asked the read for ({company, country, keywords});
   * keys: the page locations the read looked for.
   */
  function sample(asked = {}, keys = []) {
    const nodes = [];
    let bytes = 0, cut = false;
    const add = node => {
      const size = JSON.stringify(node).length + 1;
      if (nodes.length >= MAX.nodes || bytes + size > MAX.bytes) { cut = true; return false; }
      nodes.push(node); bytes += size; return true;
    };
    const walk = (el, depth) => {
      if (cut || !el || depth > MAX.depth) return;
      const tag = String(el.tagName || '').toLowerCase();
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(tag) || SKIP.has(tag)) return;
      const node = {tag, depth};
      const attrs = attrsOf(el, tag, asked);
      if (Object.keys(attrs).length) node.attrs = attrs;
      const text = LEAF.has(tag) ? '' : ownText(el, asked);
      if (text) node.text = text;
      if (!add(node) || LEAF.has(tag)) return;
      let children = 0;
      for (const child of el.children || []) {
        if (children++ >= MAX.children) break;
        walk(child, depth + 1);
      }
    };
    const looked = [...new Set((Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string' && /^[a-z][A-Za-z0-9.]{0,63}$/.test(k)))].slice(0, MAX.keys);
    if (typeof document === 'object' && document) {
      const root = document.querySelector('main') || document.body;
      // An open dialog or pop-up outside it (a filter's choices): what the read was looking at.
      const open = [...document.querySelectorAll('[role="dialog"], [popover], [aria-modal="true"]')]
        .filter(d => root && !root.contains(d) && !d.closest('[role="dialog"] [role="dialog"]')).slice(0, MAX.dialogs);
      // A place the read looked for that is outside both (1.23.3: Find HR's filter bar is above LinkedIn's main part),
      // first: it is small and the read stopped at it.
      const outside = [];
      for (const key of looked) {
        let el = null;
        try { el = globalThis.HyplugFind?.one?.(document, key) || null; } catch { el = null; }
        if (outside.length >= MAX.places || !el || !root || el === document.body || el === document.documentElement) continue;
        const apart = n => n !== el && !n.contains(el) && !el.contains(n);
        if (apart(root) && open.every(apart) && outside.every(apart)) outside.push(el);
      }
      for (const el of outside) walk(el, 0);
      walk(root, 0);
      for (const d of open) walk(d, 0);
    }
    return {v: 1, nodes, keys: looked, cut};
  }

  globalThis.HyplugSample = {sample, scrubText, scrubHref, scrubKey, shape, WORDS, MONTHS, NAMELIKE, MAX};
})();

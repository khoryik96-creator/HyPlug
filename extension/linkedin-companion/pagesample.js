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
 * - 1.26.0: a company's page is "/company/*" (never its name); an element
 *   not drawn whose parent is gets hidden="" (so a recipe's "visible" means
 *   the same in the sample as on the page); of more than 25 children, the
 *   first 20 and up to 5 holding what the read found are kept first. For a
 *   HyPlug that takes them (how: {words2, found}): the About page's labels
 *   (LinkedIn's words, WORDS2) and found, the nodes each place found (a
 *   place looked for by selector, whose find is not kept, found again by
 *   the page's own table; never a pinned place).
 * - HyPlug's server checks a sample again before keeping it
 *   (backend/internal/modules/companion/domain_sample.go, the same WORDS in
 *   samplewords.json, linkedinwords.js: a test keeps them equal).
 * - Put into the tab (after linkedinwords.js) when a read failed, or HyPlug
 *   asked for a rescued, doubted or worked one (pagelocations.js).
 */
(() => {
  const MAX = {nodes: 1500, bytes: 80 * 1024, depth: 60, children: 25, text: 300, classes: 16, keys: 60, dialogs: 3, places: 3};
  // LinkedIn's own words (linkedinwords.js, put in before this): kept in labels and text (lower case).
  const {WORDS, WORDS2, MONTHS, NAMELIKE} = globalThis.HyplugWords;
  let more = null; // WORDS2 while a sample for a HyPlug that takes them is made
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
      let keep = WORDS.has(t.lower) || !!more?.has(t.lower) || year(t.core) || small(t.core);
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

  // A company's page in a sample (1.26.0): "/company/*", never which company (its address names it).
  const anyCompany = where => where.replace(/^((?:https:\/\/www\.linkedin\.com)?)\/company\/[a-z0-9-]{1,100}\/$/, '$1/company/*');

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
      else if (name === 'href') kept = anyCompany(scrubHref(value)) || null;
      else if (name === 'src') { // a frame's: the kind of page it goes to (none: no src, 1.207.1)
        const where = tag === 'iframe' ? anyCompany(scrubHref(value)) : '';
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

  // Drawn: it has boxes and is not hidden (as a recipe's "visible", findrecipe.js).
  const drawn = el => {
    try { return !!el?.getClientRects?.().length && (typeof getComputedStyle !== 'function' || getComputedStyle(el).visibility !== 'hidden'); } catch { return true; }
  };
  /** The children to keep (in order): the first 20, then up to 5 holding what the read found, then the next in order, 25 in all. */
  function kept(el, holds) {
    const all = [...(el.children || [])];
    if (all.length <= MAX.children) return all;
    const keep = new Set(all.slice(0, 20));
    for (const c of all.slice(20)) if (keep.size < MAX.children && holds(c)) keep.add(c);
    for (const c of all.slice(20)) if (keep.size < MAX.children) keep.add(c);
    return all.filter(c => keep.has(c));
  }

  /**
   * What places the read looked for by selector (list, css: nothing kept of what they found) find on the page now, by
   * the page's own table (peek): a first place the first element its first finding selector finds, an all place or
   * one found in each card (scope) every element its selectors find, 40 at most. Never a pinned place.
   */
  function again(keys) {
    const F = globalThis.HyplugFind, P = globalThis.HyplugPlaces?.PLACES || {};
    const out = {};
    if (!F?.peek || typeof document !== 'object' || !document) return out;
    for (const key of keys) {
      if (F.PINNED?.includes(key) || !Object.hasOwn(F.DEFAULTS || {}, key)) continue;
      const many = P[key]?.mode === 'all' || !!P[key]?.scope, els = [];
      let sels = [];
      try { sels = F.peek(key).filter(s => !s.includes('{id}')); } catch { sels = []; }
      for (const s of sels) {
        let got = [];
        try { got = many ? [...document.querySelectorAll(s)] : [document.querySelector(s)].filter(Boolean); } catch { got = []; }
        for (const el of got) if (!els.includes(el) && els.length < 40) els.push(el);
        if (!many && els.length) break;
      }
      if (els.length) out[key] = els;
    }
    return out;
  }

  /**
   * The page's sample: {v, nodes, keys, cut, found?}. asked: what HyPlug asked the read for ({company, country,
   * keywords}); keys: the page locations the read looked for; how (1.26.0): {words2, found} for a HyPlug that takes them.
   */
  function sample(asked = {}, keys = [], how = {}) {
    const nodes = [];
    let bytes = 0, cut = false;
    more = how?.words2 === true ? WORDS2 : null;
    const add = node => {
      const size = JSON.stringify(node).length + 1;
      if (nodes.length >= MAX.nodes || bytes + size > MAX.bytes) { cut = true; return false; }
      nodes.push(node); bytes += size; return true;
    };
    // What the read's places found (linkedinfind.js found): each element's places, and the node it became.
    let finds = {};
    try { finds = globalThis.HyplugFind?.found?.() || {}; } catch { finds = {}; }
    const looked = [...new Set((Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string' && /^[a-z][A-Za-z0-9.]{0,63}$/.test(k)))].slice(0, MAX.keys);
    if (how?.found === true) finds = {...again(looked.filter(k => !finds[k]?.length)), ...finds};
    const placesOf = new Map();
    for (const [key, els] of Object.entries(finds)) for (const el of els || []) placesOf.set(el, [...(placesOf.get(el) || []), key]);
    const found = {};
    const holds = el => [...placesOf.keys()].some(f => el === f || el.contains?.(f));
    const walk = (el, depth, parentDrawn) => {
      if (cut || !el || depth > MAX.depth) return;
      const tag = String(el.tagName || '').toLowerCase();
      if (!/^[a-z][a-z0-9-]{0,30}$/.test(tag) || SKIP.has(tag)) return;
      const node = {tag, depth};
      const attrs = attrsOf(el, tag, asked);
      const shown = drawn(el);
      if (!shown && parentDrawn) attrs.hidden = '';
      if (Object.keys(attrs).length) node.attrs = attrs;
      const text = LEAF.has(tag) ? '' : ownText(el, asked);
      if (text) node.text = text;
      if (!add(node)) return;
      for (const key of placesOf.get(el) || []) (found[key] ||= []).push(nodes.length - 1);
      if (LEAF.has(tag)) return;
      for (const child of kept(el, holds)) walk(child, depth + 1, shown);
    };
    if (typeof document === 'object' && document) {
      const root = document.querySelector('main') || document.body;
      // An open dialog or pop-up outside it (a filter's choices): what the read was looking at.
      const open = [...document.querySelectorAll('[role="dialog"], [popover], [aria-modal="true"]')]
        .filter(d => root && !root.contains(d) && !d.closest('[role="dialog"] [role="dialog"]')).slice(0, MAX.dialogs);
      // A place the read looked for that is outside both (1.23.3: Find HR's filter bar is above LinkedIn's main part),
      // first: it is small and the read stopped at it. Looked up without counting it as the read's (peek, 1.26.0).
      const outside = [];
      const F = globalThis.HyplugFind;
      for (const key of looked) {
        let el = finds[key]?.[0] || null;
        try { el ||= (F?.peek || F?.list)?.(key)?.map(s => document.querySelector(s)).find(Boolean) || null; } catch { el = null; }
        if (outside.length >= MAX.places || !el || !root || el === document.body || el === document.documentElement) continue;
        const apart = n => n !== el && !n.contains(el) && !el.contains(n);
        if (apart(root) && open.every(apart) && outside.every(apart)) outside.push(el);
      }
      const shownAbove = el => drawn(el?.parentElement);
      for (const el of outside) walk(el, 0, shownAbove(el));
      walk(root, 0, shownAbove(root));
      for (const d of open) walk(d, 0, shownAbove(d));
    }
    more = null;
    const out = {v: 1, nodes, keys: looked, cut};
    if (how?.found === true) {
      const lists = Object.entries(found).slice(0, MAX.keys).map(([key, list]) => [key, [...new Set(list)].filter(i => i < MAX.nodes).slice(0, 40)])
        .filter(([, list]) => list.length);
      if (lists.length) out.found = Object.fromEntries(lists);
    }
    return out;
  }

  globalThis.HyplugSample = {sample, scrubText, scrubHref, scrubKey, shape, WORDS, WORDS2, MONTHS, NAMELIKE, MAX};
})();

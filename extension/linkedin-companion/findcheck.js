/*
 * Whether what a place finds is the right kind of thing (1.26.0): not only
 * that it finds something. On 19 December 2026 a suggested fix for Find HR's
 * names found the link LinkedIn draws around each whole card; it found ten,
 * yet each was a card's every word.
 *
 * - fits(key, el): one element is the place's kind (linkedinplaces.js): a
 *   name or line is one line of words (a name of many words by its length),
 *   never the card or block around it; a card holds one result; a control is
 *   pressable and holds no other; a field takes typing. A JS port of the server's companion_fix_kinds.py
 *   element_fits (the same lists), with its link rule: a place whose own
 *   selectors all end on a profile or company link keeps finding such links.
 * - element(key, el): fits, and what the place expects of each element
 *   (expect: words, chars, line, named, not, link, itself, date, starts,
 *   aside); whole(key, found): of all of them together (count, labels);
 *   ok(key, found).
 * - The text helpers the recipes use too (findrecipe.js): text, norm,
 *   labelled, visible, named, linksTo. Reads the page only.
 * - Runs in LinkedIn tabs with the readers, in the worker (readchecks.js uses
 *   the date rule) and in tests.
 */
(() => {
  const PRESSABLE = 'button, input, select, textarea, [role=button], [role=checkbox], [role=radio], [role=menuitem], [role=tab], [role=option], [role=switch], [role=combobox]';
  const NOT_IN_A_LINE = 'img, figure, picture, video, canvas, ul, ol, li, table, hr, section, article, nav, aside, header, footer, main, form, dialog, [role=list], [role=listitem], [role=dialog]';
  const BLOCKS = new Set(['ul', 'ol', 'li', 'table', 'section', 'article', 'nav', 'aside', 'header', 'footer', 'main', 'form', 'dialog']);
  const BLOCK_ROLES = new Set(['list', 'listitem', 'dialog']);
  const LINES = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  // A name of more words than that is still one within LinkedIn's own limit for a company's: 100 characters.
  const MOST_WORDS = {name: 16, line: 60}, NAME_CHARS = 100;
  const PRESS_TAGS = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary']);
  const PRESS_ROLES = new Set(['button', 'link', 'menuitem', 'tab', 'option', 'checkbox', 'radio', 'switch']);
  const FIELD_TYPES = new Set(['', 'text', 'search', 'email', 'tel', 'url']);
  const FIELD_ROLES = new Set(['textbox', 'searchbox', 'combobox']);
  const MOST_REGIONS = 6;
  const KEPT_LINKS = /^\/(?:in|company|dms|search\/results)\//;
  const ASIDE = 'aside, nav, header, [role="complementary"], [role="navigation"]';
  // A role's dates as LinkedIn shows them ("Sep 2025 - Present · 3 mos"; reader.js readHRJoined's rule).
  const DATE_RANGE = /^((?:[A-Za-z]+ )?(?:19|20)\d{2})\s*[-–—]\s*(Present|(?:[A-Za-z]+ )?(?:19|20)\d{2})(?:\s*·.*)?$/i;
  const LINK_KINDS = {in: '/in/', company: '/company/', jobs: '/jobs/'};

  const places = () => globalThis.HyplugPlaces?.PLACES || {};
  const compact = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  /** An element's words as a read takes them. */
  const text = el => compact(el?.innerText ?? el?.textContent ?? '');
  /** Its words to compare with a phrase: lower case, a filter's caret (▾) left off. */
  const norm = el => text(el).toLowerCase().replace(/[\u25be\u25bc\u23f7]+$/u, '').trim();
  /** The name it gives itself for a screen reader (its aria-label), as norm writes words. */
  const labelled = el => compact(el?.getAttribute?.('aria-label')).toLowerCase();
  const tag = el => String(el?.tagName || '').toLowerCase();
  const role = el => String(el?.getAttribute?.('role') || '');
  /** Shown: drawn (it has boxes) and not hidden. */
  const visible = el => !!el && typeof el.getClientRects === 'function' && !!el.getClientRects().length &&
    (typeof getComputedStyle !== 'function' || getComputedStyle(el).visibility !== 'hidden');
  /** Names something: 1 to 12 words, one of them at least not LinkedIn's own (a name, never "Overview" or "About"). */
  function named(words) {
    const list = compact(words).split(' ').filter(Boolean);
    const linkedins = globalThis.HyplugWords?.linkedins;
    return list.length >= 1 && list.length <= 12 && !!linkedins && list.some(w => !linkedins(w));
  }
  /** Whether the element is, holds or is inside a link to that kind of LinkedIn page (a profile, a company, a job). */
  function linksTo(el, kind) {
    const want = LINK_KINDS[kind];
    if (!want || !el) return false;
    const goes = a => {
      const href = String(a.getAttribute('href') || '');
      try {
        const u = new URL(href, 'https://www.linkedin.com/');
        return /(^|\.)linkedin\.com$/i.test(u.hostname) && u.pathname.startsWith(want);
      } catch { return false; }
    };
    const around = el.closest?.('a[href]');
    return (!!around && goes(around)) || [...(el.querySelectorAll?.('a[href]') || [])].some(goes);
  }

  const words = el => compact(el?.textContent).split(' ').filter(Boolean).length;
  // A list item holding words and nothing else is a line (LinkedIn's town of a job card is one).
  const onlyWords = el => tag(el) === 'li' && !role(el) && !el.children.length;
  function aLine(el, most, chars = 0) {
    if ((BLOCKS.has(tag(el)) && !onlyWords(el)) || BLOCK_ROLES.has(role(el)) || el.querySelector(PRESSABLE) || el.querySelector(NOT_IN_A_LINE)) return false;
    const lines = [...el.querySelectorAll('*')].filter(d => LINES.has(tag(d))).length + (LINES.has(tag(el)) ? 1 : 0);
    const n = words(el);
    return lines <= 1 && n >= 1 && (n <= most || compact(el.textContent).length <= chars);
  }
  const pressable = el => (PRESS_TAGS.has(tag(el)) || PRESS_ROLES.has(role(el)) || el.hasAttribute('tabindex')) && !el.querySelector(PRESSABLE);
  function aField(el) {
    if (tag(el) === 'input') return FIELD_TYPES.has(String(el.getAttribute('type') || '').toLowerCase());
    return tag(el) === 'textarea' || el.hasAttribute('contenteditable') || FIELD_ROLES.has(role(el));
  }

  // A selector split at seps outside brackets, parentheses and quotes (companion_fix_kinds.py _split_top).
  function splitTop(selector, seps) {
    const parts = [];
    let depth = 0, quote = '', cur = '';
    for (const ch of selector) {
      if (quote) quote = ch === quote ? '' : quote;
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '[' || ch === '(') depth++;
      else if (ch === ']' || ch === ')') depth--;
      else if (depth === 0 && seps.includes(ch)) { parts.push(cur); cur = ''; continue; }
      cur += ch;
    }
    parts.push(cur);
    return parts.map(p => p.trim()).filter(Boolean);
  }
  /** The kind of link ("/in/") every one of the companion's own selectors for the place ends on, or ''. */
  function linkOf(key) {
    const own = globalThis.HyplugFind?.DEFAULTS?.[key];
    if (!own) return '';
    const links = new Set();
    for (const s of own) {
      for (const one of splitTop(s, ',')) {
        const last = splitTop(one, ' >+~').pop() || '';
        const m = /\[href[*^]="([^"]+)"/.exec(last);
        links.add(m && KEPT_LINKS.test(m[1]) ? m[1] : '');
      }
    }
    return links.size === 1 ? [...links][0] : '';
  }

  /** Whether one element found for the place is its kind of thing, on its own. */
  function fits(key, el) {
    if (!el || typeof el.querySelector !== 'function') return false;
    const kind = places()[key]?.kind || 'any';
    const link = linkOf(key);
    if (link && !(tag(el) === 'a' && String(el.getAttribute('href') || '').includes(link))) return false;
    if (kind in MOST_WORDS) return aLine(el, MOST_WORDS[kind], kind === 'name' ? NAME_CHARS : 0);
    if (kind === 'card') return el.querySelectorAll('[role=listitem]').length < 2;
    if (kind === 'control') return pressable(el);
    if (kind === 'field') return aField(el);
    return true;
  }

  const starts = (t, p) => t === p || (t.startsWith(p) && !/[a-z0-9]/.test(t.charAt(p.length)));
  const within = (n, range) => !Array.isArray(range) || (n >= range[0] && n <= range[1]);

  /** fits, and what the place expects of each element it finds. */
  function element(key, el) {
    if (!fits(key, el)) return false;
    const e = places()[key]?.expect;
    if (!e) return true;
    const t = text(el), n = norm(el);
    if (e.words && !within(t.split(' ').filter(Boolean).length, e.words)) return false;
    if (e.chars && !within(t.length, e.chars)) return false;
    if (e.line && !aLine(el, MOST_WORDS.line)) return false;
    if (e.named && !named(t)) return false;
    if (e.not && e.not.includes(n)) return false;
    if (e.link && !(linksTo(el, e.link) && (!e.itself || tag(el) === 'a'))) return false; // itself: the link, not a part of it
    if (e.date && !DATE_RANGE.test(t)) return false;
    if (e.starts && !e.starts.some(p => starts(n, p))) return false;
    if (e.aside === false && el.closest(ASIDE)) return false;
    return true;
  }

  /** What the place expects of everything it found together: elements (or pairs, {label}) counted, labels known. */
  function whole(key, found) {
    const place = places()[key] || {};
    const e = place.expect || {};
    const list = Array.isArray(found) ? found : found ? [found] : [];
    if (place.mode === 'pairs') {
      const labels = new Set(list.map(p => p?.label).filter(l => !e.labels || e.labels.set.includes(l)));
      return within(labels.size, e.count) && (!e.labels || labels.size >= e.labels.min);
    }
    if (!within(list.length, e.count)) return false;
    if (place.most && list.length > place.most) return false;
    if (place.kind === 'region' && list.length > MOST_REGIONS) return false;
    return true;
  }

  /** Whether a find is right: each element (each pair's value) and all of them together. */
  function ok(key, found) {
    const place = places()[key] || {};
    const list = Array.isArray(found) ? found : found ? [found] : [];
    if (!list.length) return false;
    const els = place.mode === 'pairs' ? list.map(p => p?.value) : list;
    return els.every(el => element(key, el)) && whole(key, list);
  }

  globalThis.HyplugCheck = {fits, element, whole, ok, text, norm, labelled, visible, named, linksTo, starts, DATE_RANGE, ASIDE, linkOf};
})();

/*
 * Find recipes (1.26.0): a place on LinkedIn's page described as a few steps
 * from where to start, beside a plain list of selectors (linkedinfind.js).
 * "The paragraph saying Industry, then the first paragraph of the part after
 * it" still finds the fact when LinkedIn renames every class and drops the
 * list it drew the facts in, which no one selector does.
 *
 * - A recipe: {"v": 1, "from": "document"|"main"|"scope", "steps": [1 to 8
 *   steps], "value"?: [1 to 6 steps]} (value: a pairs place's, from each
 *   label to its value). Each step has one operation (up may add max): find,
 *   up, part, next, prev, is, not, inside, outside, has (a selector each),
 *   keep ("visible"), text, textStarts and label (LinkedIn's words, HyplugWords),
 *   named, links ("in", "company", "jobs"), outer and nth. The companion's
 *   own are in linkedinplaces.js; HyPlug's server may serve others, checked
 *   here (valid) and again by the server (domain_recipe.go, the same rules,
 *   testdata/recipecases.json keeps both equal).
 * - What each step does to the elements so far (the start: the root):
 *   find, each one's descendants matching (once each, in the page's order);
 *   up, the nearest ancestor matching, at most max (default 6) levels and
 *   never above the root; part, climbs while it has no next sibling, at most
 *   n times, never to the root; next / prev, of the next (previous) 3
 *   siblings the first that matches or holds a match: that sibling if it
 *   matches, else the first match inside it; is, not, inside, outside (an
 *   ancestor or itself matching), has (a descendant matching), keep, text
 *   (the whole text, compacted, lower case, a trailing caret left off, at
 *   most 60 characters, is one phrase), textStarts (begins with one, at a
 *   word's end), label (its aria-label is one phrase), named, links (is,
 *   holds or is inside a link to such a page), outer (none inside another
 *   kept), nth (-1: the last). A step whose result is ever over 2000
 *   elements makes the recipe find none.
 * - Data only, never code: a recipe can only find elements. Running it reads
 *   the page (querySelectorAll, querySelector, closest, matches, the parent,
 *   the siblings, text, a link's address, boxes and style) and never presses,
 *   types, scrolls, changes or fetches anything (a test reads this file).
 * - In a page sample (sample: true, a test or the server) "visible" is no
 *   hidden attribute on it or around it, as pagesample.js marks what is not
 *   drawn; a recipe may not look for hidden itself.
 */
(() => {
  const MAX = {steps: 8, value: 6, recipes: 4, bytes: 2048, working: 2000, phrases: 8, selectors: 12};
  const OPS = new Set(['find', 'up', 'part', 'next', 'prev', 'is', 'not', 'inside', 'outside', 'has', 'keep', 'text', 'textStarts',
    'label', 'named', 'links', 'outer', 'nth']);
  const SELECTOR_OPS = new Set(['find', 'up', 'next', 'prev', 'is', 'not', 'inside', 'outside', 'has']);
  const FROM = new Set(['document', 'main', 'scope']);
  const LINKS = new Set(['in', 'company', 'jobs']);
  const SIBLINGS = 3;
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  // Bytes of the recipe as JSON (UTF-8), the size HyPlug's server measures too.
  const bytes = s => [...s].reduce((n, ch) => { const c = ch.codePointAt(0); return n + (c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4); }, 0);

  /**
   * A selector as a served place or recipe may hold it: today's rules (linkedinfind.js selector: plain CSS, at most 300
   * characters, no markup or code), never about hidden (a sample marks what is not drawn so), its brackets and quotes
   * closed (a browser would close them itself; the server refuses it), and one the browser reads (in a page; the worker
   * has no page, and the page checks it again).
   */
  function selectorOk(s) {
    if (!globalThis.HyplugFind?.selector?.(s) || /\[\s*hidden/i.test(s) || /^\s*[,>+~]|[,>+~]\s*$/.test(s) || !closed(s)) return false;
    if (typeof document !== 'object' || !document || typeof document.createDocumentFragment !== 'function') return true;
    try { document.createDocumentFragment().querySelector(s.replaceAll('{id}', '0')); return true; } catch { return false; }
  }

  /** Whether every bracket and quote of a selector is closed (as the server's domain_recipe.go closed). */
  function closed(s) {
    const open = [];
    let quote = '';
    for (const c of s) {
      if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
      else if (c === '[' || c === '(') open.push(c);
      else if ((c === ']' && open.pop() !== '[') || (c === ')' && open.pop() !== '(')) return false;
    }
    return !quote && !open.length;
  }

  /** Why one step breaks the rules, or ''. */
  function stepProblem(step) {
    if (!plain(step)) return 'a step is not an object';
    const keys = Object.keys(step), ops = keys.filter(k => OPS.has(k));
    if (ops.length !== 1) return ops.length ? 'a step has two operations' : 'a step has no known operation';
    const op = ops[0], value = step[op];
    if (keys.some(k => k !== op && !(op === 'up' && k === 'max'))) return 'a step has an extra key';
    if (SELECTOR_OPS.has(op)) {
      if (!selectorOk(value)) return `${op}: not a selector the companion takes`;
      if (op === 'up' && 'max' in step && !int(step.max, 1, 12)) return 'up: max is not 1 to 12';
      return '';
    }
    if (op === 'part') return int(value, 1, 4) ? '' : 'part is not 1 to 4';
    if (op === 'nth') return int(value, -1, 9) ? '' : 'nth is not -1 to 9';
    if (op === 'keep') return value === 'visible' ? '' : 'keep is not "visible"';
    if (op === 'named' || op === 'outer') return value === true ? '' : `${op} is not true`;
    if (op === 'links') return LINKS.has(value) ? '' : 'links is not in, company or jobs';
    // text, textStarts, label: LinkedIn's own words only, never someone's.
    if (!Array.isArray(value) || !value.length || value.length > MAX.phrases) return `${op}: not 1 to 8 phrases`;
    return value.every(p => globalThis.HyplugWords?.phrase?.(p)) ? '' : `${op}: a phrase not of LinkedIn's words`;
  }

  /**
   * Whether a recipe follows the rules: '' when it does, 'skip' for a newer recipe this companion cannot read (only it
   * is left out), else what is wrong (the served entry holding it is not used at all). pairs: the place's mode.
   */
  function valid(recipe, pairs = false) {
    if (!plain(recipe)) return 'a recipe is not an object';
    if (Number.isInteger(recipe.v) && recipe.v > 1) return 'skip';
    if (recipe.v !== 1) return 'v is not 1';
    let json;
    try { json = JSON.stringify(recipe); } catch { return 'not JSON'; }
    if (bytes(json) > MAX.bytes) return 'over 2 KB';
    if (Object.keys(recipe).some(k => !['v', 'from', 'steps', 'value'].includes(k))) return 'an extra key';
    if (!FROM.has(recipe.from)) return 'from is not document, main or scope';
    const list = (steps, most, what) => {
      if (!Array.isArray(steps) || !steps.length || steps.length > most) return `${what}: not 1 to ${most} steps`;
      for (const step of steps) { const p = stepProblem(step); if (p) return p; }
      return '';
    };
    const problem = list(recipe.steps, MAX.steps, 'steps');
    if (problem) return problem;
    if (pairs !== ('value' in recipe)) return pairs ? 'a pairs place needs a value' : 'only a pairs place has a value';
    return pairs ? list(recipe.value, MAX.value, 'value') : '';
  }

  /**
   * A served place's value: {selectors: [1 to 12]} or {recipes: [1 to 4]}, never both. Returns its usable form
   * ({selectors} or {recipes}, the recipes this companion reads), {skip: true} when every recipe is newer, or null.
   */
  function placeValue(value, pairs = false) {
    if (!plain(value)) return null;
    const keys = Object.keys(value);
    if (keys.length !== 1) return null;
    if (keys[0] === 'selectors') {
      const s = value.selectors;
      return !pairs && Array.isArray(s) && s.length && s.length <= MAX.selectors && s.every(selectorOk) ? {selectors: [...s]} : null;
    }
    if (keys[0] !== 'recipes' || !Array.isArray(value.recipes) || !value.recipes.length || value.recipes.length > MAX.recipes) return null;
    const kept = [];
    for (const r of value.recipes) {
      const why = valid(r, pairs);
      if (why === 'skip') continue;
      if (why) return null;
      kept.push(r);
    }
    return kept.length ? {recipes: kept} : {skip: true};
  }

  // ---- running a recipe

  const check = () => globalThis.HyplugCheck;
  const tooMany = Symbol('too many');
  // The elements in the page's order, each once.
  function ordered(set) {
    const out = [...set];
    if (out.length > 1 && typeof out[0].compareDocumentPosition === 'function') {
      out.sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
    }
    return out;
  }
  const hiddenAround = el => { for (let n = el; n; n = n.parentElement) if (n.hasAttribute?.('hidden')) return true; return false; };
  const inRoot = (root, el) => root === el || (root.nodeType === 9 ? el.ownerDocument === root : root.contains(el));

  /** The root a recipe starts from: the page, its main part (else the body), or the element the read gives. */
  function rootOf(recipe, scope, doc) {
    if (recipe.from === 'scope') return scope || null;
    const d = doc || scope?.ownerDocument || (scope?.nodeType === 9 ? scope : null) || (typeof document === 'object' ? document : null);
    if (!d) return null;
    return recipe.from === 'document' ? d : d.querySelector('main') || d.body;
  }

  function apply(step, els, root, opts) {
    const op = Object.keys(step).find(k => OPS.has(k)), v = step[op];
    const C = check();
    const out = new Set();
    switch (op) {
      case 'find':
        for (const el of els) for (const d of el.querySelectorAll(v)) { out.add(d); if (out.size > MAX.working) return tooMany; }
        return ordered(out);
      case 'up': {
        const most = step.max || 6;
        for (const el of els) {
          let n = el, i = 0;
          while (n !== root && i < most && n.parentElement && inRoot(root, n.parentElement)) {
            n = n.parentElement; i++;
            if (n.matches(v)) { out.add(n); break; }
          }
        }
        return ordered(out);
      }
      case 'part':
        for (const el of els) {
          let n = el;
          for (let i = 0; i < v && n !== root && !n.nextElementSibling; i++) {
            const p = n.parentElement;
            if (!p || p === root || !inRoot(root, p)) break;
            n = p;
          }
          out.add(n);
        }
        return ordered(out);
      case 'next': case 'prev':
        for (const el of els) {
          if (el === root || el.nodeType === 9) continue;
          let n = el;
          for (let i = 0; i < SIBLINGS; i++) {
            n = op === 'next' ? n.nextElementSibling : n.previousElementSibling;
            if (!n) break;
            // That sibling if it matches, else the first match inside it.
            const got = n.matches(v) ? n : n.querySelector(v);
            if (got) { out.add(got); break; }
          }
        }
        return ordered(out);
      default: break;
    }
    const list = [...els].filter(el => el.nodeType === 1), all = new Set(list);
    const keep = {
      is: el => el.matches(v), not: el => !el.matches(v), inside: el => !!el.closest(v), outside: el => !el.closest(v),
      has: el => !!el.querySelector(v),
      keep: el => (opts.sample ? !hiddenAround(el) : C.visible(el)),
      text: el => { const t = C.norm(el); return t.length <= 60 && v.includes(t); },
      textStarts: el => v.some(p => C.starts(C.norm(el), p)),
      label: el => v.includes(C.labelled(el)),
      named: el => C.named(C.text(el)),
      links: el => C.linksTo(el, v),
      outer: el => { for (let n = el.parentElement; n; n = n.parentElement) if (all.has(n)) return false; return true; },
    };
    if (op === 'nth') { const el = v === -1 ? list[list.length - 1] : list[v]; return el ? [el] : []; }
    return list.filter(keep[op]);
  }

  function steps(list, start, root, opts) {
    let els = start;
    for (const step of list) {
      if (!els.length) return [];
      const next = apply(step, els, root, opts);
      if (next === tooMany || next.length > MAX.working) return [];
      els = next;
    }
    return els;
  }

  /**
   * The elements a recipe finds, in the page's order ([] when it finds none, cannot run, or its working set ever holds
   * more than 2000). scope: the element a read gives (a result card); opts: {sample, doc}.
   */
  function run(recipe, scope, opts = {}) {
    if (!check() || valid(recipe, 'value' in (recipe || {}))) return [];
    const root = rootOf(recipe, scope, opts.doc);
    if (!root) return [];
    try { return steps(recipe.steps, [root], root, opts); } catch { return []; }
  }

  /** A pairs recipe's value for one label: the first element its value steps find from the label, or null. */
  function value(recipe, label, scope, opts = {}) {
    if (!check() || !Array.isArray(recipe?.value) || !label) return null;
    const root = rootOf(recipe, scope, opts.doc);
    if (!root) return null;
    try { return steps(recipe.value, [label], root, opts)[0] || null; } catch { return null; }
  }

  globalThis.HyplugRecipe = {valid, placeValue, selectorOk, run, value, MAX};
})();

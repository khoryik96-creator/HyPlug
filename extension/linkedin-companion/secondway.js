/*
 * The second way of reading a LinkedIn page (1.27.0; loaded by worker.js
 * before readtab.js, whose globals it shares at run time: pause, takeFind).
 * lasting*.js read a page by what lasts through LinkedIn's redesigns: its
 * address, its title, the words a person sees and what stands together. This
 * is when they are asked, and whose answer is taken.
 *
 * - Today's reader gave nothing (still loading, or failed) FAIR polls after
 *   the page loaded: from then on both are asked at each poll, and the second
 *   way's answer is taken once it was the same SAME polls running, on a page
 *   that had stopped growing, and looks right (readchecks.js). HyPlug hears of
 *   it as rescued, with the page's sample, and heals the companion's own.
 * - Today's reader gave an answer: one look at the same page (some hundredths
 *   of a second). The same, or the second way not sure: today's answer, at
 *   once. Otherwise both are read again until they agree or the second way
 *   has said the same SAME times; then weigh() says whose is taken.
 * - weigh(): what LinkedIn drew around the right answer (a name twice, a
 *   hidden line in it, a suggested person among the results) goes. Two
 *   different companies, people, ads or dates: neither is taken.
 */
(() => {
  const FILES = ['lasting.js', 'lastingcards.js', 'lastingcompany.js', 'lastingpeople.js', 'lastingwork.js', 'lastingjobs.js'];
  const FAIR = 10, SAME = 3, LOOKS = 9;
  const DISAGREE = 'Two ways of reading this LinkedIn page gave different answers, so neither was taken. Nothing was saved; check again.';

  /** One look at the page in a tab: {value, lines}, {loading}, or {refused} (also when it could not be asked). */
  async function ask(tabId, {read, args}) {
    try {
      const [there] = await chrome.scripting.executeScript({target: {tabId}, func: function lastingThere() { return !!globalThis.HyplugLasting?.reads?.job_ad; }});
      if (there?.result !== true) await chrome.scripting.executeScript({target: {tabId}, files: [...FILES]});
      const [got] = await chrome.scripting.executeScript({target: {tabId}, func: function readLasting(name, asked) { return globalThis.HyplugLasting.read(name, asked); }, args: [read, args]});
      const r = got?.result;
      if (r && typeof r === 'object') {
        if (r.value && typeof r.value === 'object' && !Array.isArray(r.value)) return {value: r.value, lines: Number(r.lines) || 0};
        if (r.loading === true) return {loading: true, partial: r.partial === true};
        if (typeof r.refused === 'string') return {refused: r.refused.slice(0, 200), disagree: r.disagree === true};
      }
    } catch { /* LinkedIn redrew the page, or the tab is gone */ }
    return {refused: 'not asked'};
  }

  /** Whether the same answer came SAME looks running, the page no longer growing (a new one for each read). */
  function still() {
    let before = null, same = 0;
    return got => {
      if (!got?.value) { before = null; same = 0; return false; }
      const now = JSON.stringify(got.value), grown = before && Math.abs(got.lines - before.lines) > Math.max(3, before.lines * 0.05);
      same = before && before.now === now && !grown ? same + 1 : 1;
      before = {now, lines: got.lines};
      return same >= SAME;
    };
  }

  /**
   * For a page today's reader gives nothing for: asked at each such poll, its answer (or null) once it can be taken.
   * says(): the last look, for what to tell when both gave nothing.
   */
  function rescuer(kind, spec, fair = FAIR) {
    const settled = still();
    let polls = 0, looks = 0, last = null;
    const once = async tabId => {
      looks++;
      last = await ask(tabId, spec);
      return !settled(last) || spec.empty?.(last.value) || wrong(kind, last.value, spec.args) ? null : last.value;
    };
    return {
      says: () => last,
      look: async (tabId, today) => (!spec || ++polls < fair || spec.not?.(today) ? null : once(tabId)),
      /** Today's reader could not confirm the page: whether it is another page than the one asked for, so there is nothing to wait for. */
      hopeless: async tabId => !spec || !!(looks ? last : await ask(tabId, spec))?.disagree,
      /** Today's reader ended with nothing before the second way had its looks: they are taken now. */
      async after(tabId, today) {
        if (!spec || spec.not?.(today)) return null;
        for (; looks < SAME + 1; await pause(500)) { const value = await once(tabId); if (value) return value; if (last?.disagree) return null; }
        return null;
      },
    };
  }

  // ---- Whose answer

  const compact = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const lower = v => compact(v).toLocaleLowerCase();
  const tokens = v => lower(v).normalize('NFKD').replace(/\p{M}+/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const share = (a, b) => { const y = new Set(tokens(b)); return tokens(a).some(t => y.has(t)); };
  const inAddress = (name, url) => { let slug = String(url || ''); try { slug = decodeURIComponent(slug); } catch { /* as written */ } return share(name, slug.replace(/\/+$/, '').split('/').pop()); };
  /** One name or the other, or null: the second way's, when it is the same name with less around it, or the address's. */
  function name(first, other, url) {
    if (lower(first) === lower(other) || !other) return first;
    if (!first || share(first, other)) return other;
    return inAddress(other, url) && !inAddress(first, url) ? other : null;
  }
  /** '' when an answer of the second way looks right (readchecks.js). A name the address has is a name, were it "Overview". */
  function wrong(kind, value, args = {}) {
    const named = value?.name && inAddress(value.name, args.url) ? {...value, name: 'Northwind'} : value;
    return globalThis.hyplugReadChecks.right(kind, named);
  }
  const TODAY = value => ({by: 'today', value}), SECOND = value => ({by: 'second', value}), NEITHER = {by: 'neither'};
  const facts = (first, other, keys) => Object.fromEntries(keys.map(k => [k, other[k] && lower(other[k]) !== lower(first[k]) ? other[k] : first[k]]));
  const changed = (first, now) => (JSON.stringify(first) === JSON.stringify({...first, ...now}) ? TODAY(first) : SECOND({...first, ...now}));

  /** Two lists of the same page: the second way's, with today's own for what it did not settle, today's words where they say the same. */
  function lists(first, other, key, called, keys) {
    const was = new Map(first[key].map(x => [x.url, x])), unsure = new Set(other.unread || []), seen = new Set(), out = [];
    const mine = new Map(other[key].map(x => [x.url, x]));
    for (const x of first[key]) {
      if (seen.has(x.url)) continue;
      seen.add(x.url);
      const y = mine.get(x.url);
      if (!y) { if (unsure.has(x.url)) out.push(x); continue; }
      const it = {...x, ...facts(x, y, keys)}, called2 = name(x[called], y[called], x.url);
      out.push({...it, [called]: called2 || y[called]});
    }
    for (const y of other[key]) if (!was.has(y.url)) out.push(y);
    return JSON.stringify(out) === JSON.stringify(first[key]) ? TODAY(first) : SECOND({...first, [key]: out});
  }
  const sameDay = (a, b) => (a || '') === (b || '');

  const WEIGH = {
    company_people(a, b, args) {
      if (a.company_id !== b.company_id) return NEITHER;
      const called = name(a.company_name, b.company_name, args.url);
      return called ? changed(a, {company_name: called}) : NEITHER;
    },
    profile(a, b, args) { const called = name(a.name, b.name, args.url); return called ? changed(a, {name: called}) : NEITHER; },
    company_about(a, b, args) {
      const called = name(a.name, b.name, args.url);
      if (!called) return NEITHER;
      // A fact only today's reader found stands in no run of the company's own facts: not taken.
      const site = v => lower(v).replace(/^https?:\/\/(?:www\.)?|\/+$/g, ''), same = k => (k === 'website' ? site(a[k]) === site(b[k]) : lower(a[k]) === lower(b[k]));
      const now = Object.fromEntries(['industry', 'size', 'website', 'headquarters', 'about'].map(k => [k, same(k) || (b.unsure || []).includes(k) ? a[k] : b[k]]));
      return changed(a, {name: called, ...now});
    },
    company_search: (a, b) => (b.empty || a.empty ? (!!a.empty === !!b.empty ? TODAY(a) : b.empty ? SECOND(b) : NEITHER) : lists(a, b, 'companies', 'name', ['subtitle'])),
    people_search(a, b) {
      if (b.empty || a.empty) return !!a.empty === !!b.empty ? TODAY(a) : NEITHER;
      const got = lists(a, b, 'people', 'name', ['title', 'location']);
      return b.hasNext && !a.hasNext ? SECOND({...got.value, hasNext: true}) : got; // its next page is an address, not a button
    },
    job_search: (a, b) => (b.empty || a.empty ? (!!a.empty === !!b.empty ? TODAY(a) : NEITHER) : lists(a, b, 'jobs', 'role', ['company', 'location'])),
    job_ad(a, b) {
      if (a.url !== b.url || !share(a.role, b.role) || !share(a.company, b.company) || a.company_url && b.company_url && a.company_url !== b.company_url) return NEITHER;
      return changed(a, facts(a, b, ['role', 'company', 'location']));
    },
    experience(a, b) { // the roles held now
      const key = r => `${r.company_url}|${r.since}`, x = a.roles.map(key).sort().join(), y = b.roles.map(key).sort().join();
      return x === y ? TODAY(a) : b.roles.length ? SECOND({...a, roles: b.roles}) : TODAY(a);
    },
    employment(a, b) {
      if (a.absent || b.absent) return !!a.absent === !!b.absent ? TODAY(a) : a.absent ? SECOND(b) : NEITHER;
      return sameDay(a.joined, b.joined) && sameDay(a.left, b.left) && a.current === b.current ? TODAY(a) : a.current === null ? SECOND(b) : NEITHER;
    },
  };
  /** Today's answer alone: a company's name LinkedIn drew twice ("Northwind Trading Northwind Trading") is said once. */
  function once(read, value) {
    const w = compact(value?.company_name).split(' '), half = w.length / 2;
    return read === 'company_people' && half >= 2 && lower(w.slice(0, half).join(' ')) === lower(w.slice(half).join(' ')) ? TODAY({...value, company_name: w.slice(0, half).join(' ')}) : TODAY(value);
  }
  /** Today's answer and the second way's for one read of one page: {by: 'today'|'second', value} or {by: 'neither'}. */
  function weigh(read, first, other, args = {}) {
    if (!other) return once(read, first);
    if (!WEIGH[read]) return TODAY(first);
    try { return WEIGH[read](first, other, args); } catch { return TODAY(first); }
  }

  /**
   * Today's reader gave value: whose answer is taken, {by, value}. again(): today's reader once more, its value or null.
   * wrong(value): why today's does not look right, '' when it does (readchecks.js).
   */
  async function settle(tabId, kind, spec, value, again, cancelled = () => false) {
    if (!spec) return TODAY(value);
    const settled = still(), right = v => globalThis.hyplugReadChecks.right(kind, v);
    let first = value, partial = 0;
    for (let n = 0; n < LOOKS && !cancelled(); n++) {
      if (n) {
        await pause(500);
        const now = await again();
        if (now) first = now;
      }
      const got = await ask(tabId, spec);
      if (got.partial) { if (++partial === LOOKS) return spec.read === 'employment' ? NEITHER : TODAY(first); settled(null); continue; }
      if (!got.value) { if (n >= 1 || !right(first)) return once(spec.read, first); settled(null); continue; }
      const whose = weigh(spec.read, first, got.value, spec.args);
      if (whose.by === 'today') return whose;
      if (!settled(got)) continue;
      return whose.by === 'second' && wrong(kind, whose.value, spec.args) ? TODAY(first) : whose;
    }
    return TODAY(first);
  }

  globalThis.hyplugSecondWay = {FILES, FAIR, SAME, DISAGREE, ask, still, rescuer, weigh, wrong, settle};
})();

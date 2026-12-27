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
 * - Today's reader gave an answer that looks right (readchecks.js): that
 *   answer goes out as it is, never replaced, added to or shortened. The
 *   second way takes one look at the same page (some hundredths of a second);
 *   where the two differ, HyPlug hears of it (doubted). Only whose page it is
 *   can stop it: another company's number, another person or another ad, said
 *   by the second way (whose every answer rests on two signs) the same SAME
 *   times running while today's reader keeps to its own: neither is taken.
 * - It gave one that does not look right (a name drawn twice): both are
 *   read again until the second way has said the same SAME times, and weigh()
 *   mends today's by it, or takes neither.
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
        if (r.loading === true) return {loading: true, partial: r.partial === true, current: r.current === true};
        if (typeof r.refused === 'string') return {refused: r.refused.slice(0, 200), disagree: r.disagree === true, current: r.current === true};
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
      return same >= (got.value.open ? 2 * SAME : SAME); // open: nothing on the page says its list is whole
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
        for (; looks < (last?.value?.open ? 2 * SAME : SAME + 1); await pause(500)) { const value = await once(tabId); if (value) return value; if (last?.disagree) return null; }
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

  /** Whether two names have nothing in common, though both are there. */
  const apart = (a, b) => !!compact(a) && !!compact(b) && !share(a, b) && lower(a).replace(/[^\p{L}\p{N}]+/gu, '') !== lower(b).replace(/[^\p{L}\p{N}]+/gu, '');
  /** Two lists of one page: whether one has what the other has not (unread: what the second way saw and did not settle), or calls it otherwise. */
  function listed(a, b, key, words) {
    if (!!a.empty !== !!b.empty) return 'words';
    const had = new Map((a[key] || []).map(x => [x.url, x])), has = new Map((b[key] || []).map(x => [x.url, x])), unsure = new Set(b.unread || []);
    if ([...had.keys()].some(u => !has.has(u) && !unsure.has(u)) || [...has.keys()].some(u => !had.has(u))) return 'words';
    return [...has].some(([u, y]) => words.some(w => apart(had.get(u)[w], y[w]))) ? 'words' : '';
  }
  // How two answers for one page differ: '' (not, or only in how something is written), 'words', or 'whose': another
  // company, person or ad than today's reader says.
  const DIFFER = {
    company_people: (a, b) => (a.company_id !== b.company_id ? 'whose' : apart(a.company_name, b.company_name) ? 'words' : ''),
    profile: (a, b, args) => (!apart(a.name, b.name) ? '' : inAddress(a.name, args.url) ? 'words' : 'whose'),
    company_about(a, b, args) {
      if (apart(a.name, b.name)) return inAddress(b.name, args.url) && !inAddress(a.name, args.url) ? 'whose' : 'words';
      return ['industry', 'size', 'headquarters'].some(k => apart(a[k], b[k]) || a[k] && !b[k] && !(b.unsure || []).includes(k)) ? 'words' : '';
    },
    company_search: (a, b) => listed(a, b, 'companies', ['name']),
    people_search: (a, b) => (b.hasNext && !a.hasNext ? 'words' : listed(a, b, 'people', ['name', 'title', 'location'])),
    job_search: (a, b) => listed(a, b, 'jobs', ['role', 'company', 'location']),
    // The ad's title and company as the page's own title gives them: another title is another ad.
    job_ad: (a, b) => (a.url !== b.url || apart(a.role, b.role) ? 'whose' : apart(a.company, b.company) || apart(a.location, b.location) ? 'words' : ''),
    experience(a, b) {
      const key = r => `${r.company_url}|${r.since}`, title = new Map(b.roles.map(r => [key(r), r.title]));
      return a.roles.map(key).sort().join() !== [...title.keys()].sort().join() || a.roles.some(r => apart(r.title, title.get(key(r)))) ? 'words' : '';
    },
    employment: (a, b) => (!!a.absent === !!b.absent && (a.absent || sameDay(a.joined, b.joined) && sameDay(a.left, b.left) && a.current === b.current) ? '' : 'words'),
  };
  /** How today's answer and the second way's differ ({by: 'today', differs}, or whose: by whom is not settled). */
  function differ(read, first, other, args = {}) {
    if (!other || !DIFFER[read]) return '';
    try { return DIFFER[read](first, other, args); } catch { return ''; }
  }
  /** Whether a read of today's gave nothing where it may just have found nothing: no role held now, dates it calls unclear. */
  const nothingIn = (read, v) => read === 'experience' && !v.roles?.length || read === 'employment' && !v.absent && v.current === null;

  /** A name of one word drawn twice ("Contoh Contoh"): no check of today's can tell it from a name, the second way's "Contoh" does. */
  const doubled = (a, b) => ['name', 'company_name'].some(k => b?.[k] && lower(a?.[k]) === `${lower(b[k])} ${lower(b[k])}`);
  /**
   * Today's reader gave value: whose answer is taken: {by: 'today', value, differs}, {by: 'second', value} or {by: 'neither'}.
   * again(): today's reader once more, its value or null. right(value): whether today's looks right (readchecks.js).
   */
  async function settle(tabId, kind, spec, value, again, cancelled = () => false, right = v => !globalThis.hyplugReadChecks.right(kind, v)) {
    if (!spec) return TODAY(value);
    const settled = still(), named = v => inAddress(v?.name, spec.args?.url);
    // No role found by today's reader, one held now seen by the second way (not settled, or at a company with no page of
    // its own): told as such, never as none.
    const unread = (v, got) => (spec.read === 'experience' && !v.roles?.length && (got.current || got.value?.unread) ? {...v, unread: true} : v);
    let first = value, last = {};
    for (let n = 0; n < LOOKS && !cancelled(); n++) {
      if (n) {
        await pause(500);
        const now = await again();
        if (now) first = now;
      }
      const got = await ask(tabId, spec), good = right(first) && !nothingIn(spec.read, first) && !doubled(first, got.value);
      if (good) {
        if (got.partial && n < (got.current ? 1 : 2) * SAME) continue; // still being drawn (grey bars; roles folded away look so too): today's reader reads it again
        // A person's page whose own links name another person than its address, and a name the address has nothing of (one by
        // LinkedIn's number for a member, "/in/ACoAAB…", never has, and its page's links have the readable one: today's stays).
        if (got.disagree && spec.read === 'profile' && !named(first) && !/\/in\/AC[ow]A/.test(spec.args.url)) { if (n >= SAME - 1) return NEITHER; continue; }
        const how = differ(spec.read, first, got.value, spec.args);
        if (how !== 'whose') return {...TODAY(first), ...(how ? {differs: true} : {})};
        if (settled(got)) return NEITHER;
        continue;
      }
      if (got.partial) { settled(null); last = got; continue; } // still being drawn, by its own words: read again, today's too
      // Nothing from the second way: one look more when today's reader just found nothing; when what it gives fails its own
      // checks, as long as an open list has to stay the same: LinkedIn may still be filling the page.
      if (!got.value) { if (n >= (right(first) ? 1 : 2 * SAME - 1)) return once(spec.read, unread(first, got)); settled(null); continue; }
      if (!settled(got)) continue;
      const whose = weigh(spec.read, first, got.value, spec.args);
      return whose.by === 'second' && wrong(kind, whose.value, spec.args) ? TODAY(first) : whose.value ? {...whose, value: unread(whose.value, got)} : whose;
    }
    return {...TODAY(unread(first, last)), differs: true};
  }

  globalThis.hyplugSecondWay = {FILES, FAIR, SAME, DISAGREE, ask, still, rescuer, weigh, differ, nothingIn, wrong, settle};
})();

/*
 * The second way to read a profile's Experience page (1.27.0, lasting.js): the
 * roles someone holds now (a new contact), and the dates of their time at one
 * company (an employment check).
 *
 * - A role is known by its dates as LinkedIn writes them, with how long it
 *   was ("Jan 2020 - Present · 7 yrs"). Its own part is the largest block with
 *   that one line of dates; before the dates stand its title and its company
 *   ("Northwind Trading · Full-time"), or, under one company with several
 *   roles, its title alone: then the company and the time there in all stand
 *   first in the block around them.
 * - Whose role: the one company page linked in that part, when its address,
 *   its logo's name or the link's own words agree with the company's name; no
 *   link at all is a company typed in. Anything else is not settled.
 * - Every role on the page has to be settled, or none is told: a role left
 *   out can change since when someone worked there. A company whose time in
 *   all is longer than its roles add up to is still being drawn (partial).
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, own, refuse} = L;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'sept'];
  const TYPE = /^(?:full-time|part-time|self-employed|freelance|contract(?: \S+)?|internship|apprenticeship|seasonal|temporary|casual|permanent(?: \S+)?)$/i;
  const LASTED = /(?:^|·\s*)(?:(\d{1,2})\s*yrs?)?\s*(?:(\d{1,2})\s*mos?)?(?:less than a year)?$/i;
  const RANGE = /^((?:[A-Za-z]+\.? )?(?:19|20)\d{2})\s*(?:[-–—]|to|until)\s*(present|now|(?:[A-Za-z]+\.? )?(?:19|20)\d{2})(?:\s*[·•|,(]\s*(.*?)\)?)?$/i;
  const OVER = /^(?:education|volunteer(?:ing)?(?: experience)?|licenses(?: & certifications)?|skills|projects|courses|honors & awards|languages|publications|organizations|recommendations)$/i;

  /** "Jan 2020", "2017": {value: "2020-01", year, month (0: not said), order}. */
  function date(text) {
    const m = /^(?:([A-Za-z]+)\.? )?((?:19|20)\d{2})$/.exec(compact(text));
    if (!m) return null;
    const word = lower(m[1] || ''), month = !word ? 0 : FULL.includes(word) || MONTHS.includes(word) ? MONTHS.indexOf(word.slice(0, 3)) + 1 : -1;
    return month < 0 ? null : {value: m[2] + (month ? `-${String(month).padStart(2, '0')}` : ''), year: Number(m[2]), month, order: Number(m[2]) * 12 + (month || 1)};
  }
  function range(text) {
    const m = RANGE.exec(compact(text));
    if (!m) return null;
    const start = date(m[1]), current = /^(?:present|now)$/i.test(m[2]), end = current ? null : date(m[2]);
    return start && (current || end && end.year * 12 + (end.month || 12) >= start.order) ? {start, end, current, lasted: /\d+\s*(?:yrs?|mos?)\b|less than/i.test(m[3] || '')} : null;
  }
  const months = text => { const m = LASTED.exec(compact(text)); return m && (m[1] || m[2]) ? Number(m[1] || 0) * 12 + Number(m[2] || 0) : 0; };

  /** The roles on the page: {entries: [{to, name, roles: [{title, start, end, current}], hidden, partial}], more} or refused. */
  function experience(page, asked) {
    const here = L.address(location.href), want = L.address(asked);
    if (!want || here?.key !== want.key || here.page !== 'details/experience') return refuse('the address is another page', true);
    const head = page.lines.find(l => /^experience$/i.test(l.text) && !l.control && !L.within(l.up, L.site(page)));
    if (!head) return refuse('no Experience on the page');
    const kinds = page.links.filter(k => ['company', 'school', 'showcase', 'person'].includes(k.to?.kind));
    const suggested = L.heads(page, kinds).filter(h => h.no && h.line.i > head.i);
    const end = Math.min(...suggested.map(h => h.line.i), ...page.lines.filter(l => l.i > head.i && OVER.test(l.text) && (l.heading || l.bold) && !l.links.length).map(l => l.i), page.lines.length);
    // The pieces between the head and the end: a line, or, where its dates stand in a line with other words, each piece of it.
    const units = [];
    for (const l of page.lines.slice(head.i + 1, end)) {
      if (l.said || l.control) continue;
      const pieces = !range(l.text) && l.bits.some(b => range(b.text)) ? l.bits : [{text: l.text, links: l.links}];
      for (const b of pieces) units.push({text: b.text, links: b.links, line: l, i: l.i, dates: range(b.text)});
    }
    if (units.some(u => u.dates?.lasted)) for (const u of units) if (u.dates && !u.dates.lasted) u.dates = null; // dates in someone's own words
    const all = units.filter(u => u.dates);
    if (!all.length) return refuse('no role with its dates');
    const inside = b => units.filter(u => L.inBlock(b, u.i)), dated = b => inside(b).filter(u => u.dates);
    const before = b => { const list = inside(b), at = list.findIndex(u => u.dates); return list.slice(0, at).filter(u => !own(u.text) && !TYPE.test(u.text) && !L.MUTUAL.test(u.text)); };
    const companies = b => L.linksOf(page, b).filter(k => ['company', 'school', 'showcase'].includes(k.to?.kind) && k.block.from > head.i && k.block.from < end);
    /** The company of a part of the page that names it: its page (null: typed in), or undefined when that is not settled. */
    const whose = (b, name, unit) => {
      const links = companies(b);
      if (!links.length) return null;
      if (new Set(links.map(k => k.to.key)).size > 1) return undefined;
      const agree = L.agrees(name, links[0].to.id) || links.some(k => k.labels.some(t => lower(L.named(t)) === lower(name)) || unit.links.includes(k));
      return agree ? links[0].to : undefined;
    };
    const nameIn = text => compact(text.split(/\s+·\s+/)[0]);
    const hidden = b => L.linesOf(page, b).some(l => /\b(?:show|see|view) (?:all|more)\b.*\d|\bmore (?:positions|roles|experiences)\b/i.test(l.text));
    const entries = [], groups = new Map();
    for (const r of all) {
      const part = L.largest(r.line.up, b => dated(b).length === 1);
      if (!part) return refuse('a role\'s own part is not settled');
      const words = before(part), role = title => ({title: title.text, start: r.dates.start, end: r.dates.end, current: r.dates.current});
      const time = words.findIndex(u => months(u.text));
      if (time < 0 && words.length === 2) {
        const name = nameIn(words[1].text), to = whose(part, name, words[1]);
        if (to === undefined) return refuse('a role\'s company is not settled');
        entries.push({to, name, roles: [role(words[0])], hidden: hidden(part)});
        continue;
      }
      // One of several roles at a company: the company and the time there in all stand first around them.
      const single = time === 1 && words.length === 3;
      if (!single && !(time < 0 && words.length === 1)) return refuse('a role\'s title and company are not settled');
      const around = L.smallest(part, b => { const w = before(b); return w.length === 3 && !!months(w[1].text) && !months(w[0].text); });
      if (!around) return refuse('a role\'s company is not settled');
      const [name, time0] = before(around), known = groups.get(around);
      const to = known ? known.to : whose(around, compact(name.text), name);
      if (to === undefined) return refuse('a role\'s company is not settled');
      const entry = known || {to, name: compact(name.text), roles: [], hidden: hidden(around), inAll: months(time0.text)};
      if (!known) { groups.set(around, entry); entries.push(entry); }
      entry.roles.push(role(words.at(-1)));
    }
    const now = new Date(Date.now()), today = now.getFullYear() * 12 + now.getMonth() + 1;
    for (const e of entries.filter(x => x.inAll)) {
      const first = Math.min(...e.roles.map(r => r.start.order)), last = Math.max(...e.roles.map(r => (r.current ? today : r.end.year * 12 + (r.end.month || 12))));
      const loose = e.roles.some(r => !r.start.month || r.end && !r.end.month) ? 12 : 3;
      e.partial = e.inAll > last - first + 1 + loose;
    }
    return {entries, more: page.lines.some(l => l.i > head.i && l.i <= end + 3 && /^(?:show|load|see) (?:more|all)(?: (?:results|experiences?|\d+).*)?$/i.test(l.text))};
  }
  const drawing = {loading: true, partial: true, why: 'a company\'s time in all is longer than the roles shown'};

  L.reads.experience = (args, page) => {
    const got = experience(page, args.url);
    if (got.refused) return got;
    return got.entries.some(e => e.partial && e.roles.some(r => r.current)) ? drawing : {value: {roles: held(got, L.address(args.left || 'x:')?.key)}};
  };
  /** The roles held now, at a company with a page, but for one at the company they left: three at most. */
  function held(got, left) {
    const roles = [];
    for (const e of got.entries) {
      const now = e.roles.filter(r => r.current).sort((a, b) => a.start.order - b.start.order)[0];
      if (!now || e.to?.kind !== 'company' || e.to.key === left || roles.some(r => r.company_url === `${e.to.url}/`)) continue;
      roles.push({company_url: `${e.to.url}/`, company_name: e.name.slice(0, 200), title: now.title.slice(0, 200), since: now.start.value});
    }
    return roles.slice(0, 3);
  }

  // ---- Someone's time at one company: the rules of today's reader (reader.js readHRJoined).

  /** A company's name to compare: without its legal ending. */
  const plain = v => lower(v).replace(/&/g, ' and ').replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\b(?:sdn|bhd|berhad|pte|ltd|limited|inc|incorporated|plc|llc|corp|corporation|co|m)\b/g, ' ').replace(/\s+/g, ' ').trim();
  /** Their time there over its roles, back from the latest through roles that touch: {joined, left, current}, or null when a gap or a year alone leaves it open. */
  function time(list) {
    const roles = [...new Map(list.map(r => [`${r.start.value}|${r.current ? '' : r.end.value}`, r])).values()], now = roles.filter(r => r.current);
    const last = now.length ? now.reduce((a, b) => (b.start.order < a.start.order ? b : a)) : roles.reduce((a, b) => (b.end.order > a.end.order ? b : a));
    if (!now.length && roles.some(r => r !== last && r.end.year === last.end.year && (!r.end.month || !last.end.month))) return null;
    let first = last.start;
    for (const r of roles.filter(x => x !== last && !x.current).sort((a, b) => b.end.order - a.end.order)) {
      if (r.start.order >= first.order) continue;
      if (!first.month || !r.end.month || r.end.order < first.order - 1) return null;
      first = r.start;
    }
    return {joined: first.value, left: last.current ? '' : last.end.value, current: last.current};
  }
  L.reads.employment = (args, page) => {
    const got = experience(page, args.url);
    if (got.refused) return got;
    const keys = [L.address(args.company_url)?.key, `company/${args.id}`], names = (args.names || []).map(plain).filter(Boolean);
    const there = got.entries.filter(e => e.to && keys.includes(e.to.key)), typed = got.entries.filter(e => !e.to && names.includes(plain(e.name))), mine = there.length ? there : typed;
    if (mine.some(e => e.partial) || !mine.length && got.entries.some(e => e.partial)) return drawing;
    if (!mine.length) return got.more ? refuse('more roles than the page shows') : {value: {absent: true}};
    if (mine.some(e => e.hidden)) return refuse('more roles there than the page shows');
    const times = mine.map(e => time(e.roles)), now = times.filter(t => t?.current);
    if (times.includes(null) || now.length > 1 || !now.length && times.length > 1) return refuse('more than one time there');
    const is = now[0] || times[0];
    // Their time there ended: where they work now, from the same page.
    return {value: {...is, ...(there.length ? {} : {by_name: true}), ...(is.current ? {} : {moved: held(got, keys[0])})}};
  };
  Object.assign(L, {experience, range});
})();

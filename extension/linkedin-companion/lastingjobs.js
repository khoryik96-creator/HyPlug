/*
 * The second way to read LinkedIn's jobs (1.27.0, lasting.js): the jobs a
 * search lists, and one ad.
 *
 * - job_search: its cards (lastingcards.js) link to a job each; never the
 *   similar jobs, nor the ad shown beside the list (the part of the page with
 *   "About the job").
 * - job_ad: the ad's number in the address, and what ties the page to it: it
 *   was loaded at that very address, or the ad's own title links to it (after a
 *   click LinkedIn shows the ad before under the new address for seconds). Its
 *   title and company as the page's title gives them ("Title | Company", with
 *   bars of its own or none), both drawn above "About the job", side by side; a
 *   company without a page of its own is only named. Beside a search, whose
 *   title is the search's: the title is the link to that ad nearest above
 *   "About the job". A link to another ad there, or one to this ad with
 *   another title: the ad before is still shown, and nothing is read.
 * - Its text: the block "About the job" heads, never the parts after it
 *   (the hiring team, the company, similar jobs).
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, own, bare, refuse} = L;
  const ABOUT = /^(?:about (?:the|this) (?:job|role|position)|job description)$/i;
  const AGO = /\b(?:\d{1,3}\+?\s+(?:minute|hour|day|week|month|year)s?\s+ago|just now|moments? ago|yesterday)\b/i;
  // The parts of a job's page around its text, by their heads.
  const PART = /^(?:about the company|meet the (?:hiring )?team|people you can reach out to|similar jobs|more jobs|people also viewed|set alert for similar jobs|job alert|how you match|job search faster.*|see how you compare.*|company photos|interested in working with us.*|benefits found in job post|looking for talent\??|commitments|requirements added by the job poster|salary insights|hiring insights|job activity)\b/i;

  /** "2 weeks ago" as a day by this browser's clock, as today's reader makes it (reader.js relativePosted); '' when it says none. */
  function posted(text) {
    const m = /\b(\d{1,3})\+?\s+(minute|hour|day|week|month|year)s?\s+ago\b/i.exec(text), at = new Date(Date.now());
    if (m) {
      const n = Number(m[1]), unit = m[2].toLowerCase();
      if (unit === 'minute' || unit === 'hour') at.setTime(at.getTime() - n * (unit === 'hour' ? 3600000 : 60000));
      else { at.setHours(12, 0, 0, 0); at.setDate(at.getDate() - n * {day: 1, week: 7, month: 30, year: 365}[unit]); }
    } else if (/\byesterday\b/i.test(text)) { at.setHours(12, 0, 0, 0); at.setDate(at.getDate() - 1); } else if (!AGO.test(text)) return '';
    return Date.now() - at.getTime() > 3650 * 86400000 ? '' : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  }
  const companyOf = links => links.find(k => k.to?.kind === 'company')?.to;

  /** The part of the page that shows an ad: around "About the job", up to a link to a job. */
  function adPart(page) {
    const about = page.lines.find(l => ABOUT.test(l.text) && !l.control);
    return about ? L.largest(about.up, b => new Set(L.linksOf(page, b).filter(k => k.to?.kind === 'job').map(k => k.to.key)).size <= 1) : null;
  }

  L.reads.job_search = (args, page) => {
    if (!/^\/jobs\/search(?:-results)?\/?$/.test(location.pathname)) return refuse('the address is not a job search', true);
    inSearch(page.links);
    const shown = adPart(page), asked = lower([L.titled(), new URLSearchParams(location.search).get('keywords')].join(' '));
    const left = page.links.filter(k => !shown || !L.within(k.block, [shown]));
    const list = L.cards({...page, links: left}, ['job'], t => /\bjobs? in\b|^jobs$/i.test(t) || lower(t).split(' ').filter(w => w.length > 2 && asked.includes(w)).length > 1);
    if (list.refused || list.loading) return list;
    const base = {url: location.href, page: Number(new URLSearchParams(location.search).get('start') || 0) / 25 + 1 | 0, atBottom: true};
    if (!list.cards.length) return L.nothing(page, []) ? {value: {...base, jobs: [], signature: '', empty: true, loading: false, hasNext: false}} : refuse('no job with a link of its own');
    if (L.nothing(page, list.cards)) return refuse('it says it found nothing, and shows jobs', true);
    const jobs = [], seen = new Set(), unread = [...list.unread];
    const first = wholeLinks(page, list.cards);
    for (const card of list.cards) {
      if (seen.has(card.key)) continue;
      const name = L.nameOf(page, card) || first(card), its = name && employer(page, card, name, list.cards.length > 1);
      if (!its || ABOUT.test(name.name)) { unread.push(card.to.url); continue; }
      seen.add(card.key);
      const {company, place, to} = its, words = L.linesOf(page, card.block).filter(l => !l.said).map(l => l.text).join(' ');
      jobs.push({url: card.to.url, role: name.name.slice(0, 240), company: company.slice(0, 200), ...(to ? {company_url: `${to.url}/`} : {}), location: place.slice(0, 240),
        date_posted: '', date_posted_estimate: posted(words), description: words.slice(0, 6500), description_truncated: true});
      if (jobs.length >= 40) break;
    }
    if (!jobs.length || unread.length - list.unread.length > jobs.length / 2) return refuse('its jobs do not say what they are for sure');
    // One job, and more pages of them: the ad shown beside a list whose cards could not be told.
    if (jobs.length + unread.length === 1 && L.goesOn(page, base.page) === true) return refuse('one job, and more pages of them');
    return {value: {...base, jobs, ...(unread.length ? {unread} : {}), ...(L.open(page) ? {open: true} : {}), empty: false, loading: false, signature: jobs.map(j => j.url).join('|'), hasNext: L.goesOn(page, base.page) === true}};
  };
  /** Jobs linked to in the search itself (?currentJobId=4011111111): each opens beside the list. */
  function inSearch(links) {
    const id = k => { try { const u = new URL(k.el.href, location.href); return u.origin === location.origin && /^\/jobs\/(?:search|collections)/.test(u.pathname) ? /^\d{1,24}$/.exec(u.searchParams.get('currentJobId') || '')?.[0] : ''; } catch { return ''; } };
    if (new Set(links.map(id).filter(Boolean)).size < 2) return; // the one shown now, in every link of the page
    for (const k of links) if (id(k)) k.to = L.address(`/jobs/view/${id(k)}`);
  }
  /** Whether a line can be a place, sure or not: short, no sentence. */
  const near = t => !!t && !/\d|[?!:|]|\.$/.test(t) && t.split(' ').length <= 8;
  /**
   * Whose a card's job is, and where: {company, place, to}, or null when its lines do not settle it. The company: the one
   * linked to, or whose logo is named; else the line after the title, unless that is a place for sure: then the one line
   * before the title, or the one after the place, whichever is there alone. Never pay, "Full-time" or how long ago.
   */
  function employer(page, card, name, several) {
    const say = text => compact(text).split(/\s*·\s*/).filter(t => t && !own(t) && !AGO.test(t) && !L.PAY.test(t) && !L.HELD.test(t))[0] || '';
    const all = L.linesOf(page, card.block).filter(l => !l.said && !l.control && !L.MUTUAL.test(l.text) && !own(l.text) && lower(bare(l.text)) !== lower(name.name)).map(l => ({i: l.i, text: say(l.text), to: companyOf(l.links)})).filter(l => l.text);
    const rest = name.rest.map(say).filter(Boolean).map(text => ({i: name.line.i, text}));
    const lines = [...all.filter(l => l.i < name.line.i), ...rest, ...all.filter(l => l.i > name.line.i)];
    const linked = lines.filter(l => l.to), logos = card.links.flatMap(k => k.labels).map(t => lower(L.named(t)));
    if (new Set(linked.map(l => l.to.key)).size > 1) return null;
    const after = lines.filter(l => l.i >= name.line.i), before = lines.filter(l => l.i < name.line.i), [a, b] = after, sure = L.place;
    let company = linked[0] || lines.find(l => logos.includes(lower(l.text)));
    if (!company) {
      if (after.findIndex(l => sure(l.text)) > 1) return null; // two lines before the place: nothing says which is the company
      if (a && !sure(a.text)) company = a;
      else {
        const above = several && before.length === 1 && !sure(before[0].text) ? before[0] : null, below = b && !sure(b.text) ? b : null;
        if (!above === !below) return null;
        company = above || below;
      }
    }
    if (!company || AGO.test(company.text)) return null;
    const others = after.filter(l => l !== company), place = others.find(l => sure(l.text)) || (others.length === 1 && near(others[0].text) ? others[0] : null); // of two, nothing says which
    return {company: company.text, place: place?.text || '', to: company.to};
  }
  /**
   * Where each card is one link around everything, nothing in it says which line is its title: the first line is, when
   * the list as a whole says so: the words searched for stand in the first lines more than in the second, or every card
   * of a company's jobs has the same second line.
   */
  function wholeLinks(page, list) {
    const rows = new Map(list.map(c => [c, L.linesOf(page, c.block).filter(l => !l.said && !l.control && !own(l.text))]).filter(([c, lines]) => lines.length > 1 && c.links.some(k => lines[0].links.includes(k) && lines[1].links.includes(k))));
    const q = new URLSearchParams(location.search), asked = L.tokens(q.get('keywords')).filter(w => w.length > 2), all = [...rows.values()];
    const hits = n => all.filter(lines => L.tokens(lines[n].text).some(w => asked.includes(w))).length;
    const sure = all.length > 0 && (hits(0) > hits(1) || !!q.get('f_C') && all.length > 2 && new Set(all.map(r => lower(r[1].text))).size === 1);
    return c => (sure && rows.has(c) ? {name: bare(rows.get(c)[0].text), line: rows.get(c)[0], rest: []} : null);
  }
  /** Whether this page was loaded at this ad's address: what it shows was drawn for it. */
  function loadedAt(want) {
    try { return L.address(performance.getEntriesByType('navigation')[0].name)?.key === want.key; } catch { return false; }
  }
  /** The title and the company in the page's title, both drawn in these lines: {role, company, title: line}, or null. A title can hold bars too. */
  function inTitle(lines) {
    const all = L.titled(), found = [];
    for (const l of lines) for (const said of [bare(l.text), compact(l.text.replace(/\s*\(verified.*$/i, ''))]) {
      const m = said && lower(all).startsWith(lower(said)) && /^\s+[|–—-]\s+(\S.*)$/.exec(all.slice(said.length));
      if (m) found.push({role: all.slice(0, said.length), company: m[1], title: l});
    }
    const most = Math.max(0, ...found.map(f => f.role.length));
    return found.filter(f => f.role.length === most).at(-1) || null;
  }
  L.reads.job_ad = (args, page) => {
    const want = L.address(args.url), here = L.address(location.href), ids = new URLSearchParams(location.search).getAll('currentJobId'), alone = here?.kind === 'job';
    if (want?.kind !== 'job' || !(alone ? here.id === want.id : /^\/jobs(?:\/|$)/.test(location.pathname) && ids.length === 1 && ids[0] === want.id)) return refuse('the address is another job', true);
    const abouts = page.lines.filter(l => ABOUT.test(l.text) && !l.control && !l.said);
    if (abouts.length !== 1) return refuse('no one "About the job" on the page');
    const about = abouts[0], plain = page.lines.filter(l => l.i < about.i && !l.said && !l.control), loaded = alone && loadedAt(want);
    // The ad's head: its title, and its company near it, a link to its page or its name alone.
    const say = alone ? inTitle(plain) : null, jobs = page.links.filter(k => k.to?.kind === 'job' && page.lines.slice(k.block.from, k.block.to).some(l => l.links.includes(k)));
    const told = jobs.filter(k => k.to.key === want.key && k.block.from < about.i && k.block.to - k.block.from === 1).at(-1);
    let title = say?.title;
    if (!title) {
      const bars = alone && /\s[|]\s/.test(L.titled());
      if (bars) return refuse('the title in the page\'s title is not on the page');
      title = told ? page.lines[told.block.from] : loaded ? plain.filter(l => (l.heading || l.bold) && !l.links.some(k => k.to) && !own(l.text)).at(0) : null;
    }
    if (!title || L.suggests(title.text) || PART.test(title.text)) return refuse('no title for this ad');
    if (!loaded && !(told && page.lines[told.block.from] === title)) return refuse('nothing says the ad shown is the one the address is of');
    const role = say?.role || bare(title.text), called = say?.company || '';
    // A link to this ad with another title: what is shown is the ad before.
    const same = t => { const a = lower(bare(t)), b = lower(role); return !a || own(t) || a === b || a.startsWith(b) || b.startsWith(a) || L.HELD.test(t) || AGO.test(t); };
    if (jobs.some(k => k.to.key === want.key && k !== told && !L.linesOf(page, k.block).some(l => l.said || same(L.wordsIn(l, k) || l.text)))) return refuse('this ad has another title elsewhere on the page', true);
    const around = plain.filter(l => Math.abs(l.i - title.i) <= 4 && l.i !== title.i);
    const names = around.flatMap(l => l.links.filter(k => k.to?.kind === 'company').map(k => ({line: l, to: k.to, text: L.wordsIn(l, k)}))).filter(n => n.text && !own(n.text));
    let its = called ? names.filter(n => lower(n.text) === lower(called)) : names;
    if (!its.length && called && !names.length) its = around.filter(l => lower(l.text) === lower(called) || lower(l.bits[0].text) === lower(called)).map(l => ({line: l, to: null, text: called}));
    if (!its.length || new Set(its.map(n => n.to?.key)).size !== 1 || new Set(its.map(n => lower(n.text))).size !== 1) return refuse('no one company for this ad', names.length > 0);
    const whose = its[0];
    // With no title of the page's own: the company has to be told twice (its address has its name's words).
    if (!called && !L.agrees(whose.text, whose.to.id) && !told) return refuse('nothing says which ad this is');
    const from = Math.min(title.i, whose.line.i), last = Math.max(title.i, whose.line.i);
    if (jobs.some(k => k.to.key !== want.key && k.block.to > from && k.block.from <= about.i && L.smallest(k.block, b => L.inBlock(b, title.i) && !L.suggests(page.lines[b.from]?.text || '')) && !L.heads(page, page.links.filter(x => x.to?.kind === 'job')).some(h => h.no && L.governs(h, k)))) return refuse('another ad is still shown', true);
    // Place, when, applicants: in the company's line, or after the title and the company, before the ad's text; in one line or a line each.
    const facts = plain.filter(l => l.i > last && l.i <= last + 6 || l === whose.line).flatMap(l => (l === whose.line ? l.bits.filter(b => compact(b.text) && lower(b.text) !== lower(whose.text)).map(b => b.text).join(' ') : l.text).split(/\s*·\s*/)).map(compact).filter(Boolean);
    const when = facts.findIndex(t => AGO.test(t)), can = facts.filter(t => !AGO.test(t) && !own(t) && !L.PAY.test(t) && !L.HELD.test(t));
    // One that is no place for sure ("Klang Valley"): only in a line with when it was posted, right before it.
    const beside = when > 0 && plain.some(l => l.i >= from && l.text.includes(facts[when - 1]) && l.text.includes(facts[when]));
    const place = can.find(t => L.place(t)) || (beside && can.includes(facts[when - 1]) && near(facts[when - 1]) ? facts[when - 1] : '');
    const {text, more} = body(page, about);
    if (!text) return refuse('the ad has no text yet');
    const closed = page.lines.some(l => l.i > from && l.i <= from + 14 && /^no longer accepting applications$/i.test(l.text));
    return {value: {url: want.url, role: role.slice(0, 240), company: (called || whose.text).slice(0, 200), company_url: whose.to ? `${whose.to.url}/` : '', location: place.slice(0, 240),
      date_posted: '', date_posted_estimate: when >= 0 ? posted(facts[when]) : '', description: text.slice(0, 20000), description_html: '',
      description_truncated: more || text.length > 20000, closed}};
  };
  /** The ad's text: the lines of the block "About the job" heads, up to the next part of the page. */
  function body(page, about) {
    const has = b => L.linesOf(page, b).some(l => l.i > about.i && !l.said && !l.control);
    let block = L.smallest(about.up, has);
    if (!block) return {text: ''};
    // Larger, while what it adds is text of the ad: no other part's head, no link to a person, company or job.
    const fits = b => b.from === about.i && !L.linesOf(page, b).some(l => l.i > about.i && PART.test(l.text) && l.text.split(' ').length <= 8 && (l.heading || l.bold)) && !L.linksOf(page, b).some(k => k.to);
    if (fits(block)) block = L.largest(block, b => fits(b)) || block;
    const lines = [];
    for (const l of page.lines.slice(about.i + 1, block.to)) {
      if (block.from !== about.i && PART.test(l.text) && l.text.split(' ').length <= 8) break; // drawn flat: up to the next head
      if (!l.said && !l.control) lines.push(l.text);
    }
    return {text: lines.join('\n'), more: page.controls.some(c => c.seen && L.within(c.block, [block]) && /^(?:…|\.\.\.)?\s*(?:show |see )?more$/i.test(c.words))};
  }
  Object.assign(L, {posted});
})();

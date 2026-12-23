/*
 * The second way to read LinkedIn's jobs (1.27.0, lasting.js): the jobs a
 * search lists, and one ad.
 *
 * - job_search: its cards (lastingcards.js) link to a job each; never the
 *   similar jobs, nor the ad shown beside the list (the part of the page with
 *   "About the job").
 * - job_ad: the ad's number in the address; its title and company as the
 *   page's title gives them ("Title | Company"), both drawn above "About the
 *   job", the company as a link to its page. Beside a search, whose title is
 *   the search's: the title is the link to that ad nearest above "About the
 *   job". A link to another ad there: the ad before is still shown, and
 *   nothing is read.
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
    const shown = adPart(page), asked = lower([L.titled(), new URLSearchParams(location.search).get('keywords')].join(' '));
    const list = L.cards({...page, links: page.links.filter(k => !shown || !L.within(k.block, [shown]))}, ['job'], t => /\bjobs? in\b|^jobs$/i.test(t) || lower(t).split(' ').filter(w => w.length > 2 && asked.includes(w)).length > 1);
    if (list.refused) return list;
    const base = {url: location.href, page: Number(new URLSearchParams(location.search).get('start') || 0) / 25 + 1 | 0, atBottom: true};
    if (!list.cards.length) return L.nothing(page, []) ? {value: {...base, jobs: [], signature: '', empty: true, loading: false, hasNext: false}} : refuse('no job with a link of its own');
    if (L.nothing(page, list.cards)) return refuse('it says it found nothing, and shows jobs', true);
    const jobs = [], seen = new Set();
    const unread = [];
    const first = wholeLinks(page, list.cards);
    for (const card of list.cards) {
      if (seen.has(card.key)) continue;
      const name = L.nameOf(page, card) || first(card), [company, place] = name ? L.saysAfter(page, card, name, 2) : [];
      if (!name || !company || AGO.test(company.text) || ABOUT.test(name.name)) { unread.push(card.to.url); continue; }
      seen.add(card.key);
      const to = companyOf(company.links), words = L.linesOf(page, card.block).filter(l => !l.said).map(l => l.text).join(' ');
      jobs.push({url: card.to.url, role: name.name.slice(0, 240), company: company.text.slice(0, 200), ...(to ? {company_url: `${to.url}/`} : {}), location: place && !AGO.test(place.text) ? place.text.slice(0, 240) : '',
        date_posted: '', date_posted_estimate: posted(words), description: words.slice(0, 6500), description_truncated: true});
      if (jobs.length >= 40) break;
    }
    if (!jobs.length || unread.length > jobs.length / 2) return refuse('its jobs do not say what they are for sure');
    return {value: {...base, jobs, ...(unread.length ? {unread} : {}), empty: false, loading: false, signature: jobs.map(j => j.url).join('|'), hasNext: L.goesOn(page, current(page) || base.page) === true}};
  };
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
  /** The page the list's own numbers say it is on, or 0. */
  function current(page) {
    const on = page.controls.filter(c => c.seen && /^(?:true|page)$/.test(c.el.getAttribute('aria-current') || '')).map(c => Number(/(\d{1,4})$/.exec(c.label || c.words)?.[1] || 0)).filter(Boolean);
    return on.length === 1 ? on[0] : 0;
  }

  L.reads.job_ad = (args, page) => {
    const want = L.address(args.url), here = L.address(location.href), ids = new URLSearchParams(location.search).getAll('currentJobId'), alone = here?.kind === 'job';
    if (want?.kind !== 'job' || !(alone ? here.id === want.id : /^\/jobs(?:\/|$)/.test(location.pathname) && ids.length === 1 && ids[0] === want.id)) return refuse('the address is another job', true);
    const abouts = page.lines.filter(l => ABOUT.test(l.text) && !l.control && !l.said);
    if (abouts.length !== 1) return refuse('no one "About the job" on the page');
    const about = abouts[0], plain = page.lines.filter(l => l.i < about.i && !l.said && !l.control);
    // The ad's head: its title, and its company as a link to its page near it.
    const parts = alone ? L.titled().split(L.titled().includes(' | ') ? /\s+\|\s+/ : /\s+[-–—]\s+(?=(?:(?!\s[-–—]\s).)*$)/) : [], [role, company] = parts;
    const mine = page.links.filter(k => k.to?.key === want.key && k.block.from < about.i), told = mine.filter(k => page.lines.slice(k.block.from, k.block.to).length === 1).at(-1);
    let title;
    if (role && company) {
      title = plain.filter(l => lower(bare(l.text)) === lower(role) || lower(l.text).startsWith(`${lower(role)} (verified`)).at(-1);
      if (!title) return refuse('the title in the page\'s title is not on the page');
    } else title = told ? page.lines[told.block.from] : alone ? plain.filter(l => (l.heading || l.bold) && !l.links.some(k => k.to) && !own(l.text)).at(0) : null;
    if (!title || L.suggests(title.text) || PART.test(title.text)) return refuse('no title for this ad');
    const names = plain.filter(l => Math.abs(l.i - title.i) <= 4 && l.i !== title.i && companyOf(l.links) && !own(l.text));
    const its = company ? names.filter(l => lower(l.text) === lower(company)) : names;
    if (!its.length || new Set(its.map(l => companyOf(l.links).key)).size !== 1 || new Set(its.map(l => lower(l.text))).size !== 1) return refuse('no one company for this ad', names.length > 0);
    // With no title of the page's own: the company has to be told twice (its address has its name's words).
    if (!company && !L.agrees(its[0].text, companyOf(its[0].links).id) && !told) return refuse('nothing says which ad this is');
    const from = Math.min(title.i, its[0].i);
    if (page.links.some(k => k.to?.kind === 'job' && k.to.key !== want.key && k.block.to > from && k.block.from <= about.i && L.smallest(k.block, b => L.inBlock(b, title.i) && !L.suggests(page.lines[b.from]?.text || '')) && !L.heads(page, page.links.filter(x => x.to?.kind === 'job')).some(h => h.no && L.governs(h, k)))) return refuse('another ad is still shown', true);
    // Place, when, applicants: after the title and the company, before the ad's text; in one line or a line each.
    const facts = plain.filter(l => l.i > Math.max(title.i, its[0].i) && l.i <= Math.max(title.i, its[0].i) + 6).flatMap(l => l.text.split(/\s*·\s*/)).map(compact).filter(Boolean);
    const when = facts.findIndex(t => AGO.test(t)), place = when > 0 ? facts[when - 1] : '';
    const {text, more} = body(page, about);
    if (!text) return refuse('the ad has no text yet');
    const closed = page.lines.some(l => l.i > from && l.i <= from + 14 && /^no longer accepting applications$/i.test(l.text));
    return {value: {url: want.url, role: (role && lower(role) === lower(bare(title.text)) ? role : bare(title.text)).slice(0, 240), company: (company || its[0].text).slice(0, 200), company_url: `${companyOf(its[0].links).url}/`, location: place && !own(place) ? place.slice(0, 240) : '',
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

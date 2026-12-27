/*
 * The second way to read a company's LinkedIn pages (1.27.0, lasting.js): its
 * number and name (its People page), its facts (its About page), and the
 * companies a search found.
 *
 * - Which company: the page's address, and the name in the page's title drawn
 *   on the page too. A title that says nothing: a line that has the address's
 *   words, and a second sign (a heading, "Follow <name>", its logo's name).
 *   Links of the page's own pages to another company: it is still the last
 *   one's page, and nothing is read.
 * - What is the company's own: what stands nearer to its name than to any
 *   link to another company, and not under a head of LinkedIn's suggestions.
 * - Its number: every one of its own links to its people and to its jobs
 *   holds that one number, or (with related pages) it among theirs, and one of
 *   them speaks for the company (speaker()): "work here" between its name and
 *   its tabs, as many as the page says elsewhere, or first in the card that
 *   counts its people. How many alone, under its name, may be the group's it
 *   is part of: only with a second link of its own to that number. A card that
 *   names a rival, a former or the reader's own employer in plain words has
 *   such links too. Links that name two are a refusal, as is a group alone.
 * - Its facts: the lines after LinkedIn's labels (or before them, where every
 *   label says so: "1,001-5,000 employees" over "Company size"), in the run of
 *   labels under "Overview", else the one that holds most of them; its
 *   overview: the lines from "Overview" to them.
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, refuse} = L;
  const PAGES = /:\s*(?:people|about|jobs|posts|life|overview|home|insights|events|products|services|videos|orang|perihal|pekerjaan)$/i; // the last ones in Malay
  const COMPANIES = ['company', 'school', 'showcase'];

  /** The company this page is of: {name, line, own(line or link) → whether it is the company's own} or {refused}. */
  function company(page, asked, on) {
    const here = L.address(location.href), want = L.address(asked);
    if (!want || here?.key !== want.key || on && here.page !== on) return refuse('the address is another page', true);
    const pages = page.links.filter(k => COMPANIES.includes(k.to?.kind)), mine = pages.filter(k => k.to.key === want.key), others = pages.filter(k => k.to.key !== want.key);
    // The page's own tabs (Home, About, People...) are to its own pages.
    const tabs = [...new Set(pages.filter(k => /^(?:people|about|jobs|posts)$/.test(k.to.page) && page.lines.slice(k.block.from, k.block.to).some(l => lower(l.text) === k.to.page)).map(k => k.to.key))];
    if (tabs.length && !tabs.includes(want.key)) return refuse('the address and the page\'s own links name two companies', true);
    const title = compact(L.titled().replace(PAGES, ''));
    const plain = page.lines.filter(l => !l.said && !l.control && !l.links.some(k => k.to && k.to.key !== want.key || k.to?.page));
    const told = [...mine.flatMap(k => k.labels), ...page.controls.map(c => c.label).filter(t => /^(?:follow|message|unfollow)\s/i.test(t))].map(t => lower(L.named(t)));
    let line;
    if (title) {
      line = plain.find(l => lower(l.text) === lower(title));
      if (!line) return refuse('the name in the page\'s title is not on the page');
      if (!mine.length && !L.agrees(title, want.id)) return refuse('nothing on the page is of this address');
    } else {
      const named = plain.filter(l => l.text.split(' ').length <= 14 && L.agrees(l.text, want.id) && (l.heading || l.bold || told.includes(lower(l.text))));
      if (new Set(named.map(l => lower(l.text))).size !== 1) return refuse(named.length ? 'two names agree with the address' : 'no name agrees with the address', named.length > 1);
      line = named[0];
    }
    const among = new Set(others), numbered = page.links.filter(k => k.to?.ids);
    const heads = L.heads(page, [...others, ...numbered, ...page.links.filter(k => k.to?.kind === 'person')]).filter(h => h.no);
    // The name can stand on the page more than once (a bar that stays as one scrolls): near any of them is near it.
    const said = plain.filter(l => lower(l.text) === lower(line.text)), has = b => said.some(l => L.inBlock(b, l.i));
    const isOwn = (from, i, link) => {
      for (let b = from; b && !has(b); b = b.up) if (L.linksOf(page, b).some(k => among.has(k))) return false;
      return !heads.some(h => { let b = from; while (b && b !== h.block) b = b.up; return !!b && (h.line.said || i > h.line.i) && i <= h.end && !(link && has(from)); });
    };
    // Drawn in capitals, the page's title has it as it is written.
    return {name: title || line.text, key: want.key, id: want.id, line, has, own: x => (x.block ? isOwn(x.block, x.block.from, true) : isOwn(x.up, x.i))};
  }

  const HERE = /\bwork(?:s|ed)? here\b/i, STAFF = /\b(?:people|connections?|members?|employees?|staff|team|insights|workforce)\b/i;
  const HOW_MANY = /(\d[\d,.]*)\s*([km])?\s*(?:[-\u2013\u2014]\s*(\d[\d,.]*)\s*([km])?|(\+))?\s*(?:associated members|employees|members|pekerja|ahli berkaitan)\b/i;
  const IN_ALL = /^(?:(?:see|show|discover|view)(?: all)? )?\d[\d,.]* (?:associated members|employees|members|pekerja|ahli berkaitan)(?: on linkedin)?\W*$/i; // not "610 employees live in Selangor"
  const amount = (n, k) => Math.round(parseFloat(n.replace(/,/g, '')) * ({k: 1e3, m: 1e6}[lower(k)] || 1));
  /** How many work there by these words: {from, to, exact} ("1,234 employees", "1K-5K employees"), or null. */
  function howMany(text) {
    const m = HOW_MANY.exec(text);
    if (!m) return null;
    const from = amount(m[1], m[2]), to = m[3] ? amount(m[3], m[4]) : m[5] ? Infinity : from;
    return {from, to, exact: to === from && !m[2]};
  }
  /** Whether a link to people or jobs speaks for the company the page is of (c), by what is said around it. */
  function speaker(page, c) {
    // A number on a line of its own is said with the next ("1,234", "associated members").
    const said = i => { const l = page.lines[i]; return l ? (/^[\d,.]+$/.test(l.text) ? `${l.text} ${page.lines[i + 1]?.text || ''}` : l.text) : ''; };
    const counts = page.lines.filter(l => !l.said && c.own(l)).map(l => ({i: l.i, n: IN_ALL.test(said(l.i)) ? howMany(said(l.i)) : null})).filter(x => x.n?.exact);
    const tabs = page.links.filter(k => k.to?.key === c.key && k.block.from > c.line.i && (k.to.page || PAGES.test(`:${said(k.block.from)}`))).map(k => k.block.from), tab = Math.min(...tabs, c.line.i + 13);
    // What stands under the company's own name before its tabs, and under no other head.
    const inTop = k => k.block.from > c.line.i && k.block.from < tab && !page.lines.slice(c.line.i + 1, k.block.from).some(l => l.heading || l.bold);
    const numbered = page.links.filter(k => k.to?.ids?.length && c.own(k));
    // A head like "People highlights", never "People at Bluewater Logistics".
    const called = new Set(lower(c.name).split(' ')), staff = t => STAFF.test(t) && t.split(' ').slice(1).every(w => !/^\p{Lu}/u.test(w) || STAFF.test(w) || called.has(lower(w)));
    const spoken = k => {
      const words = L.linesOf(page, k.block).map(l => l.text).join(' '), here = HERE.test(words);
      let card = k.block;
      while (card.up && !c.has(card.up)) card = card.up;
      if (here && tabs.length && inTop(k)) return 'sure'; // "Farah & 21 other connections work here", under its name: at this one
      const n = howMany(words) || (k.block.from < k.block.to ? howMany(said(k.block.from)) : null), others = counts.filter(x => !L.inBlock(k.block, x.i));
      if (n?.exact && others.some(x => x.n.from === n.from)) return 'sure'; // the page says as many elsewhere
      if (n && !n.exact && others.length && !others.some(x => x.n.from >= n.from && x.n.from <= n.to)) return '';
      const told = new Set([...counts, ...(n?.exact ? [{n}] : [])].map(x => x.n.from));
      const mixed = told.size > 1; // two counts of people on the page: one may be another company's
      if ((n || here) && inTop(k)) return n && others.length && !mixed ? 'sure' : 'said';
      // The members card: how many they are comes first in it, under no more than a head that speaks of people.
      const at = counts.find(x => L.inBlock(card, x.i) && x.i <= k.block.to)?.i ?? (n || here ? k.block.from : -1);
      if (at < card.from || at > card.from + 2 || ![...page.lines.slice(card.from, at), ...page.lines.slice(at + 1, k.block.from)].every(l => l.control || staff(l.text))) return '';
      if (mixed) return 'said';
      // With nothing else in it: only right after its tabs, a button or such a head, never after a line that could name another.
      const last = page.lines.slice(0, card.from).findLast(l => !l.said);
      return card.to - card.from > 2 || !last || last.control || last === c.line || staff(last.text) || last.links.some(x => x.to?.key === c.key) ? 'sure' : 'said';
    };
    // Under the name alone, with nothing else that says so, it may be of the group the company is part of.
    return (k, once = false) => { const how = spoken(k); return once ? !!how : how === 'sure' || how === 'said' && (c.id === k.to.ids[0] || numbered.some(x => x.to.ids.includes(k.to.ids[0]) && x.block.from !== k.block.from)); };
  }

  L.reads.company_people = (args, page) => {
    const c = company(page, args.url, 'people');
    if (c.refused) return c;
    const links = page.links.filter(k => k.to?.ids?.length && c.own(k)), speaks = speaker(page, c);
    const singles = links.filter(k => k.to.ids.length === 1), groups = links.filter(k => k.to.ids.length > 1), told = singles.filter(k => speaks(k));
    const ids = [...new Set(singles.map(k => k.to.ids[0]))], id = told[0]?.to.ids[0];
    // Another number beside its own, in a link that says nothing of the company: only when two of its links say its own.
    const second = new Set(singles.filter(k => speaks(k, true)).map(k => k.to.ids[0])).size > 1;
    if (second || id && ids.length > 1 && told.length < 2) return refuse('its own links hold different numbers', true);
    if (!id) return refuse(ids.length ? 'nothing says its links are its own' : groups.length ? 'its links are for a group of pages' : 'no link of its own holds its number');
    if (groups.some(k => !k.to.ids.includes(id) && (speaks(k) || told.length < 2))) return refuse('its own links hold different numbers', true);
    // The number its top card is keyed by, where LinkedIn still writes one: among a group's, and not this one, it says which.
    const key = /^pages\.topCard\.(\d{1,24})$/.exec(document.querySelector('[componentkey^="pages.topCard."]')?.getAttribute('componentkey') || '')?.[1];
    if (key && key !== id && groups.some(k => k.to.ids.includes(key))) return refuse('a related page\'s number', true);
    return {value: {company_id: id, company_name: c.name.slice(0, 200)}};
  };

  // ---- About

  const NAMES = {industry: 'industry|industries|industri', 'company size': 'company size|saiz syarikat', website: 'website|laman web', headquarters: 'headquarters|ibu pejabat'};
  const WORDS = `${Object.values(NAMES).join('|')}|type|company type|founded|specialties|phone|verified page|verified since|locations?|jenis|ditubuhkan|pengkhususan`;
  const LABEL = new RegExp(`^[^\\p{L}\\d]*(${WORDS})[^\\p{L}\\d]*$`, 'iu'), INLINE = new RegExp(`^(${WORDS})\\s*:\\s*(\\S.*)$`, 'i');
  const FACTS = /^(?:(?:company |more |key |basic )?(?:details|facts|info|information|about)|at a glance|see (?:more|less))$/i;
  const OVERVIEW = /^(?:overview|about us|gambaran keseluruhan)$/i;
  const URLISH = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i, SIZE = /^\d.*(?:employees?|pekerja)\b/i;
  const labelled = text => { const t = lower(text); return Object.keys(NAMES).find(k => NAMES[k].split('|').includes(t)) || t; };
  /** The labels in a run of lines, each with the lines after it: the run under "Overview", else the one that has most; null when two have as many. */
  function facts(page, lines) {
    const runs = [], over = page.lines.findLast(l => !l.said && OVERVIEW.test(l.text))?.i ?? -1;
    let run = null, gap = 0;
    lines.forEach((l, at) => {
      if (OVERVIEW.test(l.text)) run = null;
      const alone = LABEL.exec(l.text), told = alone ? null : INLINE.exec(l.text), first = !alone && !told && l.bits.length > 1 ? LABEL.exec(l.bits[0].text) : null;
      const label = labelled((alone || told || first)?.[1]);
      if (!label) { if (run && ++gap > 4) run = null; else if (run) run.entries.at(-1).values.push(l.text); return; }
      if (!run) runs.push(run = {at, line: l, entries: []});
      gap = 0;
      run.entries.push({label, line: l, alone: !!alone, before: alone && at && !LABEL.test(lines[at - 1].text) ? lines[at - 1].text : '', values: told ? [compact(told[2])] : first ? [compact(l.bits.slice(1).map(b => b.text).join(' '))] : []});
    });
    const under = runs.filter(r => over >= 0 && r.line.i > over), some = under.length ? under : runs;
    const count = r => new Set(r.entries.map(e => e.label)).size, most = Math.max(0, ...some.map(count)), best = some.filter(r => count(r) === most);
    // A page with an overview has its facts under it: those before it are someone else's.
    const one = most >= 2 && best.length === 1 && (over < 0 || under.length) ? turned(page, best[0]) : null;
    return one && !headed(page, one, over) ? (one.above ? one : rowed(one)) : null;
  }
  /** Labels in a row of their own and their values in the next ("Industry", "Company size", "Headquarters", then what they are):
   *  each gets the value in its place. Where those do not fit, the last label keeps none that cannot be told to be its own. */
  function rowed(run) {
    const told = e => (e.label === 'website' ? URLISH : SIZE).test(e.values[0] || ''), entries = [...run.entries];
    for (let from = 0, to = 0; from < entries.length; from = ++to) {
      while (to + 1 < entries.length && entries[to].alone && !entries[to].values.length) to++;
      if (to === from) continue;
      const last = entries[to], placed = entries.slice(from, to + 1).map((e, n) => ({...e, values: last.values.slice(n, n + 1)}));
      const fit = last.alone && last.values.length === placed.length && placed.every(e => !/^(?:website|company size)$/.test(e.label) || told(e));
      if (fit) entries.splice(from, placed.length, ...placed);
      else if (last.alone && !(/^(?:website|company size)$/.test(last.label) && told(last))) entries[to] = {...last, values: []};
    }
    return {...run, entries};
  }
  /** Whether these facts stand in a part of their own that a name begins, not the company's ("Bluewater Logistics", then its industry). */
  function headed(page, run, over) {
    const last = run.entries.at(-1).line, all = L.smallest(run.line.up, b => L.inBlock(b, last.i)), block = all && L.largest(all, b => !L.inBlock(b, over));
    const first = block && page.lines.slice(block.from, run.line.i - (run.above ? 1 : 0)).find(l => !l.said && !l.control);
    return over >= 0 && !!first && first.i > over + 1 && first.text.split(' ').length <= 8 && !/[.!?…]$/.test(first.text) && !FACTS.test(first.text);
  }
  /** A run whose values stand over their labels, read that way; null when its labels do not all say the same. */
  function turned(page, run) {
    const fits = (label, v) => !!v && (label === 'website' ? URLISH.test(v) : SIZE.test(v)), votes = [];
    for (const e of run.entries) {
      if (e.label === 'website' || e.label === 'company size') { const up = fits(e.label, e.before), down = fits(e.label, e.values[0]); if (up !== down) votes.push(up); }
      const pair = e.alone && L.smallest(e.line.up, b => L.linesOf(page, b).filter(l => !l.said && !l.control).length > 1), its = pair ? L.linesOf(page, pair).filter(l => !l.said && !l.control) : [];
      if (e.alone && its.length === 2) votes.push(its[1] === e.line);
    }
    if (new Set(votes).size > 1) return null;
    return votes[0] ? {...run, at: run.at - 1, above: true, entries: run.entries.map(e => ({...e, values: e.before ? [e.before] : []}))} : run;
  }
  L.reads.company_about = (args, page) => {
    const c = company(page, args.url, 'about');
    if (c.refused) return c;
    const mine = page.lines.filter(l => !l.said && !l.control && c.own(l)), run = facts(page, mine);
    if (!run) return refuse('its facts are not on the page');
    const out = {}, unsure = []; // unsure: a label is there, and what follows it is not such a value
    for (const [label, ok] of [['industry', v => !/^\d|https?:/.test(v)], ['company size', v => SIZE.test(v)], ['website', v => URLISH.test(v)], ['headquarters', v => !URLISH.test(v)]]) {
      const its = run.entries.filter(e => e.label === label);
      if (its.length > 1) return refuse(`two lines for ${label}`, true);
      const v = its[0]?.values[0] || '';
      out[label] = v && ok(v) && v.length <= 200 ? v : '';
      if (its.length && !out[label]) unsure.push({'company size': 'size'}[label] || label);
    }
    const size = /^[\d,.+km\s–-]+(?:employees?|pekerja)/i.exec(out['company size'])?.[0].replace(/pekerja/i, 'employees') || ''; // the one word HyPlug knows it by
    const before = mine.slice(0, run.at), over = page.lines.findLast(l => l.i < run.line.i && !l.said && OVERVIEW.test(l.text) && l !== c.line)?.i ?? -1; // its head can be a button that folds it
    // A few words each after the last whole sentence are labels and values of a kind not known here, not the overview's.
    let text = over < 0 ? [] : before.filter(l => l.i > over && l.i !== c.line.i).map(l => l.text);
    const last = text.findLastIndex(t => /[.!?…]["'”’)]?$/.test(t) || t.split(' ').length > 8);
    if (last >= 0 && text.slice(last + 1).every(t => t.split(' ').length <= 6)) text = text.slice(0, last + 1);
    const about = compact(text.join(' '));
    return {value: {name: c.name.slice(0, 200), industry: out.industry, size, website: out.website, headquarters: out.headquarters, about: about.slice(0, 4000), ...(unsure.length ? {unsure} : {})}};
  };

  // ---- The companies a search found

  L.reads.company_search = (args, page) => {
    const words = new URLSearchParams(location.search).get('keywords'), all = /\/all\/?$/.test(location.pathname);
    if (!/^\/search\/results\/(?:companies|all)\/?$/.test(location.pathname) || lower(words) !== lower(args.name)) return refuse('the address is another search', true);
    const list = L.cards(page, COMPANIES, t => /^companies$/i.test(t), c => employer(page, c));
    if (list.refused || list.loading) return list;
    // Nothing found, or another spelling's results: no company of this name.
    if (L.nothing(page, list.cards) || L.respelt(page)) return {value: {companies: [], empty: true}};
    const companies = [], seen = new Set(), unread = list.unread.map(u => `${u}/`);
    for (const card of list.cards) {
      if (card.to.kind !== 'company' || seen.has(card.key)) continue;
      const name = L.nameOf(page, card);
      if (!name) { unread.push(`${card.to.url}/`); continue; }
      if (all && !lower(name.name).includes(lower(args.name))) continue;
      seen.add(card.key);
      const line = L.saysAfter(page, card, name, 1)[0];
      companies.push({url: `${card.to.url}/`, name: name.name.slice(0, 200), subtitle: (line?.text || '').slice(0, 300)});
      if (companies.length >= 10) break;
    }
    if (!companies.length || unread.length - list.unread.length > companies.length / 2) return refuse('no result says its name for sure');
    return {value: {companies, empty: false, ...(L.open(page) ? {open: true} : {}), ...(unread.length ? {unread} : {})}};
  };
  /** Whether this company is only said on a person's own card (the recruiter's, beside the results): their link and it stand in a few lines, theirs first. */
  function employer(page, card) {
    const mutual = L.mutualLinks(page), who = k => k.to?.kind === 'person' && !mutual.has(k) && k.block.from < card.links[0].block.from;
    const b = L.smallest(card.links[0].block, x => L.linksOf(page, x).some(who));
    return !!b && b.to - b.from <= 8 && !L.linksOf(page, b).some(k => COMPANIES.includes(k.to?.kind) && k.to.key !== card.key);
  }
  L.company = company;
})();

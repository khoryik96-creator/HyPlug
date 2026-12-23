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
 *   holds that one number, or (with related pages) it among theirs. Links
 *   that name two are a refusal, as is a group alone.
 * - Its facts: the lines after LinkedIn's labels, in the one run of labels
 *   that holds most of them; its overview: the lines from "Overview" to them.
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, refuse} = L;
  const PAGES = /:\s*(?:people|about|jobs|posts|life|overview|home|insights|events|products|services|videos)$/i;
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
    return {name: title || line.text, line, own: x => (x.block ? isOwn(x.block, x.block.from, true) : isOwn(x.up, x.i))};
  }

  L.reads.company_people = (args, page) => {
    const c = company(page, args.url, 'people');
    if (c.refused) return c;
    const links = page.links.filter(k => k.to?.ids?.length && c.own(k));
    const singles = [...new Set(links.filter(k => k.to.ids.length === 1).map(k => k.to.ids[0]))], groups = links.filter(k => k.to.ids.length > 1);
    if (singles.length > 1) return refuse('its own links hold different numbers', true);
    if (!singles.length) return groups.length ? refuse('its links are for a group of pages') : refuse('no link of its own holds its number');
    const id = singles[0];
    if (groups.some(k => !k.to.ids.includes(id))) return refuse('its own links hold different numbers', true);
    // The number its top card is keyed by, where LinkedIn still writes one: among a group's, and not this one, it says which.
    const key = /^pages\.topCard\.(\d{1,24})$/.exec(document.querySelector('[componentkey^="pages.topCard."]')?.getAttribute('componentkey') || '')?.[1];
    if (key && key !== id && groups.some(k => k.to.ids.includes(key))) return refuse('a related page\'s number', true);
    return {value: {company_id: id, company_name: c.name.slice(0, 200)}};
  };

  // ---- About

  const LABEL = /^[^\p{L}\d]*(industry|industries|company size|website|headquarters|type|company type|founded|specialties|phone|verified page|verified since|locations?)[^\p{L}\d]*$/iu;
  const URLISH = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i;
  /** The labels in a run of lines, each with the lines after it: the run that has most, or null when two have as many. */
  function facts(lines) {
    const runs = [];
    let run = null, gap = 0;
    lines.forEach((l, at) => {
      const alone = LABEL.exec(l.text), first = !alone && l.bits.length > 1 ? LABEL.exec(l.bits[0].text) : null;
      const label = (alone || first)?.[1].toLowerCase();
      if (!label) { if (run && ++gap > 4) run = null; else if (run) run.entries.at(-1).values.push(l.text); return; }
      if (!run) runs.push(run = {at, entries: []});
      gap = 0;
      run.entries.push({label, values: first ? [compact(l.bits.slice(1).map(b => b.text).join(' '))] : []});
    });
    const count = r => new Set(r.entries.map(e => e.label)).size, most = Math.max(0, ...runs.map(count)), best = runs.filter(r => count(r) === most);
    return most >= 2 && best.length === 1 ? best[0] : null;
  }
  L.reads.company_about = (args, page) => {
    const c = company(page, args.url, 'about');
    if (c.refused) return c;
    const mine = page.lines.filter(l => !l.said && !l.control && c.own(l)), run = facts(mine);
    if (!run) return refuse('its facts are not on the page');
    const out = {}, unsure = []; // unsure: a label is there, and what follows it is not such a value
    for (const [label, ok] of [['industry', v => !/^\d|https?:/.test(v)], ['company size', v => /^\d.*employees?\b/i.test(v)], ['website', v => URLISH.test(v)], ['headquarters', v => !URLISH.test(v)]]) {
      const its = run.entries.filter(e => e.label === label || label === 'industry' && e.label === 'industries');
      if (its.length > 1) return refuse(`two lines for ${label}`, true);
      const v = its[0]?.values[0] || '';
      out[label] = v && ok(v) && v.length <= 200 ? v : '';
      if (its.length && !out[label]) unsure.push({'company size': 'size'}[label] || label);
    }
    const size = /^[\d,.+km\s–-]+employees?/i.exec(out['company size'])?.[0] || '';
    const before = mine.slice(0, run.at), head = before.findLastIndex(l => /^(?:overview|about us)$/i.test(l.text) && l !== c.line);
    // A few words each after the last whole sentence are labels and values of a kind not known here, not the overview's.
    let text = head < 0 ? [] : before.slice(head + 1).map(l => l.text);
    const last = text.findLastIndex(t => /[.!?…]["'”’)]?$/.test(t) || t.split(' ').length > 8);
    if (last >= 0 && text.slice(last + 1).every(t => t.split(' ').length <= 6)) text = text.slice(0, last + 1);
    const about = compact(text.join(' '));
    return {value: {name: c.name.slice(0, 200), industry: out.industry, size, website: out.website, headquarters: out.headquarters, about: about.slice(0, 4000), ...(unsure.length ? {unsure} : {})}};
  };

  // ---- The companies a search found

  L.reads.company_search = (args, page) => {
    const words = new URLSearchParams(location.search).get('keywords'), all = /\/all\/?$/.test(location.pathname);
    if (!/^\/search\/results\/(?:companies|all)\/?$/.test(location.pathname) || lower(words) !== lower(args.name)) return refuse('the address is another search', true);
    const list = L.cards(page, COMPANIES, t => /^companies$/i.test(t));
    if (list.refused) return list;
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
    return {value: {companies, empty: false, ...(unread.length ? {unread} : {})}};
  };
  L.company = company;
})();

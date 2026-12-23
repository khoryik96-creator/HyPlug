/*
 * The second way to read people on LinkedIn (1.27.0, lasting.js): the people
 * a search at a company found (Find HR), whose profile a page is, and the part
 * of a profile where its own More button stands.
 *
 * - people_search: only for the search asked for, whose address holds exactly
 *   the company's number (and the country's). Its cards: lastingcards.js.
 * - Whose profile: the page's address, and the name in the page's title drawn
 *   on the page too. A title that says nothing: the one name on the page, in
 *   no link to someone else, that has the address's words. Links of the page
 *   to another person's contact info or details: it is still the last one's.
 * - The profile's top part: the largest block around that name with no head of
 *   the profile's sections (About, Experience...), nothing of the site's bar
 *   and no other person, and with what only it has: Contact info, or a button
 *   to connect with or message them.
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, own, bare, refuse} = L;

  /** Whether the page's address holds a filter to exactly this number (currentCompany=["1001"]). */
  function heldTo(name, id) {
    const values = new URLSearchParams(location.search).getAll(name);
    return values.length === 1 && /^\W*\d{1,24}\W*$/.test(values[0]) && values[0].match(/\d+/)[0] === id;
  }
  // A keyword as a word of its own in a title, as today's reader matches it (reader.js readHRSearch).
  const hits = (keywords, title) => keywords.split(',').map(compact).filter(w => w && new RegExp(`(?:^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?:$|[^a-z0-9])`, 'i').test(title));

  L.reads.people_search = (args, page) => {
    const {company_id: company, geo_id: country} = args.pinned || {};
    if (!/^\/search\/results\/people\/?$/.test(location.pathname) || !/^\d{1,24}$/.test(company || '') || !heldTo('currentCompany', company) || country && !heldTo('geoUrn', country)) {
      return refuse('the address is another search', true);
    }
    const list = L.cards(page, ['person'], t => /^people$/i.test(t));
    if (list.refused) return list;
    if (!list.cards.length) return L.nothing(page, []) ? {value: {people: [], signature: '', empty: true, hasNext: false}} : refuse('no result');
    if (L.nothing(page, list.cards)) return refuse('it says it found nothing, and shows people', true);
    const people = [], seen = new Set(), unread = [...list.unread];
    for (const card of list.cards) {
      if (seen.has(card.key)) continue;
      const name = L.nameOf(page, card), [title, place] = name ? L.saysAfter(page, card, name, 2) : [];
      if (!name || !title || own(name.name)) { unread.push(card.to.url); continue; }
      seen.add(card.key);
      const matched = hits(args.keywords, title.text);
      if (matched.length) people.push({url: card.to.url, name: name.name.slice(0, 200), title: title.text.slice(0, 500), location: isPlace(place) ? place.text.slice(0, 240) : '', matched: matched.join(', ')});
      if (seen.size >= 40) break;
    }
    if (!seen.size || unread.length - list.unread.length > seen.size / 2) return refuse('its results do not say who they are for sure');
    const n = Number(new URLSearchParams(location.search).get('page')) || 1;
    return {value: {people, signature: [...seen].join('|'), empty: false, hasNext: L.goesOn(page, n) === true, ...(unread.length ? {unread} : {})}};
  };
  /** Whether a line can be a place: short, no sentence. */
  const isPlace = l => !!l && l.text.split(' ').length <= 10 && !/[?!:]|\.$/.test(l.text) && !/\bcurrent\b.*\bat\b/i.test(l.text);

  // ---- Whose profile

  const SECTION = /^(?:about|activity|experience|education|skills|featured|highlights|services|licenses & certifications|volunteering|projects|languages|interests|recommendations|courses|honors & awards|publications|organizations|people also viewed|resources|analytics)$/i;
  const NAMELESS = /^(?:view|open|see)\b/i;

  /** The person this profile is of: {name, lines: [where it stands], id} or refused. */
  function whose(page, asked) {
    const here = L.address(location.href), want = L.address(asked);
    if (!want || want.kind !== 'person' || here?.key !== want.key) return refuse('the address is another page', true);
    const people = page.links.filter(k => k.to?.kind === 'person'), pages = people.filter(k => /^(?:overlay\/contact-info|details\/|recent-activity)/.test(k.to.page));
    if (pages.length && !pages.some(k => k.to.key === want.key)) return refuse('the address and the page\'s own links name two people', true);
    const apart = L.site(page), plain = page.lines.filter(l => !l.said && !l.control && !L.MUTUAL.test(l.text) && !NAMELESS.test(l.text) && !L.within(l.up, apart) && !l.links.some(k => k.to && k.to.key !== want.key));
    const title = L.titled();
    if (title) {
      const names = [title, title.split(/\s+[-–|]\s+/)[0]].map(lower), first = plain.find(l => names.includes(lower(bare(l.text))) || names.includes(lower(l.text)));
      const line = first || plain.find(l => names.some(n => n.split(' ').length > 1 && lower(l.text).startsWith(`${n}, `) && l.text.split(' ').length <= n.split(' ').length + 4));
      if (!line) return refuse('the name in the page\'s title is not on the page');
      const said = bare(line.text), name = lower(said) === lower(title) ? title : said; // in capitals: as the title writes it
      return {name, id: want.id, key: want.key, lines: plain.filter(l => lower(bare(l.text)) === lower(name))};
    }
    const named = plain.filter(l => { const t = bare(l.text); return t.split(' ').length <= 10 && !SECTION.test(t) && L.slugWords(want.id).length > 0 && L.agrees(t, want.id) && !/[:?!]|\bat\b/i.test(t); });
    if (new Set(named.map(l => lower(bare(l.text)))).size !== 1) return refuse(named.length ? 'two names agree with the address' : 'no name agrees with the address', named.length > 1);
    return {name: bare(named[0].text), id: want.id, key: want.key, lines: named};
  }

  L.reads.profile = (args, page) => {
    const who = whose(page, args.url);
    if (who.refused) return who;
    if (who.name.split(' ').length > 10) return refuse('the name is not a name');
    return {value: {text: page.lines.filter(l => !l.said).map(l => l.text).join('\n').slice(0, 14000), publicUrl: L.address(args.url).url, name: who.name.slice(0, 150)}};
  };

  /** The profile's own top part, or null: {block, name}. */
  function top(page, asked) {
    const who = whose(page, asked);
    if (who.refused) return {refused: who.refused, name: ''};
    const apart = L.site(page), mutual = L.mutualLinks(page);
    const blocks = [], controls = [];
    for (const line of who.lines) {
      const block = L.largest(line.up, b => !apart.some(a => a.from < b.to && a.to > b.from && !(a.from === a.to)) &&
        !L.linesOf(page, b).some(l => l.i !== line.i && (SECTION.test(l.text) && !l.control || L.suggests(l.text))) && !L.linksOf(page, b).some(k => k.to?.kind === 'person' && k.to.key !== who.key && !mutual.has(k)));
      if (!block) continue;
      const contact = L.linksOf(page, block).some(k => k.to?.key === who.key && k.to.page.startsWith('overlay/contact-info'));
      const inside = page.controls.filter(c => c.block.from >= block.from && c.block.to <= block.to && within(c.block, block));
      if (contact || inside.some(c => /^(?:connect|message|pending|follow|invite .+ to connect|message .+|follow .+)$/i.test(c.words) || /^(?:invite|message|follow) /i.test(c.label))) { blocks.push(block); controls.push(...inside); }
    }
    // More than one: LinkedIn keeps a bar with their name, and a More of its own, as the page scrolls.
    return blocks.length ? {blocks, controls, name: who.name} : {refused: 'the profile\'s own top part is not on the page', name: who.name};
  }
  const within = (block, outer) => { for (let b = block; b; b = b.up) if (b === outer) return true; return false; };

  Object.assign(L, {whose, top, SECTION});
})();

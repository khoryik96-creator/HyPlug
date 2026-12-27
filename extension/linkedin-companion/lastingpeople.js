/*
 * The second way to read people on LinkedIn (1.27.0, lasting.js): the people
 * a search at a company found (Find HR), whose profile a page is, and the part
 * of a profile where its own More button stands.
 *
 * - people_search: only for the search asked for, whose address holds exactly
 *   the company's number (and the country's). Its cards: lastingcards.js.
 *   Never the reader's own card (the one the site's bar links, or with
 *   "Profile viewers"); a card with a line more than a headline and a place,
 *   where nothing says which is which, is told as not read (unread).
 * - Whose profile: the page's address, and the name in the page's title drawn
 *   on the page too (an address by LinkedIn's number for a member says no name:
 *   then the page has to be loaded at it). A title that says nothing: the one name on the page, in
 *   no link to someone else, that has the address's words. Links of the page
 *   to another person's contact info or details: it is still the last one's.
 * - The profile's top part: the largest block around that name with no head of
 *   the profile's sections (About, Experience...), nothing of the site's bar
 *   and no other person, and with what only it has: Contact info, or a button
 *   to connect with or message them; or it stands before the first of those
 *   heads (a post of theirs, with a More of its own, stands under Activity).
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

  const READER = /^(?:profile view(?:er)?s|post impressions|saved items|my items|who(?:'|\u2019)s viewed your profile)\b/i; // on the reader's own card, beside the results

  L.reads.people_search = (args, page) => {
    const {company_id: company, geo_id: country} = args.pinned || {};
    if (!/^\/search\/results\/people\/?$/.test(location.pathname) || !/^\d{1,24}$/.test(company || '') || !heldTo('currentCompany', company) || country && !heldTo('geoUrn', country)) {
      return refuse('the address is another search', true);
    }
    const bar = L.site(page)[0], me = new Set(bar ? L.linksOf(page, bar).map(k => k.to?.key) : []);
    const list = L.cards(page, ['person'], t => /^people$/i.test(t), c => me.has(c.key) || L.linesOf(page, c.block).some(l => READER.test(l.text)));
    if (list.refused || list.loading) return list;
    if (!list.cards.length) return L.nothing(page, []) ? {value: {people: [], signature: '', empty: true, hasNext: false}} : refuse('no result');
    if (L.nothing(page, list.cards)) return refuse('it says it found nothing, and shows people', true);
    const people = [], seen = new Set(), unread = [...list.unread], blank = [];
    for (const card of list.cards) {
      if (seen.has(card.key)) continue;
      const name = L.nameOf(page, card), [title, place, third] = name ? L.saysAfter(page, card, name, 3) : [];
      if (name && title && L.place(title.text) && !own(name.name)) { blank.push(card.to.url); continue; }
      const matched = title ? hits(args.keywords, title.text) : [];
      // A line more than a headline and a place, and the second no place for sure: nothing says which is which. Nor when
      // the word looked for stands after what should be the headline.
      if (!name || !title || own(name.name) || place && third && !L.place(place.text) || !matched.length && [place, third].some(l => l && hits(args.keywords, l.text).length)) { unread.push(card.to.url); continue; }
      seen.add(card.key);
      if (matched.length) people.push({url: card.to.url, name: name.name.slice(0, 200), title: title.text.slice(0, 500), location: isPlace(place) ? place.text.slice(0, 240) : '', matched: matched.join(', ')});
      if (seen.size >= 40) break;
    }
    // Their place right after the name: no headline, when most of the others have one; else it is how this list is drawn.
    if (blank.length > seen.size) return refuse('its results do not say who they are for sure');
    if (!seen.size || unread.length - list.unread.length > seen.size / 2) return refuse('its results do not say who they are for sure');
    const n = Number(new URLSearchParams(location.search).get('page')) || 1;
    return {value: {people, signature: [...seen].join('|'), empty: false, hasNext: L.goesOn(page, n) === true, ...(L.open(page) ? {open: true} : {}), ...(unread.length + blank.length ? {unread: [...unread, ...blank]} : {})}};
  };
  /** Whether a line can be a place: short, no sentence. */
  const isPlace = l => !!l && l.text.split(' ').length <= 10 && !/[?!:]|\.$/.test(l.text) && !/\bcurrent\b.*\bat\b/i.test(l.text);

  // ---- Whose profile

  const SECTION = /^(?:about|activity|experience|education|skills|featured|highlights|services|licenses & certifications|volunteering|projects|languages|interests|recommendations|courses|honors & awards|publications|organizations|people also viewed|resources|analytics)$/i;
  const NAMELESS = /^(?:view|open|see)\b/i;

  /** The person this profile is of: {name, lines: [where it stands], id} or refused. */
  function whose(page, asked) {
    const here = L.address(location.href);
    let want = L.address(asked);
    if (!want || want.kind !== 'person' || here?.key !== want.key) return refuse('the address is another page', true);
    const people = page.links.filter(k => k.to?.kind === 'person'), pages = people.filter(k => /^(?:overlay\/contact-info|details\/|recent-activity)/.test(k.to.page));
    const known = L.numbered(want); // by LinkedIn's number for them: the page's own links have their readable address
    if (pages.length && !pages.some(k => k.to.key === want.key)) {
      if (!known || new Set(pages.map(k => k.to.key)).size > 1) return refuse('the address and the page\'s own links name two people', true);
      want = pages[0].to;
    }
    const apart = [...L.site(page), ...L.over(page)], plain = page.lines.filter(l => !l.said && !l.control && !L.MUTUAL.test(l.text) && !NAMELESS.test(l.text) && !L.within(l.up, apart) && !l.links.some(k => k.to && k.to.key !== want.key));
    const title = L.titled();
    if (title) {
      const names = [title, title.split(/\s+[-–|]\s+/)[0]].map(lower), first = plain.find(l => names.includes(lower(bare(l.text))) || names.includes(lower(l.text)));
      const line = first || plain.find(l => names.some(n => n.split(' ').length > 1 && lower(l.text).startsWith(`${n}, `) && l.text.split(' ').length <= n.split(' ').length + 4));
      if (!line) { // still the title of the page before: the name this address has, under it
        const late = byAddress(plain, want), headed = late && page.lines.some(l => l.heading && lower(bare(l.text)) === lower(bare(late.text)));
        // Beside its own contact link, in a part of the page with nobody else's pages.
        const own = late && L.smallest(late.up, b => L.linksOf(page, b).some(k => pages.includes(k))), here = own && own.to - own.from <= 12 && L.linksOf(page, own).filter(k => pages.includes(k)).every(k => k.to.key === want.key);
        return late && pages.length && (headed || here) ? {name: bare(late.text), id: want.id, key: want.key, lines: [late]} : refuse('the name in the page\'s title is not on the page');
      }
      // Nothing of this address in the name, nor on the page: it is still the last one's.
      // (or it is linked there under another name: someone they also viewed).
      const mine = people.filter(k => k.to.key === want.key), called = mine.flatMap(k => page.lines.slice(k.block.from, Math.max(k.block.to, k.block.from + 1)).filter(l => l.links.includes(k)).map(l => bare(L.wordsIn(l, k)))).filter(t => t && L.agrees(t, want.id));
      if (!known && !L.touches(line.text, want.id) && (!mine.length || called.some(t => !L.tokens(t).some(w => L.tokens(line.text).includes(w))))) return refuse('nothing on the page is of this address', true);
      const said = bare(line.text), name = lower(said) === lower(title) ? title : said; // in capitals: as the title writes it
      return {name, id: want.id, key: want.key, lines: plain.filter(l => lower(bare(l.text)) === lower(name))};
    }
    const named = ofAddress(plain, want);
    if (new Set(named.map(l => lower(bare(l.text)))).size !== 1) return refuse(named.length ? 'two names agree with the address' : 'no name agrees with the address', named.length > 1);
    return {name: bare(named[0].text), id: want.id, key: want.key, lines: named};
  }
  /** The lines that can be the name an address has the words of. */
  const ofAddress = (lines, want) => lines.filter(l => { const t = bare(l.text); return t.split(' ').length <= 10 && !SECTION.test(t) && L.slugWords(want.id).length > 0 && L.agrees(t, want.id) && !/[:?!]|\bat\b/i.test(t); });
  const byAddress = (lines, want) => { const l = ofAddress(lines, want); return new Set(l.map(x => lower(bare(x.text)))).size === 1 ? l[0] : null; };

  L.reads.profile = (args, page) => {
    const who = whose(page, args.url);
    if (who.refused) return who;
    if (who.name.split(' ').length > 10) return refuse('the name is not a name');
    return {value: {text: page.lines.filter(l => !l.said).map(l => l.text).join('\n').slice(0, 14000), publicUrl: L.address(args.url).url, name: who.name.slice(0, 150)}};
  };

  const ACTION = /^(?:connect|message|pending|follow|invite .+ to connect|message .+|follow .+)$/i, BODY = /^(?:about|activity|experience|education|skills|featured|licenses & certifications|volunteering|projects|languages|interests|recommendations|courses)$/i;
  /** The profile's own top part: {name, blocks, controls, lines, after: where its sections begin}, or {refused, name}. */
  function top(page, asked) {
    const who = whose(page, asked);
    if (who.refused) return {refused: who.refused, name: ''};
    const apart = L.site(page), mutual = L.mutualLinks(page);
    const blocks = [], controls = [], first = who.lines[0], end = page.lines.find(l => l.i > first.i && !l.control && !l.said && BODY.test(l.text)), after = end?.up.el || null;
    for (const line of who.lines) {
      const block = L.largest(line.up, b => !apart.some(a => a.from < b.to && a.to > b.from && !(a.from === a.to)) &&
        !L.linesOf(page, b).some(l => l.i !== line.i && (SECTION.test(l.text) && !l.control || L.suggests(l.text))) && !L.linksOf(page, b).some(k => k.to?.kind === 'person' && k.to.key !== who.key && !mutual.has(k)));
      if (!block) continue;
      const contact = L.linksOf(page, block).some(k => k.to?.key === who.key && k.to.page.startsWith('overlay/contact-info'));
      const inside = page.controls.filter(c => c.block.from >= block.from && c.block.to <= block.to && within(c.block, block));
      const plain = L.linesOf(page, block).some(l => !l.control && !l.said && /^(?:connect|message|pending|follow)$/i.test(l.text)); // a button LinkedIn drew of plain parts
      if (contact || plain || end && block.to <= end.i && line.i - block.from <= 1 || inside.some(c => ACTION.test(c.words) || /^(?:invite|message|follow) /i.test(c.label))) { blocks.push(block); controls.push(...inside); }
    }
    // More than one: LinkedIn keeps a bar with their name, and a More of its own, as the page scrolls.
    const lines = page.lines.filter(l => !l.control && !l.said && !l.links.length && l.up.to - l.up.from === 1 && blocks.some(b => within(l.up, b)));
    return {name: who.name, after, ...(blocks.length ? {blocks, controls, lines} : {refused: 'the profile\'s own top part is not on the page'})};
  }
  const within = (block, outer) => { for (let b = block; b; b = b.up) if (b === outer) return true; return false; };

  Object.assign(L, {whose, top, SECTION});
})();

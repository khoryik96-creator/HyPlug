/*
 * The second way to read a LinkedIn page (1.27.0, lasting.js): a page's lists.
 * Which people, companies or jobs are its results, and which LinkedIn only
 * suggests, and what each one's card says.
 *
 * - A card is the largest block that holds one address of the kind looked for
 *   (links in a line about connections aside, and links in a sentence: "Dana
 *   Lim leads talent acquisition", "Part of Northwind Trading Group").
 * - What is drawn over the page (an open chat, a box asking something) and what
 *   "Messages" heads holds no result.
 * - A head governs what follows it in the smallest block that holds both. What
 *   stands under a head of LinkedIn's suggestions ("People also viewed") is no
 *   result; nor is anything in the site's own bar or chat. What stands
 *   under a head HyPlug does not know counts only when it is about the search
 *   ("22 results"), and never beside results that have none. An advert's own
 *   tile ("Promoted, Hire with Recruiter") heads nothing.
 * - Two lists side by side: the one that repeats some of the other's shows
 *   what was picked there; else the one with as many as the page says it found.
 * - A name is the card's link's own words, or the line its accessible name or
 *   its address agrees with; where they say different things, there is none.
 */
(() => {
  const L = globalThis.HyplugLasting;
  const {compact, lower, own, suggests, bare, named, MUTUAL, NOTHING} = L;
  const COUNT = /^(?:about |showing )?[\d,.]+[km]?\+? (?:\w+ )?results?\b/i;
  const RESPELT = /^\W*(?:showing results for|did you mean|search instead for|including results for)\b/i; // LinkedIn searched for other words
  const ASKS = /\?$|\bfeedback\b/i; // "Are these results helpful?", between two of them: heads no list
  const LONE = /^(?:promoted|sponsored|ads?)$/i; // a badge on one card, the head of several (LinkedIn's jobs are results, promoted or not)

  const ABOUT_THEM = /^(?:current|past|summary|skills|education|provides services|talks about)\s*[:-]/i; // LinkedIn's, but never right after the name: that is their headline
  const COLUMN = /^(?:name|headline|title|job title|role|company|location|place|industry|followers|degree|connection|posted|date|status|actions?)$/i; // a table's

  const after = (link, i) => link.block.from > i;
  /** The heads on the page and what each governs: [{line, block, end, no}] (no: what LinkedIn suggests). links: of the kind looked for. */
  function heads(page, links, inCard = () => false) {
    const out = [];
    for (const l of page.lines) {
      if (l.control || l.said && !suggests(l.text)) continue;
      const no = suggests(l.text) || LONE.test(l.text);
      if (!no && !(l.heading || l.bold)) continue;
      if (!no && (ASKS.test(l.text) || inCard(l) || own(l.text) && !COUNT.test(l.text) || l.links.some(k => links.includes(k)))) continue;
      if (!no && COLUMN.test(l.text) && [l.i - 1, l.i + 1].some(i => COLUMN.test(page.lines[i]?.text || ''))) continue;
      const block = l.said ? l.up : L.smallest(l.up, b => L.linksOf(page, b).some(k => links.includes(k)));
      if (!block || no && tile(page, l, links)) continue;
      const here = L.linksOf(page, block).filter(k => links.includes(k)), several = new Set(here.map(k => k.to.key)).size > 1;
      // In a card (one address, its link before the line) it is a title, not a head.
      if (!l.said && !several && (here.some(k => !after(k, l.i)) || LONE.test(l.text))) continue;
      out.push({line: l, block, no, end: Infinity});
    }
    for (const h of out) h.end = Math.min(...out.filter(x => x !== h && x.block === h.block && x.line.i > h.line.i).map(x => x.line.i), Infinity);
    return out;
  }
  /** Whether "Promoted" (or "Suggested", with something of its own to press) heads only the few lines of an advert drawn among the results. */
  function tile(page, l, links) {
    if (l.said || l.text.split(' ').length > 1) return false;
    const own = L.largest(l.up, b => b.from === l.i && !L.linksOf(page, b).some(k => links.includes(k)));
    if (!own || own.to - own.from < 2 || own.to - own.from > 8) return false;
    return LONE.test(l.text) || L.linksOf(page, own).some(k => !k.to && L.linesOf(page, own).some(x => x.links.includes(k) && !lower(x.text).startsWith('see ')));
  }
  const governs = (h, link) => { let b = link.block; while (b && b !== h.block) b = b.up; return !!b && (h.line.said || after(link, h.line.i)) && link.block.from <= h.end; };

  /** The site's own parts: its bar (the smallest block with three of its pages' names) and its chat (what "Messaging" heads). */
  const BAR = /^(?:home|my network|network|jobs|messaging|notifications|me|for business|work)$/i;
  function site(page) {
    const first = page.lines.find(l => /^(?:my network|notifications)$/i.test(l.text));
    const bar = first && L.smallest(first.up, b => L.linesOf(page, b).filter(l => BAR.test(l.text)).length >= 3);
    const out = bar && L.linesOf(page, bar).length <= 40 ? [bar] : [];
    for (const l of page.lines) {
      if (!/^(?:messaging|messages|inbox)$/i.test(l.text) || out.some(b => L.inBlock(b, l.i))) continue;
      const chat = l.said ? l.up : L.smallest(l.up, b => b.from === l.i && L.linksOf(page, b).some(k => k.to?.kind === 'person')) || L.largest(l.up, b => b.from === l.i);
      if (chat) out.push(chat);
    }
    return out;
  }
  /** What is drawn over the page, less than half of it (an open chat, a box asking something), and where one writes a message. */
  function over(page) {
    const out = page.blocks.filter(b => b.over && (b.to - b.from) * 2 < page.lines.length);
    for (const l of page.lines) if (/^write a message\b/i.test(l.text)) { const b = L.smallest(l.up, x => L.linksOf(page, x).some(k => k.to?.kind === 'person')); if (b && b.to - b.from <= 20) out.push(b); }
    return out;
  }
  /** Whether a link is a name in a sentence, not what a card is about: words before it, or a sentence that goes on after it. */
  function mentioned(page, link) {
    const l = page.lines.slice(link.block.from, Math.max(link.block.to, link.block.from + 1)).find(x => x.links.includes(link));
    if (!l) return false;
    const at = l.bits.findIndex(b => b.links.includes(link)), end = l.bits.findLastIndex(b => b.links.includes(link));
    const before = l.bits.slice(0, at).map(b => b.text).filter(t => !own(t)).join(' '), rest = l.bits.slice(end + 1).map(b => b.text).join(' ');
    return /\p{L}{2,}/u.test(before) || /^\s*(?:,\s*(?:an?|the|who)\s|\p{Ll}+ \p{L})/u.test(rest);
  }
  /** Grey bars where more of the list is still to come: two or more, wide and empty, outside every card but in what holds them. */
  function drawing(page, list) {
    // One card so far: what holds it holds the bars too.
    const cores = list.map(c => (list.length > 1 ? c.block : L.smallest(c.links[0].block, b => L.linesOf(page, b).filter(l => !l.said && !l.control).length > 1) || c.block));
    let around = list.length && cores.reduce((a, b) => L.common(a, b))?.up;
    while (cores.length === 1 && around?.up && around.up.from === cores[0].from && around.up.to === cores[0].to) around = around.up; // no other words in it
    if (!around || !around.el.getBoundingClientRect) return false;
    return page.blocks.filter(b => {
      if (b.from !== b.to || b.linkFrom !== b.linkTo || !b.tint || b.el.childElementCount || /^(?:IMG|SVG|HR|INPUT|PROGRESS)$/i.test(b.el.tagName) || !within(b, [around]) || within(b, cores)) return false;
      const r = b.el.getBoundingClientRect();
      return r.height >= 6 && r.height <= 40 && r.width >= 40 && r.width > r.height * 2.5;
    }).length > 1;
  }
  const within = (block, parts) => { for (let b = block; b; b = b.up) if (parts.includes(b)) return true; return false; };

  /**
   * The page's own cards of these kinds: {cards: [{key, to, links, block}], suggested}, or {refused}. about(text): whether
   * a head is about what was asked for; foreign(card): whether it is only named there.
   */
  function cards(page, kinds, about = () => false, foreign = () => false) {
    const mutual = L.mutualLinks(page), apart = [...site(page), ...over(page)];
    const links = page.links.filter(k => kinds.includes(k.to?.kind) && !mutual.has(k) && !within(k.block, apart) && !mentioned(page, k));
    const no = heads(page, links).filter(h => h.no), mine = links.filter(k => !no.some(h => governs(h, k)));
    const stops = new Set([...no.map(h => h.line.i), ...page.lines.filter(l => COUNT.test(l.text) || NOTHING.test(l.text) || RESPELT.test(l.text)).map(l => l.i)]);
    const among = new Set(links), found = [], taken = new Set();
    for (const k of mine) {
      if (taken.has(k)) continue;
      const block = L.largest(k.block, b => L.linksOf(page, b).every(x => !among.has(x) || x.to.key === k.to.key) && !L.linesOf(page, b).some(l => stops.has(l.i)));
      if (!block) continue;
      const its = L.linksOf(page, block).filter(x => among.has(x));
      its.forEach(x => taken.add(x));
      if (!kinds.includes('job') && L.linesOf(page, block).some(l => LONE.test(l.text))) continue; // an advert among the results
      if (foreign({key: k.to.key, links: its, block})) continue;
      found.push({key: k.to.key, to: k.to, links: its, block});
    }
    // A line after a card's first link, in that card, is the card's own; any other that heads a list, and is not about the search, is unknown.
    const inCard = l => found.some(c => L.inBlock(c.block, l.i) && c.links.some(k => k.block.from <= l.i));
    const others = heads(page, links, inCard).filter(h => !h.no && !COUNT.test(h.line.text) && !about(h.line.text));
    const known = found.filter(c => !others.some(h => governs(h, c.links[0])));
    if (!known.length && found.length) return {refused: 'a list under a head it does not know'};
    if (drawing(page, known)) return {loading: true, partial: true, why: 'more of the list is still to come'};
    const free = oneList(page, known);
    if (!free) return {refused: 'two lists side by side'};
    const said = saidFound(page);
    if (said && new Set(free.map(c => c.key)).size > said) return {refused: 'more than it says it found', disagree: true};
    // Under a head it does not know: neither given nor held to be no result (secondway.js keeps today's reader's).
    const unread = found.filter(c => !free.includes(c)).map(c => c.to.url);
    return {cards: free, unread, suggested: links.length - mine.length};
  }
  /** How many the page says it found ("2 results"), or 0 when it does not say. */
  const saidFound = page => Number(page.lines.map(l => /^(?:about |showing )?(\d[\d,]*) results?$/i.exec(l.text)).find(Boolean)?.[1].replace(/,/g, '') || 0);
  /** The cards of the one list there is, or null: two columns, one after the other, are two lists, whatever their heads (a
   *  grid's go to and fro). A card in each and no count on the page: a list, or a card beside it, and nothing says which. */
  function oneList(page, list) {
    const at = list.map(c => ({c, r: c.block.el.getBoundingClientRect?.()})).filter(x => x.r && x.r.width > 0), turns = [];
    for (let i = 1; i < at.length; i++) if (at[i].r.left >= at[i - 1].r.right || at[i].r.right <= at[i - 1].r.left) turns.push(i);
    if (turns.length !== 1) return list;
    const sides = [at.slice(0, turns[0]), at.slice(turns[0])].map(s => s.map(x => x.c)), keys = sides.map(s => new Set(s.map(c => c.key)));
    const drop = s => list.filter(c => !s.includes(c)); // the one that shows again some of the other's
    if (keys[1].size < keys[0].size && [...keys[1]].every(k => keys[0].has(k))) return drop(sides[1]);
    if (keys[0].size < keys[1].size && [...keys[0]].every(k => keys[1].has(k))) return drop(sides[0]);
    if (at.length === 2 && !saidFound(page)) return null;
    const whole = keys.map((k, i) => (k.size === saidFound(page) ? i : -1)).filter(i => i >= 0);
    return keys[0].size + keys[1].size === saidFound(page) ? list : whole.length === 1 ? sides[whole[0]] : null;
  }

  /** The words of a link in a line. */
  const wordsIn = (line, link) => compact(line.bits.filter(b => b.links.includes(link)).map(b => b.text).join(' '));
  const says = (label, name) => { const a = lower(named(label)), b = lower(name); return !!a && !!b && (a === b || a.includes(b) || b.includes(a) && a.length > 2); };
  /** Who or what a card is about: {name, line, rest: [what else its line says]}, or null when its signs do not settle it. */
  function nameOf(page, card) {
    const lines = L.linesOf(page, card.block).filter(l => !l.said && !l.control), id = card.to.id;
    const labels = card.links.flatMap(k => k.labels).filter(t => named(t) && !own(named(t)));
    const told = [...labels, ...page.controls.filter(c => c.block.from >= card.block.from && c.block.to <= card.block.to && /^(?:invite|follow|message|connect with)\s/i.test(c.label)).map(c => c.label)];
    const found = [];
    for (const k of card.links) {
      const its = lines.filter(l => l.links.includes(k) && !MUTUAL.test(l.text));
      const line = its.find(l => { const t = bare(wordsIn(l, k)); return t && (!own(t) || labels.some(x => lower(named(x)) === lower(t)) || L.agrees(t, id)); });
      if (line) found.push({name: bare(wordsIn(line, k)), line, single: its.length === 1, link: k});
    }
    const sure = c => told.some(t => says(t, c.name)) || L.touches(c.name, id);
    let pick = found.find(sure) || (labels.length ? null : found.find(c => c.single));
    if (!pick) { // only its picture a link: the line that says what the picture is of, or what the address does
      const line = !found.length && (lines.find(l => told.some(t => lower(named(t)) === lower(bare(l.text)))) || lines.find(l => !own(l.text) && L.agrees(bare(l.text), id)));
      if (line) pick = {name: bare(line.text), line};
    }
    if (!pick || !/[\p{L}\p{N}]/u.test(pick.name) || suggests(pick.name) && !L.agrees(pick.name, id)) return null;
    // Two of its own accessible names for someone else: they do not agree.
    if (labels.length && !labels.some(t => says(t, pick.name))) return null;
    const last = pick.line.bits.map(b => pick.link ? b.links.includes(pick.link) : true).lastIndexOf(true);
    return {name: pick.name, line: pick.line, rest: pick.link && pick.single ? pick.line.bits.slice(last + 1).map(b => b.text).filter(t => !own(t) && bare(`${pick.name} ${t}`) !== pick.name) : []};
  }
  /** What a card says after its name, line by line: never LinkedIn's own words, a button, connections, or the name again. */
  function saysAfter(page, card, name, most = 3) {
    const out = [...name.rest], told = new RegExp(`^(?:follow|message|connect with|invite)\\s+${name.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    for (const l of page.lines.slice(name.line.i + 1, card.block.to)) {
      if (/^linkedin member$/i.test(l.text)) break;
      if (l.said || l.control || own(l.text) || MUTUAL.test(l.text) || lower(bare(l.text)) === lower(name.name) || told.test(l.text)) continue;
      if (out.length && ABOUT_THEM.test(l.text)) continue;
      out.push(l);
      if (out.length >= most) break;
    }
    return out.map(l => (typeof l === 'string' ? {text: l, links: []} : l));
  }

  /** The page the list's own numbers say it is on, or 0. */
  function current(page) {
    const on = page.controls.filter(c => c.seen && /^(?:true|page)$/.test(c.el.getAttribute('aria-current') || '')).map(c => Number(/(\d{1,4})$/.exec(c.label || c.words)?.[1] || 0)).filter(Boolean);
    return on.length === 1 ? on[0] : 0;
  }

  /**
   * Whether the list goes on: the page after this one (its number, or Next), pressed by nobody here. n: this page's
   * number, by its address. null: the page does not say.
   */
  function goesOn(page, n) {
    const label = c => c.words || c.label, number = c => Number(/^(?:page )?(\d{1,4})$/i.exec(compact(c.words))?.[1] || /^page (\d{1,4})$/i.exec(compact(c.label))?.[1] || 0);
    const shown = page.controls.filter(c => c.seen), numbers = shown.filter(c => number(c));
    const next = shown.filter(c => /^(?:next|next page|view next page|seterusnya)$/i.test(compact(label(c))) || /^(?:next|next page|view next page|seterusnya)$/i.test(c.label));
    const near = next.filter(c => !numbers.length || !!L.smallest(c.block, b => b.to - b.from <= 60 && numbers.some(x => x.block.from >= b.from && x.block.to <= b.to)));
    if (near.length === 1) return !near[0].off;
    if (near.length > 1) return null;
    return numbers.length > 1 ? numbers.some(c => number(c) === (current(page) || n) + 1) : null;
  }

  /** Whether the page says it found nothing: a line of its own outside every card. */
  const nothing = (page, list) => page.lines.some(l => !l.said && NOTHING.test(l.text) && !list.some(c => L.inBlock(c.block, l.i)));

  /** Whether nothing on the page says the list is whole: no page numbers, nothing to show more, no count. */
  const open = page => goesOn(page, 1) === null && !saidFound(page) && !page.controls.some(c => /^(?:show|see|load) more\b/i.test(c.words));

  const respelt = page => page.lines.some(l => RESPELT.test(l.text));

  Object.assign(L, {cards, respelt, nameOf, saysAfter, goesOn, nothing, open, over, mentioned, heads, governs, site, within, wordsIn, COUNT});
})();

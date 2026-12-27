/*
 * The second way to read a LinkedIn page (1.27.0): what every read of it
 * shares. It rests only on what LinkedIn cannot change without breaking
 * itself or its users: its addresses, the page's own title, the words a
 * person sees (line by line, and which lines stand together) and, as one more
 * sign, what a screen reader is told. Never on a tag, a class, an id, a data
 * attribute or how deep a thing lies: where one is looked at (a heading, a
 * dialog), it is an extra sign that may be missing.
 *
 * The reads: lastingcompany.js, lastingpeople.js, lastingwork.js and
 * lastingjobs.js, each a function of read() below. When it is asked, and what
 * becomes of its answer: secondway.js.
 *
 * RIGHT OR NOTHING. A read answers {value}, or {refused: why} when the page's
 * signs do not settle it (disagree: true when two of them say different
 * things), or {loading: true}. It never presses, scrolls, types or asks
 * anything: it only looks.
 *
 * - look(): the page as a person has it, open shadow roots included:
 *   lines: [{i, text, bits, links, control, bold, heading, said, up}], in
 *   order. bits: the pieces a line is written in; links: the links it stands
 *   in; control: the button it is the words of; said: an accessible name of a
 *   part of the page, not a drawn line. Text nobody sees is no line (not
 *   drawn, see-through, one pixel large, for screen readers alone), nor is
 *   anything in a dialog.
 *   Each element is a block {el, up, from, to, linkFrom, linkTo}: the lines
 *   and links it holds (over: drawn over the page, wherever one scrolls; tint:
 *   it has a colour of its own). Which lines stand together is asked of the
 *   blocks.
 * - address(href): what a LinkedIn address is of: {kind: person, company,
 *   school, showcase, job, talent, people (a people search), jobs (a job
 *   search)}, with its id, the page of it, or the companies' numbers.
 * - titled(): the page's own title, without the count and "| LinkedIn".
 * - place(line), PAY, HELD: whether a line is a place, pay, or how a job is held.
 * - OWN, SUGGESTS, MUTUAL: LinkedIn's own lines, never a name, title or
 *   place; the heads of what LinkedIn suggests; a line about connections.
 * - agrees(name, slug): whether an address has the name's words.
 */
(() => {
  const HOST = 'www.linkedin.com', LINKEDIN = /^(?:www|[a-z]{2})\.linkedin\.com$/; // a country's own LinkedIn (my.linkedin.com) has the same pages
  const compact = v => String(v ?? '').replace(/[\s\u00a0\u200b-\u200f\u2060\ufeff]+/g, ' ').trim();
  const lower = v => compact(v).toLocaleLowerCase();

  // ---- LinkedIn's addresses

  const decoded = v => { try { return decodeURIComponent(v); } catch { return v; } };
  const numbers = v => { // ["1001","1201"], 1001,1201 or List(1001): the numbers a search is held to
    const raw = decoded(String(v || ''));
    return /^[\s"'[\](),\dA-Za-z:]*$/.test(raw) ? [...new Set(raw.match(/\d{1,24}/g) || [])] : [];
  };
  const KINDS = {in: 'person', company: 'company', school: 'school', showcase: 'showcase'};
  /** What an address on LinkedIn is of, or null: {kind, id, key, url, page} or {kind: 'people' | 'jobs', ids}. */
  function address(value, base = location.href) {
    let u;
    try { u = new URL(value, base); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || !LINKEDIN.test(u.hostname) || u.username || u.password || u.port) return null;
    const parts = u.pathname.split('/').filter(Boolean), [first, second = '', ...rest] = parts;
    const of = (kind, id, url, page) => ({kind, id, key: `${kind}/${decoded(id).toLowerCase()}`, url, page: page.join('/').toLowerCase()});
    if (KINDS[first] && /^[^\s\\]+$/.test(decoded(second)) && second) return of(KINDS[first], second, `https://${HOST}/${first}/${second}`, rest);
    if (first === 'talent' && second === 'profile' && rest[0]) return of('talent', rest[0], `https://${HOST}/talent/profile/${rest[0]}`, rest.slice(1));
    if (first === 'jobs' && second === 'view') {
      const id = /^(?:.*-)?(\d{1,24})$/.exec(rest[0] || '')?.[1];
      return id ? of('job', id, `https://${HOST}/jobs/view/${id}`, rest.slice(1)) : null;
    }
    const held = names => { for (const n of names) if (u.searchParams.has(n)) return u.searchParams.getAll(n).length === 1 ? numbers(u.searchParams.get(n)) : []; return []; };
    if (first === 'search' && second === 'results' && rest[0] === 'people') return {kind: 'people', ids: held(['currentCompany', 'facetCurrentCompany'])};
    if (first === 'jobs' && second.startsWith('search')) return {kind: 'jobs', ids: held(['f_C'])};
    return null;
  }

  // ---- LinkedIn's own words

  // Whole lines LinkedIn writes by itself: never a name, a title or a place.
  const OWN = [
    /^(?:connect|message|follow|following|unfollow|pending|more|more actions|save|saved|apply|easy apply|applied|viewed|promoted|sponsored|verified|premium|new|send|withdraw|dismiss|hide|remove|share|join|visit website|contact info)$/i,
    /^\W*(?:1st|2nd|3rd\+?|\d(?:st|nd|rd|th)\+?)(?:\W*(?:degree|connection))*\W*$/i, /^out of network$/i,
    /^status is \w+$/i, /^(?:online|offline|reachable|active (?:now|recently)|\w+ ago)$/i, /^linkedin(?: member| premium)?$/i,
    /^(?:premium|verified)\W+(?:member|profile|job|page|account)?$/i, /^\W*(?:verified (?:job|page|profile)|is verified)\W*$/i, /^open to(?: work)?$/i, /^\W*#?(?:open ?to ?work|hiring)$/i,
    /^\(?(?:he|she|they|ze|xe)\s*\/\s*\w+(?:\s*\/\s*\w+)?\)?$/i,
    /^[\d,.]+[kmb]?\+?\s*(?:followers?|connections?|results?|applicants?|employees?|members?|jobs?|job openings?|mutual\b.*)$/i, /^(?![^\p{L}\p{N}]*[-\u2013\u2014]{2})[^\p{L}\p{N}]*[\d,.]*[^\p{L}\p{N}]*$/u, // but "--" is a headline left empty
    /^(?:view|see|open|visit|show)\b.*\b(?:profile|page|details|more|all)\b.*$/i, /^(?:show|see|load) (?:more|less|all)(?: .*)?$/i, /^…?\s*(?:see )?more$/i,
    /^(?:next|previous|back|page \d+|page)$/i, /^be an early applicant$/i, /^actively (?:recruiting|hiring|reviewing.*)$/i,
    /^invite .+ to (?:connect|follow)$/i, /^loading(?:\W*|\s+(?:more|results?|jobs|people|profiles?|content|the page)\b.*)$/i,
    /^recently (?:hired|joined|promoted|posted|active)\b.*$/i, /^(?:started|starting) (?:a |an )?(?:new )?(?:position|job|role)\b.*$/i, /^(?:joined|posted|reposted|hired|active) .*\bago$/i, /^new (?:to|in) (?:the |this )?(?:company|role|position)$/i,
  ];
  const own = text => { const t = compact(text); return !t || OWN.some(r => r.test(t)); };
  /** A line about who the reader knows: its links are to other people, never what a card is about. */
  const MUTUAL = /\bmutual (?:connections?|contacts?)\b|\bother connections?\b|\bconnections? (?:work|follow|also)|\b(?:works?|worked|studied|follows?) (?:here|this page)\b|\bshared connections?\b/i;
  // The head of what LinkedIn suggests beside, under or among what was asked for.
  const SUGGESTS = [
    /\balso (?:viewed|follow(?:ed)?|use|used|like|liked|searched|search|considered|applied)\b/i, /\b(?:you|they|members)(?: may| might| could| would|['’]d)(?: also)? /i, /\bmay be interested\b/i,
    /\b(?:affiliated|similar|related|recommended|suggested|sponsored|promoted|featured|trending) (?:\w+ )?(?:pages?|jobs?|companies|people|profiles?|searches|members|posts|content|results|employers|roles|for you)\b/i,
    /\b(?:suggested|recommended|picked|selected|chosen|just|more|jobs|people|pages|companies|profiles) for you\b/i, /^(?:more|other|explore|discover|browse|try|find|meet) (?:\w+ ){0,3}(?:people|pages|profiles?|jobs|companies|members|recruiters|named)\b/i,
    /\bbased on (?:your|this|the)\b/i, /\bin your network\b/i, /^(?:people|others|members) (?:like|near|named|from|at(?! a glance)|in) /i, /^(?:suggestions?|recommendations?|suggested|recommended|similar|related)$/i, /^(?:recent|recents|recent(?:ly)? (?:searches|searched|viewed)|try searching for|jump back in)$/i, /\bpeople to follow\b/i, /\bgrow your network\b/i,
  ];
  const suggests = text => { const t = compact(text); return !!t && t.split(' ').length <= 10 && SUGGESTS.some(r => r.test(t)); };
  const NOTHING = /^\W*(?:no (?:matching )?(?:results?|jobs|people|companies|members|candidates)(?: (?:were )?found)?|0 results|we (?:couldn|didn)['’]t find .*|couldn['’]t find .*|no exact matches.*)\W*$/i;

  // ---- What kind of thing a line says

  /** Pay ("RM 6K/month - RM 8K/month"), how a job is held ("Full-time"): neither whose it is nor where. */
  const PAY = /(?:^|[\s(])(?:rm|myr|sgd|usd|aud|hkd|idr|rp|php|thb|vnd|inr|gbp|eur|s?\$|a\$|us\$|hk\$|[€£¥₱₹฿])\s?\d|\d[\d,.]*\s?k?\s*(?:\/|\bper |\ba )\s*(?:yr|year|mo|month|hr|hour|wk|week|day|annum)\b/i;
  const HELD = /^(?:on-?site|remote|hybrid|full[- ]?time|part[- ]?time|contract|temporary|permanent|internship|freelance|apprenticeship|volunteer|(?:entry|mid-senior|senior|associate|executive|director)(?: level)?)$/i;
  let countries;
  const country = v => {
    if (!countries) {
      countries = new Set(['uk', 'usa', 'uae', 'u.s.', 'viet nam']);
      try { const n = new Intl.DisplayNames(['en'], {type: 'region'}); for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { const c = String.fromCharCode(a, b), t = n.of(c); if (t && t !== c) countries.add(lower(t)); } } catch { /* this browser has no such list */ }
    }
    return countries.has(lower(v));
  };
  /** Whether a line is a place for sure: a country at its end, an area, or where the work is done after it ("Klang, Selangor (Hybrid)"). */
  function place(text) {
    const t = compact(text), plain = compact(t.replace(/\((?:on-?site|remote|hybrid)\)$/i, ''));
    if (!plain || t.split(' ').length > 12 || /[?!:|@]|\bat\b/i.test(t)) return false;
    return plain !== t || country(plain.split(/\s*,\s*/).pop()) || /^greater \p{L}+/iu.test(plain) || /\b(?:metropolitan|metro|bay) (?:area|region)$/i.test(plain);
  }

  // ---- The page as a person has it

  const NEVER = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE', 'META', 'LINK', 'IFRAME', 'OBJECT', 'VIDEO', 'AUDIO', 'CANVAS', 'TEXTAREA', 'SELECT', 'OPTION']);
  const PRESSED = new Set(['button', 'menuitem', 'tab', 'checkbox', 'radio', 'switch', 'option', 'combobox', 'menuitemradio', 'menuitemcheckbox']);
  const px = v => (/^-?[\d.]+px$/.test(v || '') ? parseFloat(v) : NaN);
  /** Whether nobody sees what is in this element, though it is drawn: see-through, one pixel large, far off the page. */
  function unseen(s) {
    if (s.opacity === '0' || s.contentVisibility === 'hidden' || px(s.fontSize) === 0 || Math.abs(px(s.textIndent)) >= 900) return true;
    if (/^matrix\(0, 0, 0, 0/.test(s.transform || '')) return true;
    if (/inset\((?:50|100)%/.test(s.clipPath || '') || /^circle\(0/.test(s.clipPath || '')) return true;
    const out = s.position === 'absolute' || s.position === 'fixed';
    if (out && (/^rect\((?:0(?:px)?|1px|auto)[, ]+(?:0(?:px)?|1px|auto)[, ]+(?:0(?:px)?|1px|auto)[, ]+(?:0(?:px)?|1px|auto)\)$/.test(s.clip || '') && s.clip !== 'rect(auto, auto, auto, auto)' || px(s.left) <= -900 || px(s.top) <= -900)) return true;
    return /hidden|clip/.test(`${s.overflow || ''} ${s.overflowX || ''}`) && (px(s.width) <= 1 || px(s.height) <= 1);
  }
  const attr = (el, name) => compact(el.getAttribute?.(name));
  const role = el => attr(el, 'role').toLowerCase();
  const inline = display => /^(?:inline|contents|ruby|none|$)/.test(display || '');
  // What is drawn in an element: its open shadow root's, or what stands in a slot, else its own.
  const kidsOf = el => (el.shadowRoot ? el.shadowRoot.childNodes : el.tagName === 'SLOT' && el.assignedNodes?.().length ? el.assignedNodes() : el.childNodes);

  function look(root = document.body) {
    const lines = [], links = [], controls = [], blocks = [];
    let open = null; // the line being written
    const flush = () => {
      if (!open) return;
      const text = compact(open.bits.map(b => b.text).join(''));
      if (text) {
        const bits = open.bits.map(b => ({...b, text: compact(b.text)})).filter(b => b.text);
        lines.push({...open, i: lines.length, text, bits, links: [...new Set(bits.flatMap(b => b.links))]});
      }
      open = null;
    };
    const walk = (el, up, state) => {
      if (NEVER.has(el.tagName)) return;
      const s = getComputedStyle(el);
      if (s.display === 'none' || !el.getClientRects().length && s.display !== 'contents' || unseen(s)) return;
      const r = role(el);
      if (/^(?:alert)?dialog$/.test(r) || el.getAttribute('aria-modal') === 'true' || el.tagName === 'DIALOG') return;
      const inside = inline(s.display), href = el.getAttribute('href');
      const control = el.tagName === 'BUTTON' || PRESSED.has(r) || el.tagName === 'SUMMARY';
      const heading = r === 'heading' || /^H[1-6]$/.test(el.tagName);
      if (!inside || control || heading) flush();
      const block = {el, up, from: lines.length, to: 0, linkFrom: links.length, linkTo: 0, over: s.position === 'fixed', tint: !!s.backgroundImage && s.backgroundImage !== 'none' || !!s.backgroundColor && !/^(?:transparent|rgba\(.*,\s*0\))$/.test(s.backgroundColor)};
      blocks.push(block);
      const next = {...state, block, heading: state.heading || heading, visible: s.visibility === 'visible' || !s.visibility, bold: s.fontWeight === 'bold' || Number(s.fontWeight) >= 600};
      const label = attr(el, 'aria-label') || (/^(?:IMG|svg|SVG)$/.test(el.tagName) ? attr(el, 'alt') : '');
      if (href !== null && el.namespaceURI !== 'http://www.w3.org/2000/svg' || el.getAttribute('xlink:href') && el.tagName === 'a') {
        const link = {el, block, to: address(href || el.getAttribute('xlink:href')), labels: [], label};
        links.push(link); next.links = [...state.links, link];
      }
      if (control) { const c = {el, block, label, off: el.disabled === true || attr(el, 'aria-disabled') === 'true', seen: next.visible}; controls.push(c); next.control = c; }
      if (label) {
        for (const l of next.links) l.labels.push(label);
        // A part of the page named for screen readers alone: its head, though no line of the page.
        if (!control && !next.control && !next.links.length && !/^(?:IMG|svg|SVG|INPUT)$/.test(el.tagName) && r !== 'img' && !inside) lines.push({i: lines.length, text: label, bits: [], links: [], said: true, up: block});
      }
      const picture = /^(?:IMG|svg|SVG|INPUT)$/.test(el.tagName);
      if (picture) { if (open) open.bits.push({text: ' ', links: next.links, up: block}); } else {
        for (const kid of kidsOf(el)) {
          if (kid.nodeType === 1) { if (kid.tagName === 'BR') flush(); else walk(kid, block, next); } else if (kid.nodeType === 3 && next.visible && (kid.nodeValue.trim() || open)) {
            open ||= {bits: [], control: next.control || null, heading: false, bold: true, up: block};
            open.bits.push({text: kid.nodeValue, links: next.links, up: block});
            if (kid.nodeValue.trim()) { open.heading ||= next.heading; open.bold &&= next.bold; open.up = common(open.up, block); }
          }
        }
      }
      if (!inside || control || heading) flush(); else if (/^inline-/.test(s.display) && open) open.bits.push({text: ' ', links: [], up: block});
      block.to = lines.length + (open && open.bits.some(b => b.text.trim()) ? 1 : 0);
      block.linkTo = links.length;
    };
    if (root) walk(root, null, {links: [], control: null, heading: false, bold: false, visible: true, block: null});
    flush();
    for (const c of controls) { // a button that holds more than its own words is a card, not a button
      const mine = lines.slice(c.block.from, c.block.to);
      c.words = compact(mine.map(l => l.text).join(' '));
      c.card = mine.length > 1;
    }
    for (const l of lines) if (l.control?.card) l.control = null;
    return {lines, links, controls: controls.filter(c => !c.card), blocks, root: blocks[0] || null};
  }
  /** The smallest block that holds both. */
  function common(a, b) {
    const up = new Set();
    for (let n = a; n; n = n.up) up.add(n);
    for (let n = b; n; n = n.up) if (up.has(n)) return n;
    return null;
  }

  // ---- Names

  /** The page's own title: without the count of notifications before it and LinkedIn's name after it. */
  function titled() {
    const t = compact(document.title).replace(/^\(\d+\+?\)\s*/, '').replace(/\s*[|–-]\s*LinkedIn(?: \w+)?$/i, '');
    return /^(?:linkedin.*|feed|home|sign in|sign up|log in|join linkedin|security verification|search|profile|notifications|messaging|jobs?|people|)$/i.test(t) ? '' : t;
  }
  const tokens = v => lower(v).normalize('NFKD').replace(/\p{M}+/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const LEGAL = new Set(['sdn', 'bhd', 'berhad', 'pte', 'ltd', 'limited', 'inc', 'plc', 'llc', 'corp', 'co', 'the', 'group', 'and', 'my']);
  /** An address's words, without the number or code LinkedIn puts after them. */
  const slugWords = id => tokens(decoded(id).replace(/[-_]+/g, ' ')).filter(w => !/\d/.test(w));
  /** Whether an address has a name's words: one set within the other ("northwind-trading", "Northwind Trading Sdn Bhd"). */
  function agrees(name, id) {
    const a = tokens(name).filter(w => !LEGAL.has(w)), b = slugWords(id).filter(w => !LEGAL.has(w));
    if (!a.length || !b.length) { const x = tokens(name), y = slugWords(id); return !!x.length && x.join() === y.join(); }
    return a.every(w => b.includes(w)) || b.every(w => a.includes(w)) || a.join('') === b.join('');
  }
  /** Whether this page was loaded at this very address: what it shows was drawn for it. */
  function loadedAt(want) {
    try { return address(performance.getEntriesByType('navigation')[0].name)?.key === want.key; } catch { return false; }
  }
  /** Whether a person's address is LinkedIn's number for them ("/in/ACoAAB…"), which the page's own links never use, and the page was loaded at it. */
  const numbered = want => /^AC[ow]A/.test(want.id) && loadedAt(want);
  /** Whether an address has any of a name's words at all. */
  const touches = (name, id) => { const slug = tokens(decoded(id)).join(' '); return tokens(name).some(w => w.length > 2 && slug.includes(w)); };
  const DEGREE = /\s*(?:[•·∙|,]\s*)?(?:1st|2nd|3rd\+?)(?:\s+degree(?:\s+connection)?)?\s*$/i, PRONOUNS = /\s*\(?\b(?:he|she|they)\s*\/\s*\w+(?:\s*\/\s*\w+)?\)?\s*$/i;
  /** A name as it stands in a line: without the degree, the pronouns or the badge after it. */
  const bare = text => { let t = compact(text), was; do { was = t; t = compact(t.replace(DEGREE, '').replace(PRONOUNS, '').replace(/\s*[•·∙]\s*(?:verified|premium)?$/i, '').replace(/\s*\((?:verified job|verified)\)$/i, '')); } while (t !== was); return t; };
  /** What an accessible name says of someone or something: "View Dana Lim's profile", "Contoh Logistik logo", "Invite Dana Lim to connect". */
  function named(label) {
    let t = compact(label);
    t = t.replace(/^(?:view|open|see|visit|go to)\s+/i, '').replace(/^(?:photo|picture|image|logo) of\s+/i, '').replace(/^(?:invite|follow|unfollow|message|connect with)\s+/i, '');
    return compact(t.replace(/['’]s?\s+(?:profile|page|photo|picture|logo).*$/i, '').replace(/\s+(?:logo|photo|profile picture|company page|to connect|to follow)\W*$/i, '').replace(/^[“"]|[”"]$/g, ''));
  }

  // ---- Which lines stand together

  const inBlock = (block, i) => i >= block.from && i < block.to;
  const linesOf = (page, block) => page.lines.slice(block.from, block.to);
  const linksOf = (page, block) => page.links.slice(block.linkFrom, block.linkTo);
  /**
   * The largest block around start for which ok(block) holds, going up; null when not even start's own. A block that
   * adds nothing to the one below it is passed whatever it is.
   */
  function largest(start, ok) {
    let best = null;
    for (let b = start; b; b = b.up) {
      if (best && b.from === best.from && b.to === best.to && b.linkFrom === best.linkFrom && b.linkTo === best.linkTo) { best = b; continue; }
      if (!ok(b)) break;
      best = b;
    }
    return best;
  }
  /** The smallest block around start for which ok(block) holds. */
  function smallest(start, ok) { for (let b = start; b; b = b.up) if (ok(b)) return b; return null; }
  /**
   * Links to others in a line about connections ("Mei Tan, Bea Lim and 12 other mutual connections", in one line or drawn
   * in pieces): never what a card is about.
   */
  function mutualLinks(page) {
    const out = new Set(), short = k => k.to?.kind === 'person' && k.block.to - k.block.from <= 1;
    for (const l of page.lines) {
      if (l.said || !MUTUAL.test(l.text)) continue;
      l.links.filter(short).forEach(k => out.add(k));
      const around = smallest(l.up, b => linksOf(page, b).some(k => short(k) && !l.links.includes(k)));
      if (!around || !linesOf(page, around).every(x => x === l || x.links.some(short) || /^[^\p{L}\p{N}]*(?:and)?[^\p{L}\p{N}]*$/iu.test(x.text))) continue;
      linksOf(page, around).filter(k => short(k) && k.block.from <= l.i).forEach(k => out.add(k));
    }
    return out;
  }

  // ---- Asking

  const reads = {};
  /** One read of the page as it is now: {value, lines} or {refused, disagree?} or {loading: true}. lines: how much is drawn. */
  function read(name, args) {
    if (location.origin !== `https://${HOST}`) return {refused: 'not a LinkedIn page'};
    if (typeof reads[name] !== 'function') return {refused: 'not read this way'};
    try {
      const page = look(), got = reads[name](args || {}, page) || {refused: 'nothing found'};
      return {...got, lines: page.lines.length};
    } catch (e) { return {refused: `it broke: ${String(e?.message || '').slice(0, 80)}`}; }
  }
  const refuse = (why, disagree = false) => ({refused: why, ...(disagree ? {disagree: true} : {})});

  globalThis.HyplugLasting = {read, reads, look, address, titled, tokens, agrees, touches, loadedAt, numbered, named, bare, own, suggests, place, PAY, HELD, MUTUAL, NOTHING, compact, lower, decoded, slugWords,
    largest, smallest, common, inBlock, linesOf, linksOf, mutualLinks, refuse};
})();

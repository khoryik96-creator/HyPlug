/*
 * Connect + note, in the LinkedIn page (1.16.0): finding this profile's own
 * Connect, in the top card or under its "More" menu (Kano's findConnect and
 * More-menu walk). Never a control in the suggestion rail, the global nav, a
 * feed post, a carousel or a "People you may know" card, and never an
 * "Invite <someone else> to connect": on a profile already connected, such a
 * card (in the rail, or in the main column when the docked panel narrows the
 * page) would invite the wrong person. A Connect counts when its label
 * names this person (in full or by first name; titles such as Dr. and PhD
 * aside), when it is in the top card (the section with the heading, or the
 * heading's nearest block with the profile's Message, Follow or More), in
 * an open menu, or when it is the one Connect that pressing this profile's
 * More brought on screen (LinkedIn's server-driven menu is a plain popover).
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};

  // Localized "Connect". The componentkey is the language-free signal; these keep other UIs working.
  // Exact or anchored only, never a bare "connect" substring ("500+ connections" is no Connect).
  const CONNECT_ARIA_ALIASES = ['se connecter', 'conectar', 'contactar', 'vernetzen', 'verbinden', 'collegati', 'connetti', 'подключиться', 'связаться', '연결', 'つながりを追加', 'terhubung', 'conecte-se', 'ligar-se'];
  const CONNECT_TEXT = ['connect', 'se connecter', 'vernetzen', 'verbinden', 'conectar', 'conecte-se', 'collegati', 'connetti', '연결', 'terhubung'];
  const ariaIsConnect = al => al.includes('to connect') || /(^|\s)connect$/.test(al) || CONNECT_ARIA_ALIASES.some(w => al.includes(w));
  // A <button>, a [role=button] or a bare <div componentkey="ConnectButton…_connect">, maybe in a shadow root.
  const ckIsConnect = ck => /connectbutton/i.test(ck) || /(^|[_:])connect$/i.test(ck);
  const moreAria = /more actions|plus d['’]?actions|más acciones|mais ações|weitere aktionen|altre azioni|さらに|その他のアクション|더 보기|더보기|meer acties/i;
  // LinkedIn's server-driven UI labels the profile overflow just "More", with opaque GUID componentkeys.
  const moreExact = /^(more|plus|más|mais|mehr|meer|더 보기|더보기|さらに表示|その他)$/i;
  // Whose invitation a label names ("Invite Ana Lim to connect", "Inviter Ana Lim à se connecter").
  const INVITES = [/^invite (.+?) to connect/i, /^inviter (.+?) à se connecter/i, /^(.+?) einladen, sich zu vernetzen/i, /^invitar a (.+?) a conectar/i];
  // Never a feed post, a carousel or a suggestion card ("People you may know", "More profiles for you").
  const ELSEWHERE = '.feed-shared-update-v2, .update-components-actor, .scaffold-layout__aside, .artdeco-carousel, [class*="carousel" i], '
    + '[class*="pymk" i], [class*="browsemap" i], [data-view-name*="pymk" i], [data-view-name*="browsemap" i], [componentkey*="pymk" i]';
  // Nor, for More, the site's own menus (Kano's inChrome).
  const CHROME = 'nav, header, [role="banner"], [role="navigation"], .global-nav';
  // An open menu: where the profile's More puts its Connect.
  const MENU = '[role="menu"], [role="menuitem"], .artdeco-dropdown__content, .artdeco-dropdown__item';
  // The profile's own action bar, for a top card that is not a section: Message, Follow, More, Pending.
  const ACTION = /^(message|follow|following|pending)\b/;
  // Titles and credentials a label or a heading may carry around the same name.
  const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'mx', 'prof', 'sir', 'dato', 'datuk', 'phd', 'mba', 'cpa', 'pe', 'jr', 'sr', 'ii', 'iii', 'iv']);
  /** A name's words: lower case, accents off, titles, credentials and initials ("Q.") left out. */
  const nameWords = s => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}.]+/u)
    .filter(t => t && !TITLES.has(t.replace(/\./g, '')) && !(t.includes('.') && t.replace(/\./g, '').length <= 3))
    .map(t => t.replace(/\./g, '')).filter(Boolean);
  /** Two names of the same person: every word of the shorter is in the longer (case, accents and titles aside). */
  ns.sameName = (a, b) => {
    const wa = nameWords(a), wb = nameWords(b);
    if (!wa.length || !wb.length) return !!a && a === b; // only initials or titles: the very same words
    const [short, long] = wa.length <= wb.length ? [wa, new Set(wb)] : [wb, new Set(wa)];
    return short.every(w => long.has(w));
  };
  /** Whether an address's words are the name's: its first and last word both in /in/dana-lim-12b3, or /in/danalim. */
  ns.addressNames = (slug, name) => {
    const words = nameWords(name), parts = nameWords(String(slug || '').replace(/-/g, ' '));
    if (!words.length || !parts.length) return false;
    const ends = [words[0], words[words.length - 1]];
    return ends.every(w => w.length > 1 && parts.includes(w)) || (words.length > 1 && parts[0].replace(/\d+$/, '') === words.join(''));
  };
  // What LinkedIn heads other people's cards with, where it draws them outside its side column.
  const SUGGESTED = /^(more profiles for you|explore premium|people you may know|people also viewed|people similar|you might also)/;
  const memberId = slug => /^acoa/.test(slug);
  const CANDS = 'button, [role="button"], a, [role="menuitem"], [componentkey], [aria-label]';
  const TEXTS = 'button, [role="button"], [role="menuitem"], a, .artdeco-dropdown__item, span, div';

  ns.finder = function finder(d, fullName) {
    const wantName = d.norm(fullName);
    const want = new Set(nameWords(fullName));
    /** The name an "Invite X to connect" label gives, or null. */
    const invitee = el => {
      const label = String(el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      const m = INVITES.map(re => re.exec(label)).find(Boolean);
      return m ? m[1] : null;
    };
    /** The label names someone, and not this person (its first and last word are not both in their name). */
    const someoneElse = el => {
      const name = invitee(el);
      const link = ns.linked(el);
      const mine = link?.deep && !memberId(link.slug) ? own() : [];
      if (mine.some(s => !memberId(s)) && !mine.includes(link.slug)) return true; // an invitation link to another
      if (name === null || !want.size) return false; // no name read: the place decides (top card or menu)
      const named = nameWords(name);
      return !named.length || !want.has(named[0]) || !want.has(named[named.length - 1]);
    };
    const namesThem = el => want.size > 0 && invitee(el) !== null && !someoneElse(el);
    const elsewhere = el => d.inSuggestionRail(el) || !!el.closest(ELSEWHERE);
    const isAction = el => {
      const al = d.norm(el.getAttribute('aria-label')), tx = d.norm(el.textContent);
      return ACTION.test(al) || ACTION.test(tx) || moreAria.test(al) || moreExact.test(al) || (tx.length < 12 && moreExact.test(tx));
    };
    const contactLinks = () => d.deepAll('a[href*="/overlay/contact-info"]').filter(a => d.visible(a) && !elsewhere(a));
    /** This profile's addresses: the tab's and, at a member number (the page's links never use it), the one the contact info gives. */
    const own = () => (d.slug ? [d.slug, ...(memberId(d.slug) ? contactLinks().map(a => ns.linked(a)?.slug).filter(Boolean) : [])] : []);
    /**
     * A Connect whose nearest block with links to people names only others, and holds neither the heading nor a link to
     * this profile: a suggestion's, wherever it is drawn and whatever other buttons it has. One labelled with this
     * person's name is, when the link beside it is somebody else's of that name.
     */
    const beside = el => {
      if (!d.slug) return false;
      const h = d.heading()?.el, mine = own(), label = namesThem(el) ? invitee(el) : '';
      const unsaid = mine.every(memberId); // this profile's own address is not known: the control's own link tells nothing
      for (let n = el.parentElement || el.getRootNode()?.host; n && n !== document.body && !n.matches('main'); n = n.parentElement || n.getRootNode()?.host) {
        if (h && n.contains(h)) return false;
        const who = Array.from(n.querySelectorAll('a[href]')).filter(a => ns.linked(a) && !(unsaid && (a.contains(el) || el.contains(a))));
        if (!who.length) continue;
        if (who.some(a => mine.includes(ns.linked(a).slug))) return false;
        if (label) return who.some(a => !memberId(ns.linked(a).slug) && (ns.sameName(a.textContent, label) || ns.sameName(a.getAttribute('aria-label'), label)));
        // The open More menu of this profile has other rows (Follow, Message) and may hold a link.
        return !el.closest(MENU) || !Array.from(n.querySelectorAll('button, [role="button"], a')).some(o => !el.contains(o) && isAction(o));
      }
      return false;
    };
    /** Other people's cards are in this block too (LinkedIn may draw one section around the whole page). */
    const crowded = n => Array.from(n.querySelectorAll('h2, h3, [role="heading"]')).some(h => SUGGESTED.test(d.norm(h.textContent)) && !elsewhere(h))
      || Array.from(n.querySelectorAll(CANDS)).some(el => !elsewhere(el) && (CONNECT_TEXT.includes(d.norm(el.textContent)) || ariaIsConnect(d.norm(el.getAttribute('aria-label'))))
        && ((invitee(el) !== null && someoneElse(el)) || beside(el)));
    /** The top card: the section (or card) holding the heading, else its nearest block with the profile's actions; never one with other people's cards. */
    const topCard = () => {
      const h = d.heading()?.el || contactLinks()[0];
      if (!h) return null;
      const card = h.closest('section, .artdeco-card, .pv-top-card, [data-view-name="profile-top-card"]');
      if (card && !crowded(card)) return card;
      let found = null;
      for (let n = h.parentElement; n && n !== document.body && n !== card && !n.matches('main') && !crowded(n); n = n.parentElement) {
        // The block with the actions, and what stands right around it (the strip "Connect if you know each other").
        if (found && Array.from(n.querySelectorAll('section, article, h2')).some(x => x !== h && !x.contains(h))) break;
        if (found || Array.from(n.querySelectorAll('button, [role="button"], a')).some(el => d.visible(el) && !elsewhere(el) && isAction(el))) found = n;
      }
      return found;
    };
    /**
     * Whose profile the top card itself links to: own (this address) and other, counted. Its contact info, its sections
     * and its invitation, or the link around its heading; never a plain link to a profile (a mutual connection's).
     * last: the address the tab showed before (at a member number, which the page's links never use, only that is another's).
     */
    const linkedTo = last => {
      const card = topCard(), h = d.heading()?.el;
      const links = new Set([...contactLinks(), ...(card ? d.deepAll('a[href]', card).filter(a => !elsewhere(a) && (ns.linked(a)?.deep || (h && (a.contains(h) || h.contains(a))))) : [])]);
      const slugs = [...links].map(a => ns.linked(a)?.slug).filter(Boolean);
      return {card: !!card, own: slugs.filter(s => s === d.slug).length,
        other: slugs.filter(s => s !== d.slug && (memberId(d.slug) ? s === last : !memberId(s))).length};
    };
    const inCardOrMenu = (el, card) => (!!card && card.contains(el)) || !!el.closest(MENU);
    /** Every Connect-looking control: by label or componentkey, and by its exact text (the control it sits in). */
    function candidates(scope) {
      const aria = d.deepAll(CANDS, scope).filter(el => d.clickable(el) && !elsewhere(el) && !someoneElse(el)
        && (ariaIsConnect(d.norm(el.getAttribute('aria-label'))) || ckIsConnect(String(el.getAttribute('componentkey') || ''))));
      const text = d.deepAll(TEXTS, scope).filter(el => CONNECT_TEXT.includes(d.norm(el.textContent)) && d.visible(el) && !elsewhere(el)
        && !someoneElse(d.clickTarget(el)));
      return {aria: aria.filter(el => !beside(el)), text: text.filter(el => !beside(d.clickTarget(el)))};
    }
    /** One control each: the outermost of those nested in another. */
    const outermost = list => [...new Set(list)].filter(el => !list.some(o => o !== el && o.contains && o.contains(el)));
    /** What a More press may have shown: every Connect-looking control on screen now. */
    const onScreen = () => { const c = candidates(document); return new Set(outermost(c.aria.concat(c.text.map(d.clickTarget)))); };

    /** isNew (after a More press): the Connect that press brought on screen counts too, when it is the only one. */
    function findConnect(root, isNew) {
      const card = topCard();
      const {aria, text} = candidates(root || document);
      // The Connect whose label names this person first; then one in the top card or the open More menu.
      const byName = wantName ? aria.find(el => d.norm(el.getAttribute('aria-label')).includes(wantName)) : null;
      if (byName) return byName;
      const named = aria.find(namesThem);
      if (named) return named;
      const near = aria.find(el => inCardOrMenu(el, card));
      if (near) return near;
      // A dropdown row whose exact text is Connect (any language; menus wrap the label in a span), same places only.
      const hit = text.find(el => inCardOrMenu(el, card));
      if (hit) return d.clickTarget(hit);
      if (!isNew) return null;
      const fresh = outermost(aria.concat(text.map(d.clickTarget))).filter(isNew);
      return fresh.length === 1 ? fresh[0] : null;
    }

    /** "Pending": an invitation already went to this person (seen before anything is clicked). */
    const pendingShown = () => !!Array.from(document.querySelectorAll('button, [role="button"], span'))
      .find(el => d.visible(el) && (d.norm(el.textContent) === 'pending' || d.norm(el.getAttribute('aria-label')).includes('pending')));

    // The profile's "…" overflow: by componentkey, a localized "More actions", an exact "More", or a menu trigger.
    const isMore = el => d.clickable(el) && !elsewhere(el) && !el.closest(CHROME)
      && (/overflow|more[_-]?actions/i.test(String(el.getAttribute('componentkey') || ''))
        || moreAria.test(String(el.getAttribute('aria-label') || ''))
        || moreExact.test(d.norm(el.getAttribute('aria-label')))
        || (el.getAttribute('aria-haspopup') && moreExact.test(d.norm(el.textContent))));

    /** Connect in the top card (waited for: a profile still loading draws it late), else under More. */
    async function locate() {
      let connect = await d.waitFor(() => findConnect(document), 10, 150);
      if (connect) return connect;
      const moreButtons = await d.waitFor(() => {
        const m = d.deepAll('button, [role="button"], [componentkey], [aria-haspopup]').filter(isMore);
        return m.length ? m : null;
      }, 10, 150) || [];
      // The top-most first (the action bar sits above the activity), at most five, each closed again if empty.
      const uniqMore = moreButtons
        .filter(el => !moreButtons.some(o => o !== el && o.contains && o.contains(el)))
        .sort((a, b) => (a.getBoundingClientRect().top || 0) - (b.getBoundingClientRect().top || 0));
      for (const mb of uniqMore.slice(0, 5)) {
        const shown = onScreen();
        d.fireClick(mb);
        connect = await d.waitFor(() => findConnect(document, el => !shown.has(el)), 10, 150);
        if (connect) return connect;
        try { document.body.click(); } catch { /* no body */ }
        await d.sleep(140);
      }
      return null;
    }

    /** What the page shows, for "Details" when no Connect is found (so a LinkedIn change can be pinned down). */
    function controlsSeen() {
      let debug = 'Controls seen: ';
      try {
        const all = d.deepAll('button, [role="button"], a[href], [componentkey], [aria-haspopup]');
        const desc = el => {
          const al = String(el.getAttribute('aria-label') || '').slice(0, 30);
          const ck = String(el.getAttribute('componentkey') || '').slice(0, 30);
          const tx = d.norm(el.textContent).slice(0, 16);
          return (el.tagName || '').toLowerCase() + (al ? ' a="' + al + '"' : '') + (ck ? ' ck="' + ck + '"' : '') + (tx ? ' t="' + tx + '"' : '') + (el.getAttribute('aria-haspopup') ? ' pop' : '') + (d.ownVisible(el) ? '' : ' hid');
        };
        const rel = /connect|invite|connecter|vernetzen|verbinden|conectar|contactar|collegati|\bmore\b|plus|overflow|pending|message/i;
        const relevant = all.filter(el => rel.test(String(el.getAttribute('aria-label') || '') + ' ' + String(el.getAttribute('componentkey') || '') + ' ' + (el.textContent || '')));
        const list = (relevant.length ? relevant : all.filter(d.ownVisible)).slice(0, 14).map(desc);
        debug += (list.length ? list.join(' | ') : 'none')
          + ' || counts btn=' + document.querySelectorAll('button').length
          + ' rolebtn=' + document.querySelectorAll('[role="button"]').length
          + ' ck=' + document.querySelectorAll('[componentkey]').length
          + ' pop=' + document.querySelectorAll('[aria-haspopup]').length
          + ' shadowHosts=' + d.deepAll('*').filter(el => el.shadowRoot).length
          + ' iframes=' + document.querySelectorAll('iframe').length
          + ' ready=' + document.readyState;
      } catch (e) { debug += 'diag-error ' + (e?.message || e); }
      return debug;
    }

    return {findConnect, pendingShown, locate, controlsSeen, linkedTo};
  };
})();

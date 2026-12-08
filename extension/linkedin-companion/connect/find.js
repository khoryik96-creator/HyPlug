/*
 * Connect + note, in the LinkedIn page (1.16.0): finding this profile's own
 * Connect, in the top card or under its "More" menu (Kano's findConnect and
 * More-menu walk). Never a control in the suggestion rail, the global nav, a
 * feed post, a carousel or a "People you may know" card, and never an
 * "Invite <someone else> to connect": on a profile already connected, such a
 * card (in the rail, or in the main column when the docked panel narrows the
 * page) would invite the wrong person. Without this person's name on it, a
 * Connect counts only in the top card (the section with the heading) or in
 * an open menu (the profile's More).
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
  const words = s => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);

  ns.finder = function finder(d, fullName) {
    const wantName = d.norm(fullName);
    const want = new Set(words(fullName));
    /** The label invites someone, and it is not this person (every word of the name it gives is in theirs). */
    const someoneElse = el => {
      const label = String(el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      const m = INVITES.map(re => re.exec(label)).find(Boolean);
      if (!m) return false;
      const named = words(m[1]);
      return !want.size || !named.length || named.some(w => !want.has(w));
    };
    const elsewhere = el => d.inSuggestionRail(el) || !!el.closest(ELSEWHERE);
    /** The top card: the section (or card) holding the profile's heading. */
    const topCard = () => {
      const h = document.querySelector('main h1') || document.querySelector('h1');
      return h ? h.closest('section, .artdeco-card, .pv-top-card, [data-view-name="profile-top-card"]') : null;
    };
    const inCardOrMenu = (el, card) => (!!card && card.contains(el)) || !!el.closest(MENU);

    function findConnect(root) {
      const scope = root || document;
      const card = topCard();
      const cands = d.deepAll('button, [role="button"], a, [role="menuitem"], [componentkey], [aria-label]', scope);
      const ariaConnects = cands.filter(el => d.clickable(el) && !elsewhere(el) && !someoneElse(el)
        && (ariaIsConnect(d.norm(el.getAttribute('aria-label'))) || ckIsConnect(String(el.getAttribute('componentkey') || ''))));
      // The Connect whose label names this person first; then one in the top card or the open More menu.
      const byName = wantName ? ariaConnects.find(el => d.norm(el.getAttribute('aria-label')).includes(wantName)) : null;
      if (byName) return byName;
      const near = ariaConnects.find(el => inCardOrMenu(el, card));
      if (near) return near;
      // A dropdown row whose exact text is Connect (any language; menus wrap the label in a span), same places only.
      const hit = d.deepAll('button, [role="button"], [role="menuitem"], a, .artdeco-dropdown__item, span, div', scope)
        .find(el => CONNECT_TEXT.includes(d.norm(el.textContent)) && d.visible(el) && !elsewhere(el) && inCardOrMenu(el, card)
          && !someoneElse(d.clickTarget(el)));
      return hit ? d.clickTarget(hit) : null;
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
        d.fireClick(mb);
        connect = await d.waitFor(() => findConnect(document), 10, 150);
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

    return {findConnect, pendingShown, locate, controlsSeen};
  };
})();

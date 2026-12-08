/*
 * Connect + note, in the LinkedIn page (1.16.0): finding this profile's own
 * Connect, in the top card or under its "More" menu (Kano's findConnect and
 * More-menu walk). Never a control in the suggestion rail, the global nav or
 * a feed post: on a profile already connected, the rail's "Invite <someone
 * else> to connect" would invite the wrong person.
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

  ns.finder = function finder(d, fullName) {
    function findConnect(root) {
      const scope = root || document;
      const wantName = d.norm(fullName);
      const cands = d.deepAll('button, [role="button"], a, [role="menuitem"], [componentkey], [aria-label]', scope);
      const ariaConnects = cands.filter(el => d.clickable(el) && !d.inSuggestionRail(el)
        && (ariaIsConnect(d.norm(el.getAttribute('aria-label'))) || ckIsConnect(String(el.getAttribute('componentkey') || ''))));
      // The Connect whose label names this person first; then the top card's.
      const byName = wantName ? ariaConnects.find(el => d.norm(el.getAttribute('aria-label')).includes(wantName)) : null;
      if (byName) return byName;
      if (ariaConnects.length) return ariaConnects[0];
      // A dropdown row whose exact text is Connect (any language; menus wrap the label in a span).
      const hit = d.deepAll('button, [role="button"], [role="menuitem"], a, .artdeco-dropdown__item, span, div', scope)
        .find(el => CONNECT_TEXT.includes(d.norm(el.textContent)) && d.visible(el) && !d.inSuggestionRail(el));
      return hit ? d.clickTarget(hit) : null;
    }

    /** "Pending": an invitation already went to this person (seen before anything is clicked). */
    const pendingShown = () => !!Array.from(document.querySelectorAll('button, [role="button"], span'))
      .find(el => d.visible(el) && (d.norm(el.textContent) === 'pending' || d.norm(el.getAttribute('aria-label')).includes('pending')));

    const inChrome = el => !!el.closest('nav, header, [role="banner"], [role="navigation"], .global-nav, .feed-shared-update-v2, .scaffold-layout__aside, .update-components-actor');
    // The profile's "…" overflow: by componentkey, a localized "More actions", an exact "More", or a menu trigger.
    const isMore = el => d.clickable(el) && !inChrome(el) && !d.inSuggestionRail(el)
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

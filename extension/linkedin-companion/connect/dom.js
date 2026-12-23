/*
 * Connect + note, in the LinkedIn page (1.16.0): the shared helpers. A port
 * of Kano's kanoLiPageConnectWithNote (modules/kano_li.js), split into small
 * files that the worker injects, in order, into the recruiter's own active
 * LinkedIn profile tab (dom.js, find.js, note.js, send.js, then page.js) just
 * before it calls the run. Each file only sets globalThis.hyplugLiConnect's
 * parts, so injecting them again (the next click) is harmless.
 *
 * Stop: the worker sets hyplugLiConnect.stopped; every wait checks it, so a
 * run ends at its next step, and never after Send was pressed.
 * Moved: given the profile the worker checked (its address, lower case),
 * every wait and every press checks the tab still shows it; LinkedIn's
 * pages change address without reloading, and a run never acts on another.
 * The address is the worker's key: www.linkedin.com/in/<them>, whatever
 * LinkedIn host or section of the profile (/details/…, /overlay/…) it shows.
 * Once Connect was pressed, LinkedIn's own invitation address for this
 * person (/preload/custom-invite/?vanityName=<them>) is this profile too.
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};

  /** Thrown by a wait once the recruiter pressed Stop (page.js turns it into the 'stopped' result). */
  class Stopped extends Error {}
  ns.Stopped = Stopped;
  /** Thrown once the tab no longer shows the profile the run was asked for. */
  class Moved extends Error {}
  ns.Moved = Moved;
  /** An address as the worker keys it (connect/worker.js profileKey): a profile is www.linkedin.com/in/<them>. */
  ns.key = value => {
    try {
      const u = new URL(value);
      const m = /(^|\.)linkedin\.com$/i.test(u.hostname) ? /^\/in\/([A-Za-z0-9_%~-]+)(\/|$)/.exec(u.pathname) : null;
      if (m) return 'https://www.linkedin.com/in/' + m[1].toLowerCase();
      return (u.origin + u.pathname).toLowerCase().replace(/\/+$/, '');
    } catch { return ''; }
  };
  /** This page's address as the worker keys it. */
  ns.here = () => ns.key(location.href);
  /** A tab title less its unread count; '' for one that says nobody ("LinkedIn", an address while a page loads). */
  ns.bareTitle = title => {
    const t = String(title || '').replace(/^\(\d+\+?\)\s*/, '').replace(/\s+/g, ' ').trim();
    return /^linkedin$/i.test(t) || /^(https?:\/\/)?(www\.)?linkedin\.com(\/|$)/i.test(t) ? '' : t;
  };
  /** The name a tab title gives: "(3) Ana Lim - Talent Lead | LinkedIn" is Ana Lim (a dash inside a name stays). */
  ns.titleName = title => ns.bareTitle(title).replace(/^(experience|education|skills|contact info)\s+\|\s+(?=.+\|)/i, '')
    .replace(/\s*\|.*$/, '').replace(/\s+[–-]\s.*$/, '').trim();
  /** Whom a link names: {slug, section (of their profile), deep (that or an invitation: never a plain mention)}, or null. */
  ns.linked = a => {
    try {
      const href = a.getAttribute('href');
      if (!href) return null;
      const u = new URL(href, location.href);
      const vanity = u.searchParams.get('vanityName');
      const m = /^\/in\/([^/]+)(\/[^/]{3,})?/.exec(u.pathname);
      const slug = vanity || (/(^|\.)linkedin\.com$/i.test(u.hostname) && m ? decodeURIComponent(m[1]) : '');
      return slug ? {slug: slug.toLowerCase(), section: !vanity && !!m[2], deep: !!vanity || !!m[2]} : null;
    } catch { return null; }
  };

  ns.dom = function dom(profile) {
    const want = typeof profile === 'string' && profile ? ns.key(profile) : '';
    const slug = (() => { const raw = (/\/in\/([^/]+)$/.exec(want) || [])[1] || ''; try { return decodeURIComponent(raw); } catch { return raw; } })();
    let connectPressed = false;
    // LinkedIn may open the invitation at its own address for this person once Connect is pressed.
    const inviting = () => {
      if (!connectPressed || !slug || !/^\/preload\/custom-invite\/?$/i.test(location.pathname)) return false;
      try { return String(new URLSearchParams(location.search).get('vanityName') || '').toLowerCase() === slug; } catch { return false; }
    };
    const onProfile = () => !want || ns.here() === want || inviting();
    const stopIfAsked = () => {
      if (ns.stopped) throw new Stopped('stopped');
      if (!onProfile()) throw new Moved('moved');
    };
    const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); }).then(stopIfAsked);
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const styleOf = el => (el.ownerDocument.defaultView || window).getComputedStyle(el);
    const hiddenStyle = st => st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity || '1') === 0;
    // Rect and computed style, never offsetParent (null for the fixed "More" dropdown). Opacity is not
    // inherited: LinkedIn pre-renders the note box in an opacity:0 layer, so the ancestors are walked too.
    const visible = el => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || hiddenStyle(styleOf(el))) return false;
      for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
        const st = styleOf(n);
        if (st.display === 'none' || Number(st.opacity || '1') === 0) return false;
      }
      return true;
    };
    const enabled = el => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    const clickable = el => !!el && visible(el) && enabled(el);
    // Laxer, for clicking buttons only: the invite dialog fades in through an ancestor's opacity.
    const ownVisible = el => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !hiddenStyle(styleOf(el));
    };
    const clickableButton = el => !!el && ownVisible(el) && enabled(el);
    // Really on screen: the element's centre hit-tests back to it (or inside it), piercing shadow roots.
    // A clipped, off-screen or not-yet-shown note box fails, whatever hides it. Any error: not visible.
    const hittable = el => {
      try {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return false;
        const win = (el.ownerDocument && el.ownerDocument.defaultView) || window; // a frame's own viewport
        const vw = win.innerWidth || el.ownerDocument.documentElement.clientWidth || 0;
        const vh = win.innerHeight || el.ownerDocument.documentElement.clientHeight || 0;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) return false;
        let hit = (el.ownerDocument || document).elementFromPoint(cx, cy);
        for (let guard = 0; hit && hit.shadowRoot && guard < 20; guard++) {
          const inner = hit.shadowRoot.elementFromPoint(cx, cy);
          if (!inner || inner === hit) break;
          hit = inner;
        }
        return !!hit && (hit === el || (el.contains && el.contains(hit)));
      } catch { return false; }
    };
    // querySelectorAll that also looks inside open shadow roots (LinkedIn draws some dialogs in web components)
    // and same-origin frames (1.17.3: LinkedIn draws some of its pop-ups in its own pages in a frame).
    function deepAll(sel, root) {
      const out = [];
      const seen = new Set();
      const walk = node => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        try { out.push(...node.querySelectorAll(sel)); } catch { /* not a container */ }
        let all = [];
        try { all = Array.from(node.querySelectorAll('*')); } catch { /* not a container */ }
        for (const el of all) {
          if (el.shadowRoot) walk(el.shadowRoot);
          if ((el.tagName || '').toLowerCase() === 'iframe') {
            let inner = null;
            try { inner = el.contentDocument; } catch { /* another site's frame */ }
            if (inner && inner.documentElement) walk(inner);
          }
        }
      };
      walk(root || document);
      return out;
    }
    async function waitFor(fn, tries = 24, gap = 150) {
      for (let i = 0; i < tries; i++) {
        stopIfAsked();
        const v = fn();
        if (v) return v;
        await sleep(gap);
      }
      return null;
    }
    // "People you may know" cards in the right rail carry "Invite <someone else> to connect": never theirs.
    const inSuggestionRail = el => !!el.closest('aside, .scaffold-layout__aside');
    const clickTarget = el => el && (el.closest('button, [role="button"], [role="menuitem"], a, [tabindex]') || el);
    // ONE full pointer and mouse sequence, on the control's inner label when it has one (the events
    // bubble up to the control, so handlers on either hear it once): LinkedIn's server-driven controls
    // often ignore a bare click(). Never a second sequence or a click() after it: a Next pressed twice
    // could skip a step, and a Connect that sends at once could send twice. Checked first: still this
    // profile, not stopped. For Connect, More, Add a note and Next (Send is send.js's own).
    const fireClick = el => {
      stopIfAsked();
      try { el.scrollIntoView({block: 'center', inline: 'center'}); } catch { /* old page */ }
      press(el);
    };
    // The events of one real click: pointer events as PointerEvents, at the control's centre, and
    // composed (1.17.3), so they leave a shadow root as a real click does: LinkedIn now draws its
    // invitation in a shadow root and hears clicks above it, where an uncomposed event never arrives.
    const press = (el, stillThere = () => true) => {
      const win = el.ownerDocument.defaultView || window;
      const target = (el.querySelector && el.querySelector('.artdeco-button__text, span, p')) || el;
      let x = 0, y = 0;
      try { const r = el.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top + r.height / 2; } catch { /* detached */ }
      const Pointer = win.PointerEvent || win.MouseEvent;
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        if (!stillThere()) break;
        const down = type.endsWith('down');
        const init = {bubbles: true, cancelable: true, composed: true, view: win, clientX: x, clientY: y, button: 0, buttons: down ? 1 : 0, detail: 1};
        try {
          target.dispatchEvent(type.startsWith('pointer')
            ? new Pointer(type, {...init, pointerId: 1, pointerType: 'mouse', isPrimary: true})
            : new win.MouseEvent(type, init));
        } catch { /* detached */ }
      }
    };
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); // b after a, or in it
    /**
     * Every place the page says a name as its own, {el, kind}: a heading that is it, or it and what follows a name
     * ("Dana Lim | PMP", "Dana Lim, PhD"), then plain text that is it, or is the title's words in full (whole). Never
     * one in a link to somebody (a mutual connection), nor one after a plain link to a person: a profile is headed by
     * its name, and a suggestion's or a search result's stands beside their photo's link, or after others' cards. (A
     * photo linked to the profile whose contact info or sections the page links to is the profile's own.)
     */
    function* places(who, whole = '', anywhere = false) {
      const name = norm(who), full = norm(whole), main = document.querySelector('main, [role="main"]');
      if (!name || !main) return;
      let cards = null;
      const firstCard = () => {
        const links = [...main.querySelectorAll('a[href]')].map(a => ({a, to: ns.linked(a)})).filter(l => l.to);
        const own = new Set(links.filter(l => l.to.section).map(l => l.to.slug));
        return links.find(l => !l.to.deep && !own.has(l.to.slug) && onPage(l.a))?.a;
      };
      const free = el => {
        const a = el.closest('a[href]');
        if (a && !ns.linked(a)?.deep) return false;
        if (anywhere) return true;
        cards ??= [firstCard()];
        return !cards[0] || !follows(cards[0], el);
      };
      const is = t => t === name || t === full;
      const begins = t => t.startsWith(name) && /^(\s*[|,(·]|\s+[–-]\s)/.test(t.slice(name.length));
      const head = [...main.querySelectorAll('h2, h3, [role="heading"]')].find(el => { const t = norm(el.textContent); return (is(t) || begins(t)) && shown(el) && free(el); });
      if (head) yield {el: head, kind: 'heading'};
      const text = [...main.querySelectorAll('p, span, div, strong, a')].find(el => !el.childElementCount && is(norm(el.textContent)) && shown(el) && free(el));
      if (text) yield {el: text, kind: 'text'};
    }
    const said = (who, whole) => places(who, whole).next().value || null;
    /** The page says that name before this element (anywhere, with none): what heads it is still theirs. After their photo's link too: here a name too many only refuses. */
    const saidBefore = (who, el) => [...places(who, '', true)].some(p => !el || follows(p.el, el));
    /** On screen and in the page itself: never a hidden or far-off one, a dialog's or the side column's. */
    const onPage = el => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.right > 0 && visible(el)
        && !el.closest('aside, .scaffold-layout__aside, nav, [role="banner"], [role="navigation"], [role="dialog"], dialog');
    };
    const shown = el => onPage(el) && !!norm(el.textContent);
    /** What names the person on screen, {el, kind}, or null: an h1; else, where LinkedIn heads a profile otherwise, the name its title gives (as reader.js finds it). */
    function heading() {
      const h1 = [...document.querySelectorAll('main h1'), ...document.querySelectorAll('h1')].find(shown);
      return h1 ? {el: h1, kind: 'h1'} : said(ns.titleName(document.title), ns.bareTitle(document.title).replace(/\s*\|\s*linkedin$/i, ''));
    }
    // The person's name: that heading, else the tab title less "(3) " and " | LinkedIn".
    const profileName = () => String(heading()?.el.textContent || '').replace(/\s+/g, ' ').trim() || ns.titleName(document.title);
    const pressedConnect = () => { connectPressed = true; };
    return {slug, stopIfAsked, onProfile, pressedConnect, sleep, norm, visible, enabled, clickable, ownVisible, clickableButton, hittable, deepAll, waitFor, inSuggestionRail, clickTarget, fireClick, press, said, saidBefore, heading, profileName};
  };
})();

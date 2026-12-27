/*
 * HyPlug: on a person's LinkedIn profile, LinkedIn's own "Save to PDF" (in
 * the profile's More menu), for a new candidate in HyPlug. Run in a
 * background tab the companion opened at that exact profile; it only clicks
 * LinkedIn's menu, as the recruiter would. LinkedIn then makes the PDF and
 * the browser downloads it: the companion takes it from there (worker.js).
 * Stops at a sign-in, check or restriction page, as the reader does. Runs in
 * the extension's isolated world; no network.
 */
(() => {
  // Where things are on LinkedIn's pages: FIND (linkedinfind.js, put in before this; 1.187.0).
  const css = key => globalThis.HyplugFind.css(key);
  // What is pressed (More, Save to PDF) is always found by the companion's own places, never a served fix (1.26.0).
  const own = key => (globalThis.HyplugFind.own || globalThis.HyplugFind.list)(key).join(', ');
  const compact = value => String(value || '').replace(/\s+/g, ' ').trim();
  const visible = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const text = el => compact(el?.innerText || '');

  function profileURL(value) {
    try {
      const u = new URL(value);
      const match = u.pathname.match(/^\/in\/([A-Za-z0-9_%~-]+)\/?$/);
      return u.origin === 'https://www.linkedin.com' && !u.username && !u.password && match ? u.origin + '/in/' + match[1] : '';
    } catch { return ''; }
  }

  // The access rules of the company reader (company.js), without page text: a
  // checkpoint, sign-in or challenge address, a captcha shown, or a blocking
  // heading stops it, with the reason. It is never worked around.
  function issue() {
    if (/^\/(?:checkpoint|challenge|authwall|login|uas)(?:\/|$)/i.test(location.pathname)) return 'LinkedIn needs you to sign in or complete a check. Nothing was saved.';
    const captcha = [...document.querySelectorAll(css('access.captcha'))]
      .some(node => visible(node) && !/[?&]size=invisible(?:&|$)/i.test(String(node.getAttribute('src') || '')));
    if (captcha) return 'LinkedIn needs a verification check. Nothing was saved.';
    const blocking = [...document.querySelectorAll('h1,h2,[role="heading"]')].filter(visible)
      .some(node => /^(?:sign in(?: to linkedin)?|security verification|verify your identity|temporarily restricted)$/i.test(text(node)));
    return blocking ? 'LinkedIn is showing a sign-in, access or usage restriction. Nothing was saved.' : '';
  }

  const label = el => compact(el.getAttribute('aria-label') || '') || text(el);
  const clickable = () => own('pdf.clickable');

  // LinkedIn's newer pages (1.10.3, after Kano's LinkedIn reader) draw some of
  // the profile inside web components: the search goes into their open shadow
  // roots too, as a plain querySelectorAll does not.
  function deepAll(selector, root = document) {
    const out = [];
    const walk = node => {
      out.push(...node.querySelectorAll(selector));
      for (const el of node.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(root);
    return out;
  }

  // A click as a person makes one: LinkedIn's newer menus answer the pointer's
  // press and release, not only a bare click event.
  function press(el) {
    const at = {bubbles: true, cancelable: true, composed: true, view: window, button: 0};
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      const Kind = type.startsWith('pointer') && typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Kind(type, {...at, pointerType: 'mouse', isPrimary: true}));
    }
    el.click();
  }

  // Never the site's own bar, a post's menu, or the "people also viewed" rail: they say More too.
  const elsewhere = el => !!el.closest(own('pdf.elsewhere'));
  const isMore = el => visible(el) && !elsewhere(el)
    && (/^(?:more|more actions)$/i.test(label(el)) || /overflow|more[_-]?actions/i.test(String(el.getAttribute('componentkey') || '')));
  const isPdfItem = el => visible(el) && /^save to pdf$/i.test(label(el));
  // The More buttons tried on this profile (pdf.js stays loaded in its tab between steps).
  const tried = new Set();
  let openedAt = 0;

  /**
   * The profile's own top part, by its address, title and words (lastingpeople.js, 1.27.0): {name, blocks, controls,
   * lines, after}, or null when it cannot be told. Told, only a More in it is pressed; not told, and LinkedIn's marks for
   * the page's main part gone too, none is: the site's bar and a post have one each. Never one under About or Activity
   * (after): a profile that offers no PDF had its posts' menus opened for it.
   */
  function topPart(url) {
    const L = globalThis.HyplugLasting;
    if (!L) return null;
    try { const top = L.top(L.look(), url); return top.name ? top : null; } catch { return null; }
  }
  const within = (el, block) => { for (let n = el; n; n = n.parentNode || n.host) if (n === block) return true; return false; };
  // Every "Save to PDF" shown before a menu of the profile's was open, outside its top part: a document's in a post, or
  // another person's in a window over the page (1.27.0).
  const strangers = new Set();
  const strange = el => [...strangers].some(s => within(el, s) || within(s, el));
  /** The "Save to PDF" of this profile: its menu's own (innermost) one, or null. */
  function pdfItem(top) {
    const items = deepAll(clickable()).filter(isPdfItem);
    if (top?.blocks && !tried.size && !moresOf(top).some(el => el.getAttribute('aria-expanded') === 'true')) {
      for (const el of items) if (!top.blocks.some(b => within(el, b.el))) strangers.add(el);
    }
    return items.filter(el => !strange(el)).pop() || saidPdf();
  }
  /** "Save to PDF" by its words alone, in a menu opened a moment ago that LinkedIn drew of plain parts. */
  function saidPdf() {
    if (!tried.size) return null;
    const all = deepAll('*').filter(el => isPdfItem(el) && !strange(el));
    return all.find(el => !all.some(o => o !== el && el.contains(o))) || null;
  }

  /** The More buttons of the profile's own top part: today's places, else what is a button there that says More. */
  function moresOf(top) {
    const found = deepAll(clickable()).filter(el => isMore(el) && top.blocks.some(b => within(el, b.el)));
    if (found.length) return found;
    // "More actions for Dana Lim", "More options", or a More that is no button to a program.
    const more = c => { const m = /^more(?: (?:actions|options))?(?: for (.+))?$/i.exec(c.label || c.words); return !!m && (!m[1] || compact(m[1]).toLowerCase() === top.name.toLowerCase()); };
    const named = top.controls.filter(c => more(c) && visible(c.el)).map(c => c.el);
    return named.length ? named : top.lines.filter(l => /^more$/i.test(l.text)).map(l => l.up.el).filter(visible);
  }
  const under = (el, after) => !!after && !(after.compareDocumentPosition(el) & (Node.DOCUMENT_POSITION_PRECEDING | Node.DOCUMENT_POSITION_DISCONNECTED)) && after !== el;

  /**
   * One step towards the PDF: {clicked} once "Save to PDF" was clicked;
   * {loading} while the profile or its More menu is still opening (each of
   * the profile's More buttons is opened in turn, top-most first, until one
   * shows Save to PDF); {blocked} at a sign-in or check page; {failed} on
   * another profile. name: the profile's name, as shown.
   */
  function saveToPdf(expectedURL) {
    const problem = issue();
    if (problem) return {blocked: problem};
    if (profileURL(location.href).toLowerCase() !== String(expectedURL).toLowerCase()) return {failed: true};
    const landmark = document.querySelector('main'), main = landmark || document.body, top = topPart(expectedURL);
    if (!main || !top?.blocks && text(main).length < 30) return {loading: true, step: 'profile'};
    const name = (top?.name || text(main.querySelector('h1') || document.querySelector('h1'))).slice(0, 150);
    const item = pdfItem(top);
    if (item) { press(item.closest(own('pdf.menuItem')) || item); return {clicked: true, name}; }
    // A More opened a moment ago: its menu is given time to draw before the next is tried.
    if (openedAt && Date.now() - openedAt < 2500) return {loading: true, step: 'menu', name};
    const mores = top?.blocks ? moresOf(top) : landmark || !globalThis.HyplugLasting ? deepAll(clickable()).filter(el => isMore(el) && !under(el, top?.after)) : [];
    const outer = mores.filter(el => !mores.some(o => o !== el && o.contains(el)));
    // One already open (opening by itself, or by the recruiter): its menu is still drawing, never clicked shut.
    const open = outer.find(el => el.getAttribute('aria-expanded') === 'true' && !tried.has(el));
    if (open) { tried.add(open); openedAt = Date.now(); return {loading: true, step: 'menu', name}; }
    const next = outer.sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top).find(el => !tried.has(el));
    if (!next) return {loading: true, step: tried.size ? 'menu' : 'more', name};
    if (tried.size) document.body.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true})); // the last menu closed
    tried.add(next);
    openedAt = Date.now();
    press(next);
    return {loading: true, step: 'menu', name};
  }

  globalThis.HiringplugPdf = {saveToPdf, profileURL};
})();

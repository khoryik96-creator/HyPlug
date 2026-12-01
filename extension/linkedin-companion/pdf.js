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
    const captcha = [...document.querySelectorAll('iframe[src*="captcha" i], [data-test-id="captcha-internal"], #captcha-internal')]
      .some(node => visible(node) && !/[?&]size=invisible(?:&|$)/i.test(String(node.getAttribute('src') || '')));
    if (captcha) return 'LinkedIn needs a verification check. Nothing was saved.';
    const blocking = [...document.querySelectorAll('h1,h2,[role="heading"]')].filter(visible)
      .some(node => /^(?:sign in(?: to linkedin)?|security verification|verify your identity|temporarily restricted)$/i.test(text(node)));
    return blocking ? 'LinkedIn is showing a sign-in, access or usage restriction. Nothing was saved.' : '';
  }

  const label = el => compact(el.getAttribute('aria-label') || '') || text(el);
  const clickable = '[role="menuitem"], [role="button"], button, a';

  /**
   * One step towards the PDF: {clicked} once "Save to PDF" was clicked;
   * {loading} while the profile or its More menu is still opening (the menu
   * is opened here, once); {blocked} at a sign-in or check page; {failed}
   * on another profile. name: the profile's name, as shown.
   */
  function saveToPdf(expectedURL) {
    const problem = issue();
    if (problem) return {blocked: problem};
    if (profileURL(location.href).toLowerCase() !== String(expectedURL).toLowerCase()) return {failed: true};
    const main = document.querySelector('main');
    if (!main || text(main).length < 30) return {loading: true, step: 'profile'};
    const name = text(main.querySelector('h1')).slice(0, 150);
    const item = [...document.querySelectorAll(clickable)].find(el => visible(el) && /^save to pdf$/i.test(label(el)));
    if (item) { item.click(); return {clicked: true, name}; }
    // The profile's own More menu (the sticky header repeats it, hidden).
    const more = [...main.querySelectorAll('button')].find(el => visible(el) && /^more(?: actions)?$/i.test(label(el)));
    if (!more) return {loading: true, step: 'more', name};
    if (more.getAttribute('aria-expanded') !== 'true') more.click();
    return {loading: true, step: 'menu', name};
  }

  globalThis.HiringplugPdf = {saveToPdf, profileURL};
})();

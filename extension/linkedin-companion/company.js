/*
 * HyPlug: on a LinkedIn company's About page, what the page itself says
 * of the company: its name, industry, company size, website and
 * headquarters, and its overview. Read in a background tab the companion
 * opened at that exact company page, for a new company in HyPlug.
 * On a LinkedIn companies search (readSearch), the companies it shows, each
 * with its own LinkedIn page, for a lead whose company is not yet linked.
 * Written in the style of CV Studio's reader: only the page asked for, only
 * what is shown, nothing guessed. Runs in the extension's isolated world; no
 * network.
 */
(() => {
  // Where things are on LinkedIn's pages: FIND (linkedinfind.js, put in before this; 1.187.0).
  const css = key => globalThis.HyplugFind.css(key);
  const one = (scope, key) => globalThis.HyplugFind.one(scope, key);
  // About's name, facts and overview are places read by recipe (1.26.0, linkedinplaces.js), which HyPlug can heal; the
  // recipes and their checks are put in with this (worker.js). Without them (an older copy in the tab) the code reads.
  const recipes = () => !!globalThis.HyplugRecipe && !!globalThis.HyplugPlaces && !!globalThis.HyplugFind.first;
  const compact = value => String(value || '').replace(/\s+/g, ' ').trim();
  const suggested = (scope, items) => globalThis.HyplugWords?.suggested?.(scope, items) || (() => false); // linkedinwords.js
  const visible = el => !!el && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const text = el => compact(el?.innerText || '');

  function companyURL(value) {
    try {
      const u = new URL(value);
      const match = u.pathname.match(/^\/company\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
      return u.origin === 'https://www.linkedin.com' && !u.username && !u.password && match ? u.origin + '/company/' + match[1] + '/' : '';
    } catch { return ''; }
  }

  // CV Studio's access rules (vendor/linkedin-companion/reader.js, issue()),
  // learnt over many versions: a checkpoint, sign-in or challenge address, a
  // captcha the recruiter can actually see (not an invisible or parked one),
  // a blocking heading, or a restriction notice within one sentence stops
  // the read, with the reason. It is never worked around.
  const restrictionNotice = /unusual activity|temporarily restricted|security verification|too many requests|you(?:.ve| have) reached[^.!?]{0,120}\b(?:(?:search|commercial)[^.!?]{0,120}\blimit|limit[^.!?]{0,120}\b(?:search|commercial))/i;
  function challengeShown() {
    const nodes = [...document.querySelectorAll(css('access.captcha'))];
    return nodes.some(node => {
      const src = String(node.getAttribute('src') || ''), frame = node.tagName === 'IFRAME';
      if (frame && /[?&]size=invisible(?:&|$)/i.test(src)) return false;
      if (!visible(node)) return false;
      const box = node.getBoundingClientRect?.();
      return !box || (box.width >= 40 && box.height >= 40 && box.bottom > 0 && box.right > 0);
    });
  }
  // Notice text counts only while no About section was recognised: a
  // company's own overview may well say "unusual activity" or "security
  // verification" (CV Studio checks a job ad's page text the same way).
  function issue(pageText) {
    if (/^\/(?:checkpoint|challenge|authwall|login|uas)(?:\/|$)/i.test(location.pathname)) return 'LinkedIn needs you to sign in or complete a check. Nothing was read.';
    if (challengeShown()) return 'LinkedIn needs a verification check. Nothing was read.';
    const blocking = [...document.querySelectorAll('h1,h2,[role="heading"]')].filter(visible)
      .some(node => /^(?:sign in(?: to linkedin)?|security verification|verify your identity|temporarily restricted)$/i.test(text(node)));
    if (blocking || (pageText && restrictionNotice.test(text(document.querySelector('main') || document.body).slice(0, 5000)))) {
      return 'LinkedIn is showing a sign-in, access or usage restriction. Nothing was read.';
    }
    return '';
  }
  // The page's own address for itself, when it gives one, must be this company too.
  function sameCompany(expected) {
    const named = [...document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')]
      .map(node => companyURL(node.getAttribute('href') || node.getAttribute('content') || '')).filter(Boolean);
    return named.every(u => u.toLowerCase() === expected.toLowerCase());
  }

  // The facts in the About section: "Industry" -> "Truck Transportation"
  // (the first line under each heading; "Company size" has a second line
  // with members on LinkedIn, which is left out).
  function facts(root) {
    const out = {}, offered = suggested(root, [...root.querySelectorAll('dl, p')].filter(n => n.tagName === 'DL' || aboutLabels.has(text(n).toLowerCase())));
    for (const list of root.querySelectorAll('dl')) {
      if (offered(list)) continue; // another company's, LinkedIn suggests it
      let label = '';
      for (const el of list.children) {
        if (el.tagName === 'DT') label = text(el).toLowerCase();
        else if (el.tagName === 'DD' && label && !(label in out) && visible(el)) out[label] = text(el);
      }
    }
    // LinkedIn's newer About page (companion 1.25.2) has no list: each fact is a label paragraph ("Industry") with its
    // value in the first paragraph of the part right after the label's own ("Truck Transportation"; under "Company
    // size", "51-200 employees", never the members link after it). Only in the page's own column, never the side one.
    for (const label of root.querySelectorAll('p')) {
      const key = text(label).toLowerCase();
      if (!aboutLabels.has(key) || key in out || !visible(label) || label.closest(aside) || offered(label)) continue;
      let part = label;
      for (let up = 0; up < 3 && part.parentElement && part.parentElement !== root && !part.nextElementSibling; up++) part = part.parentElement;
      const value = [...(part.nextElementSibling?.querySelectorAll('p') || [])].find(visible);
      if (value && text(value)) out[key] = text(value);
    }
    return out;
  }
  const aboutLabels = new Set(['industry', 'industries', 'company size', 'website', 'headquarters']);
  const aside = 'aside, nav, header, [role="complementary"], [role="navigation"]';
  // The company's name: the page's heading, or (newer layout, 1.25.2) the heading of the page's top card.
  function nameHeading(main) {
    return [...main.querySelectorAll('h1')].find(visible) ||
      [...main.querySelectorAll('[componentkey^="pages.topCard"] h2')].find(node => visible(node) && !node.closest(aside));
  }
  // The overview: a section headed "Overview", or (newer layout) the first paragraph of the part after that heading.
  function overviewText(main) {
    const section = [...main.querySelectorAll('section')].find(s => /^overview$/i.test(text(s.querySelector('h2'))));
    if (section) return text(section.querySelector('p'));
    const heading = [...main.querySelectorAll('h2')].find(node => /^overview$/i.test(text(node)) && visible(node) && !node.closest(aside));
    let part = heading;
    for (let up = 0; up < 3 && part?.parentElement && !part.nextElementSibling; up++) part = part.parentElement;
    return text([...(part?.nextElementSibling?.querySelectorAll('p') || [])].find(visible));
  }

  // The facts by recipe: each label LinkedIn shows (Industry...) and the first value its recipe finds after it.
  // Of two such lists (another company's facts in a column of their own), those nearest near: the company's name, or its overview.
  function aboutFacts(main, near) {
    if (!recipes()) return facts(main);
    const out = {}, pairs = globalThis.HyplugFind.pairs(main, 'about.facts', near), offered = suggested(main, pairs.map(p => p.value));
    for (const {label, value} of pairs) {
      if (aboutLabels.has(label) && !offered(value) && !(label in out) && text(value)) out[label] = text(value);
    }
    return out;
  }

  function readAbout(expectedURL) {
    const main = document.querySelector('main') || document.body;
    const heading = recipes() ? globalThis.HyplugFind.first(main, 'about.name') : nameHeading(main);
    const overview = recipes() ? globalThis.HyplugFind.first(main, 'about.overview') : null;
    const known = aboutFacts(main, heading || overview);
    const problem = issue(!Object.keys(known).length);
    if (problem) return {blocked: problem};
    // Another company (or a renamed page) is never read as this one; LinkedIn's
    // addresses ignore case, so neither does the comparison.
    if (companyURL(location.href).toLowerCase() !== expectedURL.toLowerCase() || !/^\/company\/[^/]+\/about\/?$/.test(location.pathname) ||
        !sameCompany(expectedURL)) return {failed: true};
    if (!heading || !Object.keys(known).length) return {loading: true};
    const about = recipes() ? text(overview) : overviewText(main);
    const clip = (v, n) => compact(v).slice(0, n);
    // The page's own title naming the same company: said, for a name unlike its address (readchecks.js).
    const name = text(heading), titled = !!name && compact(document.title).toLowerCase().includes(name.toLowerCase());
    return {
      name: clip(name, 200), ...(titled ? {titled} : {}),
      industry: clip(known.industry || known.industries, 200),
      size: clip(known['company size'], 100),
      website: clip(known.website, 300),
      headquarters: clip(known.headquarters, 200),
      about: clip(about, 4000),
    };
  }

  // The visible text of root outside the given cards.
  function pageWords(root, cards) {
    if (!root) return '';
    const parts = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (visible(node.parentElement) && !cards.some(card => card.contains(node))) parts.push(node.nodeValue);
    }
    return compact(parts.join(' '));
  }

  // A companies search (Find HR for a lead): the result cards, each with the
  // company's own page, its name and the line under it (industry, place).
  // Links to anything but a company page (a school, a showcase, a person)
  // are left out, and a company shown twice is listed once. Only cards in the
  // search results themselves count, never another list on the page (the
  // side rail's suggestions).
  function readSearch(expectedName) {
    if (location.origin !== 'https://www.linkedin.com') return {failed: true};
    const main = document.querySelector('main');
    const primary = one(main, 'company.primary');
    const scope = primary || main;
    // Any list counts only inside the results region (the side rail is outside it), as the people search reads.
    const selector = css('company.card') + (primary ? ', ' + css('company.cardNested') : '');
    const found = scope ? [...scope.querySelectorAll(selector)].filter(n => visible(n) && !n.parentElement?.closest(selector)) : [];
    const offered = found.length ? suggested(scope, found) : null, cards = found.filter(n => !offered(n)); // under "People also viewed" (1.27.0): no result
    const problem = issue(!cards.length);
    if (problem) return {blocked: problem};
    const keywords = new URLSearchParams(location.search).get('keywords');
    // The companies search, or (LinkedIn sending it there, 1.18.2) its All results for the same words.
    if (!/^\/search\/results\/(?:companies|all)\/?$/.test(location.pathname) || compact(keywords).toLowerCase() !== compact(expectedName).toLowerCase()) {
      return {failed: true};
    }
    if (!scope) return {loading: true};
    // LinkedIn saying it found nothing for this name, or that it shows
    // results for another (a spelling it corrected), means no company of this
    // name, whatever cards it shows instead. Only the page's own words count,
    // not what a card says of its company.
    if (/\b(?:no results found|no results|0 results|showing results for)\b/i.test(pageWords(main, cards))) return {companies: [], empty: true};
    const companies = [], seen = new Set();
    // No card LinkedIn's known layouts draw (it redraws its search now and then, 1.18.2): the
    // results' own company links, each its name and the line of its own result under it; never
    // the side rail's. On All results (posts and people too) only a company named as searched.
    if (!cards.length) {
      const all = /\/all\/?$/.test(location.pathname), wanted = compact(expectedName).toLowerCase();
      for (const a of scope.querySelectorAll('a[href*="/company/"]')) {
        if (!visible(a) || a.closest(css('company.notResults'))) continue;
        const url = companyURL(a.href);
        const name = compact(String(a.innerText || '').split('\n').find(l => compact(l)) || a.getAttribute('aria-label')).slice(0, 200);
        if (!url || !name || seen.has(url.toLowerCase())) continue;
        if (all && !name.toLowerCase().includes(wanted)) continue;
        const card = a.closest('li, [role="listitem"]');
        const lines = card ? String(card.innerText || '').split('\n').map(compact).filter(l => l && l !== name) : [];
        seen.add(url.toLowerCase());
        companies.push({url, name, subtitle: (lines[0] || '').slice(0, 300)});
        if (companies.length >= 10) break;
      }
      if (companies.length) return {companies, empty: false};
    }
    for (const card of cards) {
      const legacy = one(card, 'company.cardName');
      const paragraphs = [...card.querySelectorAll('p')].filter(visible);
      const link = legacy || paragraphs[0]?.querySelector('a[href]') || paragraphs[0]?.closest('a[href]');
      const url = companyURL(link?.href || '');
      const name = compact(legacy ? text(legacy) : text(paragraphs[0])).slice(0, 200);
      const subtitle = compact(legacy ? text(one(card, 'company.cardSubtitle')) : text(paragraphs[1])).slice(0, 300);
      if (!url || !name || seen.has(url.toLowerCase())) continue;
      seen.add(url.toLowerCase());
      companies.push({url, name, subtitle});
      if (companies.length >= 10) break;
    }
    // Cards that show no company yet may still be drawing: wait (the worker
    // says, if it stays so, that LinkedIn showed no company page).
    if (!companies.length) return {loading: true, cards: cards.length};
    return {companies, empty: false};
  }

  globalThis.HiringplugCompany = {readAbout, readSearch};
})();

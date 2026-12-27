/*
 * A company's LinkedIn pages read in a background tab (moved out of worker.js
 * in 1.26.0; loaded by it with importScripts, so it shares its globals:
 * withTab and injectCompany from readtab.js, safeError, companyRe,
 * companyOfTab): a companies search's results (Find HR for a lead whose
 * company is not in HyPlug yet) and a company's About page (a new company).
 */
// A company's own LinkedIn page, as https://www.linkedin.com/company/<slug>/ (or '').
function companyPage(value) {
  try {
    const u = new URL(value);
    const match = u.pathname.match(/^\/company\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    const page = u.origin === 'https://www.linkedin.com' && !u.username && !u.password && match ? u.origin + '/company/' + match[1] + '/' : '';
    return companyRe.test(page) ? page : '';
  } catch { return ''; }
}

// The companies a LinkedIn companies search shows for a name (Find HR for a
// lead whose company is not in HyPlug yet): up to five, each with its page.
async function companySearch(op, args) {
  if (typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200) throw safeError('Start the search from HyPlug.');
  const name = args.name.replace(/\s+/g, ' ').trim();
  const url = new URL('https://www.linkedin.com/search/results/companies/');
  url.searchParams.set('keywords', name);
  url.searchParams.set('origin', 'SWITCH_SEARCH_VERTICAL');
  op.asked = {company: name};
  op.second = {read: 'company_search', args: {name}}; // the second way of reading it (secondway.js)
  const value = await withTab(op, url.href, tabId => injectCompany(tabId, n => {
    try { return globalThis.HiringplugCompany.readSearch(n); } catch { return {failed: true}; }
  }, [name], 'The LinkedIn results could not be read.'), undefined,
  last => (last?.cards ? 'LinkedIn showed no company page for this name. Paste its LinkedIn page instead.' : 'LinkedIn did not finish loading. Check again.'));
  const clip = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const companies = [], seen = new Set();
  for (const c of Array.isArray(value.companies) ? value.companies.slice(0, 20) : []) {
    const page = c && typeof c.url === 'string' ? companyPage(c.url) : '';
    const title = clip(c?.name, 200);
    if (!page || !title || seen.has(page.toLowerCase())) continue;
    seen.add(page.toLowerCase());
    companies.push({url: page, name: title, subtitle: clip(c.subtitle, 300)});
    if (companies.length >= 5) break;
  }
  return {companies};
}

// The company a read of its own pages asks for, by its page's name (hyphens as spaces, no digits): kept as
// {{company}} in a page sample (1.26.0), so a fix is never made of another company's name.
function companyAsked(url) {
  let slug = '';
  try { slug = decodeURIComponent(/\/company\/([^/]+)\//.exec(url)?.[1] || '').replace(/[-_]+/g, ' ').replace(/\d+/g, '').replace(/\s+/g, ' ').trim(); } catch { /* none */ }
  return slug.length >= 4 ? {company: slug} : undefined;
}

// What a company's About page says of it, for a new company in HyPlug.
async function companyAbout(op, args) {
  if (!companyRe.test(args.company_url || '')) throw safeError("Enter the company's LinkedIn page (linkedin.com/company/…) first.");
  op.asked = companyAsked(args.company_url);
  op.second = {read: 'company_about', args: {url: args.company_url}};
  const value = await withTab(op, args.company_url + 'about/', tabId => injectCompany(tabId, u => {
    try { return globalThis.HiringplugCompany.readAbout(u); } catch { return {failed: true}; }
  }, [op.second.args.url = companyOfTab(tabId, args.company_url)], 'The LinkedIn company page could not be read.'));
  const text = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const name = text(value.name, 200);
  if (!name) throw safeError('LinkedIn showed no name for this company.');
  return {
    company_url: args.company_url, name, industry: text(value.industry, 200), size: text(value.size, 100),
    website: /^https?:\/\/\S+$|^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(text(value.website, 300)) ? text(value.website, 300) : '',
    headquarters: text(value.headquarters, 200), about: text(value.about, 4000),
  };
}

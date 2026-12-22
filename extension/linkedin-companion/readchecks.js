/*
 * Whether what a read gave looks right (1.26.0; loaded by worker.js): not
 * only that it gave something. A healed place can find the wrong thing as
 * surely as LinkedIn's change can: a company named "Overview", a person
 * whose name is a link to their profile, a job titled "About the job".
 *
 * - right(read, value): '' when it looks right, else why not (for HyPlug,
 *   never with the value itself). readtab.js: a read that relied on HyPlug's
 *   fixes or a generic recipe and is not right counts as failed and gives
 *   nothing; one that used only the companion's own is kept, counted as
 *   doubted, with a page sample, so HyPlug hears of it.
 * - Reads checked: company_about, people_search, profile, company_search,
 *   job_ad, job_search, experience. Any other read is taken as right.
 */
(() => {
  const words = v => String(v ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lower = v => words(v).join(' ').toLowerCase();
  const linkedins = w => globalThis.HyplugWords.linkedins(w);
  // A name: some words, at least one not LinkedIn's own ("Overview", "About", "Show all" name no one).
  const aName = (v, most) => { const w = words(v); return w.length >= 1 && w.length <= most && w.some(x => !linkedins(x)); };
  // A person's: 1 to 6 words, or up to 10 with none of LinkedIn's own among them ("Wan Nur Aisyah binti Wan Ahmad Kamal"
  // is a name, "Dana Lim HR Manager at Bluewater Logistics" a card's words).
  const personal = v => { const w = words(v); return w.length >= 1 && (w.length <= 6 || (w.length <= 10 && !w.some(x => linkedins(x)))); };
  const URLISH = /https?:\/\/|www\.|linkedin\.com\//i;
  const WEBSITE = /^https?:\/\/\S+$|^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i;
  const DATE = /^(?:(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?)?$/;
  const list = v => (Array.isArray(v) ? v : []);
  const notAbout = title => (!words(title).length ? 'a job with no title' : lower(title) === 'about the job' ? 'a job titled "About the job"' : '');

  const CHECKS = {
    company_about(v) {
      if (!aName(v?.name, 16)) return 'the company name is not a name';
      if (v.size && !/\d.*employees?/i.test(v.size)) return 'the company size is not a number of employees';
      if (v.website && !WEBSITE.test(String(v.website).trim())) return 'the website is not a web address';
      return '';
    },
    people_search(v) {
      const urls = new Set();
      for (const p of list(v?.people)) {
        if (!p || !personal(p.name) || URLISH.test(p.name)) return 'a name is not a name';
        if (p.title && lower(p.title) === lower(p.name)) return 'a title is the name';
        if (urls.has(p.url)) return 'a profile shown twice';
        urls.add(p.url);
      }
      return '';
    },
    profile: v => (aName(v?.name, 10) && personal(v.name) ? '' : 'the name is not a name'),
    company_search(v) {
      for (const c of list(v?.companies)) {
        if (!words(c?.name).length) return 'a company with no name';
        if (c.subtitle && lower(c.subtitle) === lower(c.name)) return "a company's line is its name";
      }
      return '';
    },
    job_ad: v => notAbout(v?.role ?? v?.title),
    job_search(v) {
      for (const j of list(v?.jobs)) { const why = notAbout(j?.role ?? j?.title); if (why) return why; }
      return '';
    },
    experience(v) {
      const dates = [v?.joined, v?.left, ...list(v?.roles).map(r => r?.since)].filter(d => d !== undefined && d !== null);
      return dates.every(d => typeof d === 'string' && DATE.test(d)) ? '' : 'a date is not a date';
    },
  };

  /** '' when a read's value looks right, else why not. */
  function right(read, value) {
    const check = CHECKS[read];
    if (!check || !value || typeof value !== 'object') return '';
    try { return check(value) || ''; } catch { return 'the value could not be checked'; }
  }

  globalThis.hyplugReadChecks = {right, READS: Object.keys(CHECKS)};
})();

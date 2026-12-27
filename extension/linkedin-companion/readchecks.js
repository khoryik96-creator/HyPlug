/*
 * Whether what a read gave looks right (1.26.0; loaded by worker.js): not
 * only that it gave something. A healed place can find the wrong thing as
 * surely as LinkedIn's change can: a company named "Overview", a person
 * whose name is a link to their profile, a job titled "About the job".
 *
 * - right(read, value, asked, unsure): '' when it looks right, else why not
 *   (for HyPlug, never with the value itself). asked: what HyPlug asked the
 *   read for ({company}); unsure: the places found only by a generic recipe
 *   or a fix still being tried. An About page's name found so must go with
 *   the company asked for (another's may stand first on the page).
 *   readtab.js: a read that relied on HyPlug's fixes or a generic recipe and
 *   is not right counts as failed and gives nothing; one that used only the
 *   companion's own is kept, counted as doubted, with a page sample, so
 *   HyPlug hears of it.
 * - Reads checked: company_people, company_about, people_search, profile, company_search,
 *   job_ad, job_search, experience. Any other read is taken as right.
 */
(() => {
  const words = v => String(v ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lower = v => words(v).join(' ').toLowerCase();
  const linkedins = w => globalThis.HyplugWords.linkedins(w);
  // A company's name: within LinkedIn's own limit for one (100 characters, however many words), at least one word not
  // LinkedIn's own ("Overview", "About", "Show all" name no one).
  const aName = v => words(v).join(' ').length <= 100 && words(v).some(x => !linkedins(x));
  // A word of LinkedIn's that is never part of a person's name: not an initial ("Mohd A. Rahman"), a month or a word
  // people are called by too ("May Lim", "Rahul More", "Nur An Nisa").
  const {MONTHS, NAMELIKE} = globalThis.HyplugWords;
  const CALLED = new Set([...MONTHS, ...NAMELIKE, 'an', 'my']);
  const core = w => w.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const theirs = w => linkedins(w) && !/^\p{L}$/u.test(core(w)) && !CALLED.has(core(w));
  // A person's: 1 to 6 words, or up to 10 with none of LinkedIn's own among them ("Wan Nur Aisyah binti Wan Ahmad Kamal"
  // is a name, "Dana Lim HR Manager at Bluewater Logistics" a card's words), and never a button's ("View profile",
  // "Connect"). A dash or bar on its own is no word; what people add after one, a comma or a bracket ("Dana Lim Mei
  // Ling - HR Manager, Contoh Logistik") is theirs to add.
  const spelled = v => words(v).filter(x => /[\p{L}\p{N}]/u.test(x));
  const own = v => spelled(String(v ?? '').split(/\s[-\u2013\u2014|]\s|[,(]/)[0]);
  const called = w => w.some(x => !linkedins(x)) || (w.length >= 2 && !w.some(theirs)); // "June May" is someone's name
  const personal = v => {
    const w = spelled(v), o = own(v);
    if (!called(w)) return false;
    if (w.length <= 6 || (w.length <= 10 && !w.some(theirs))) return true;
    return o.length >= 1 && o.length <= 10 && w.length <= Math.max(14, o.length + 8) && !o.some(theirs);
  };
  // The same word of LinkedIn's in every person's name ("View Dana Lim's profile", "View Arif Rahman's profile") is the
  // page's, not theirs.
  const pages = people => people.length >= 2 && own(people[0]?.name).some(w => theirs(w) && people.every(p => own(p?.name).some(x => core(x) === core(w))));
  // Words a company's name or address may add or leave out: they never tell one company from another.
  const PLAIN = new Set(['the', 'sdn', 'bhd', 'berhad', 'ltd', 'limited', 'inc', 'plc', 'pte', 'llc', 'corp', 'co', 'pt', 'group', 'official', 'company', 'malaysia']);
  const parts = v => String(v ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  /**
   * Whether a company's name goes with the address asked for ("contoh logistik"): its first telling word is in the name,
   * or one is the other written together ("gxbank", "GX Bank") or by its first letters ("tnb").
   */
  function names(name, asked) {
    const want = parts(asked), has = parts(name);
    const first = want.find(w => !PLAIN.has(w)) || want[0];
    if (!first || !has.length) return true;
    const run = has.join(''), telling = has.filter(w => !PLAIN.has(w));
    return has.includes(first) || (first.length >= 4 && run.includes(first)) || (telling.join('').length >= 4 && want.join('').startsWith(telling.join(''))) ||
      (first.length >= 2 && [has, telling].some(l => l.map(w => w[0]).join('').startsWith(first)));
  }
  const URLISH = /https?:\/\/|www\.|linkedin\.com\//i;
  const WEBSITE = /^https?:\/\/\S+$|^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i;
  const DATE = /^(?:(?:19|20)\d{2}(?:-(?:0[1-9]|1[0-2]))?)?$/;
  const list = v => (Array.isArray(v) ? v : []);
  // A name LinkedIn wrote twice, once for the eye and once for a screen reader ("Dana Lim Dana Lim"), or with the words it
  // tells a screen reader ("View Dana Lim's profile"). Two words at least: "Farah Farah" may be her name.
  const twice = v => {
    const w = words(v).map(x => x.toLowerCase()), half = w.length / 2;
    return half >= 2 && w.slice(0, half).join(' ') === w.slice(half).join(' ') || /\bview .{1,120}['\u2019]s? (?:profile|page)\b/i.test(String(v ?? ''));
  };
  const TWICE = 'a name written twice';
  const notAbout = title => (!words(title).length ? 'a job with no title' : lower(title) === 'about the job' ? 'a job titled "About the job"' : '');

  const CHECKS = {
    company_people: v => (twice(v?.company_name) ? TWICE : ''),
    company_about(v, asked, unsure) {
      if (twice(v?.name)) return TWICE;
      if (!aName(v?.name)) return 'the company name is not a name';
      if (unsure.includes('about.name') && asked?.company && v.titled !== true && !names(v.name, asked.company)) return 'the company name is not the one asked for';
      if (v.size && !/\d.*employees?/i.test(v.size)) return 'the company size is not a number of employees';
      if (v.website && !WEBSITE.test(String(v.website).trim())) return 'the website is not a web address';
      return '';
    },
    people_search(v) {
      const urls = new Set(), people = list(v?.people);
      if (v?.partial === true) return 'more people on the page than were read';
      // One odd name among many is that person's own way of writing it; more of them is the wrong thing read.
      if (people.filter(p => !p || !personal(p.name) || URLISH.test(p.name)).length > Math.floor(people.length / 5) || pages(people)) return 'a name is not a name';
      if (people.some(p => twice(p?.name))) return TWICE;
      for (const p of people) {
        if (!p) continue;
        if (p.title && lower(p.title) === lower(p.name)) return 'a title is the name';
        if (urls.has(p.url)) return 'a profile shown twice';
        urls.add(p.url);
      }
      return '';
    },
    profile: v => (twice(v?.name) ? TWICE : /\b(?:he|she|they)\s*\/\s*\w+\)?\s*$/i.test(String(v?.name ?? '')) ? 'the name has their pronouns' : personal(v?.name) ? '' : 'the name is not a name'),
    company_search(v) {
      for (const c of list(v?.companies)) {
        if (!words(c?.name).length) return 'a company with no name';
        if (twice(c.name)) return TWICE;
        if (c.subtitle && lower(c.subtitle) === lower(c.name)) return "a company's line is its name";
      }
      return '';
    },
    job_ad: v => (twice(v?.role ?? v?.title) || twice(v?.company) ? TWICE : notAbout(v?.role ?? v?.title)),
    job_search(v) {
      for (const j of list(v?.jobs)) { const why = twice(j?.role ?? j?.title) || twice(j?.company) ? TWICE : notAbout(j?.role ?? j?.title); if (why) return why; }
      return '';
    },
    experience(v) {
      const dates = [v?.joined, v?.left, ...list(v?.roles).map(r => r?.since)].filter(d => d !== undefined && d !== null);
      return dates.every(d => typeof d === 'string' && DATE.test(d)) ? '' : 'a date is not a date';
    },
  };

  /** '' when a read's value looks right, else why not (asked, unsure: see above). */
  function right(read, value, asked = null, unsure = []) {
    const check = CHECKS[read];
    if (!check || !value || typeof value !== 'object') return '';
    try { return check(value, asked, unsure) || ''; } catch { return 'the value could not be checked'; }
  }

  globalThis.hyplugReadChecks = {right, READS: Object.keys(CHECKS)};
})();

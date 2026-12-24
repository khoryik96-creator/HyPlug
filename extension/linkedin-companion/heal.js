/*
 * The page locations the companion uses, healed (1.26.0; loaded by worker.js
 * after linkedinfind.js and before pagelocations.js).
 *
 * - effective(saved, local): the table from HyPlug's last answer (kept by
 *   pagelocations.js, its heal block checked by HyplugFind.validHeal): the
 *   companion's own places and recipes; HyPlug's newer file (find) only when
 *   heal.fileVersion is above the companion's (as its developer wrote it,
 *   heal.find when HyPlug's answer has fixes in its find; a pinned place
 *   only from there or from a find of version FILE_MAX or below); then
 *   each fix HyPlug applied (fixed), unless its place is pinned or unknown,
 *   it was made for another value (base) than the one used here without it
 *   (the companion's own, or the newer file's), or it made a read fall back
 *   here in the last 24 hours (suspended); then a trial, while it runs and
 *   was not dropped, with the applied fix kept under it (under: tried when
 *   the trial finds nothing right). With no heal block: the newer file over the
 *   companion's own, as before 1.26.0, a pinned place only from a
 *   developer's file.
 * - stamp: which table, by what it holds ('builtin': the companion's own).
 * - Kept in storage.local: hyplugHealLocal ({suspended: {fix: until},
 *   dropped: {trial: until}, streak: {trial: n}, trialReads: {trial: {n,
 *   first}}, baselineAt: {read: ms}, rescuedAt: {read: day}, doubtedAt:
 *   {read: day}}) and hyplugFindTable (the table, for a tab's own scripts).
 * - outcome(): how a read went for each fix it used (worked, failed, or fell
 *   back: wrong with the fix, right with the companion's own), counted for
 *   HyPlug; a page that did not need a fix says nothing of it (LinkedIn
 *   often changes a page for some people first); a trial that fails 3 reads
 *   in a row is dropped here for 6 hours (told once as dropped); HyPlug
 *   hears of a trial after 5 of its reads or 10 minutes.
 */
(() => {
  const LOCAL = 'hyplugHealLocal';
  const HOUR = 3600 * 1000, DAY = 24 * HOUR;
  const MS = {suspend: DAY, drop: 6 * HOUR, baseline: 6 * HOUR, trialTell: 10 * 60 * 1000};
  const STREAK = 3, TRIAL_TELL = 5;
  const empty = () => ({suspended: {}, dropped: {}, streak: {}, trialReads: {}, baselineAt: {}, rescuedAt: {}, doubtedAt: {}});
  const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
  let local = empty();
  const loaded = chrome.storage.local.get(LOCAL).then(got => {
    const kept = got?.[LOCAL];
    if (plain(kept)) for (const k of Object.keys(local)) if (plain(kept[k])) local[k] = kept[k];
  }).catch(() => undefined);
  const save = () => chrome.storage.local.set({[LOCAL]: local}).catch(() => undefined);

  // Values compared as data: the same keys and values, in any key order.
  function same(a, b) {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
    if (!plain(a) || !plain(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => Object.hasOwn(b, k) && same(a[k], b[k]));
  }
  /** The companion's own value for a place, as a fix's base names it: {recipes} for a place read by recipe, else {selectors}. */
  function ownValue(key) {
    const recipes = globalThis.HyplugPlaces?.RECIPES?.[key];
    if (recipes) return {recipes};
    const selectors = globalThis.HyplugFind.DEFAULTS[key];
    return selectors ? {selectors} : null;
  }
  const hash = text => { // FNV-1a, for the stamp
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  };

  /** A trial's fixes: its own id and every entry's. */
  const trialFixes = trial => new Set([trial?.id, ...(trial?.fixed || []).map(e => e.fix)].filter(Boolean));
  const running = (trial, state, now) => !!trial && Date.parse(trial.until) > now && !((state.dropped[trial.id] || 0) > now);

  /** Whether a read used (took.fixes, linkedinfind.js take) a fix HyPlug has not applied: one it is only trying, or took back meanwhile. */
  function tried(took, saved) {
    const applied = new Set((saved?.heal?.fixed || []).map(e => e.fix));
    return Object.entries(took?.fixes || {}).some(([fix, how]) => how === 'used' && !applied.has(fix));
  }

  /** The table to use now ({find, served, stamp}): see above. */
  function effective(saved, state = local, now = Date.now()) {
    const F = globalThis.HyplugFind;
    const heal = saved?.heal;
    if (!heal) {
      const find = F.merged(saved ? {version: saved.version, find: saved.find} : null);
      return {find, served: {}, stamp: same(find, {...F.DEFAULTS}) ? 'builtin' : 'h' + hash(JSON.stringify(find))};
    }
    // The file as its developer wrote it (heal.find): the fixes are made for its values, and only it may move a pinned
    // place. A find with HyPlug's applied fixes in it (its version over FILE_MAX) never does.
    const made = !heal.find && Number(saved.version) > F.FILE_MAX;
    const given = Object.fromEntries(Object.entries(heal.find || saved.find || {}).filter(([key]) => !made || !F.PINNED.includes(key)));
    const find = heal.fileVersion > F.VERSION ? F.merged({version: heal.fileVersion, find: given}, true) : {...F.DEFAULTS};
    const served = {};
    // The place's value here without the fix, as its base names it.
    const inUse = key => (Object.hasOwn(F.DEFAULTS, key) ? {selectors: find[key]} : ownValue(key));
    const take = (entry, tier) => {
      if (F.PINNED.includes(entry.key) || !same(entry.base, inUse(entry.key)) || (state.suspended[entry.fix] || 0) > now) return;
      const before = served[entry.key];
      if (before?.tier === tier) return; // the first for a place
      served[entry.key] = {fix: entry.fix, tier, value: entry.value, ...(before ? {under: before} : {})};
    };
    for (const entry of heal.fixed || []) take(entry, 'fixed');
    if (running(heal.trial, state, now)) for (const entry of heal.trial.fixed) take(entry, 'trial');
    const builtin = same(find, {...F.DEFAULTS}) && !Object.keys(served).length;
    return {find, served, stamp: builtin ? 'builtin' : 'h' + hash(JSON.stringify({find, served}))};
  }

  let stored = '';
  /** The table to use from HyPlug's last answer, kept for a LinkedIn tab's own scripts too when it changed. */
  async function table(saved) {
    await loaded;
    const t = effective(saved);
    if (t.stamp !== stored) {
      stored = t.stamp;
      await chrome.storage.local.set({[globalThis.HyplugFind.TABLE]: t}).catch(() => undefined);
    }
    return t;
  }

  const day = now => new Date(now).toISOString().slice(0, 10);
  /**
   * Whether a read's page sample of this kind is wanted now: a rescued or doubted one at most once a day for the read,
   * a worked one (HyPlug's baseline asks for the read) at most once in 6 hours. Taking it is noted.
   */
  async function wants(read, kind, saved, now = Date.now()) {
    await loaded;
    if (kind === 'rescued' || kind === 'doubted') {
      const at = kind === 'rescued' ? local.rescuedAt : local.doubtedAt;
      if (at[read] === day(now)) return false;
      at[read] = day(now);
    } else if (kind === 'worked') {
      if (!saved?.heal?.baseline?.includes(read) || now - (local.baselineAt[read] || 0) < MS.baseline) return false;
      local.baselineAt[read] = now;
    }
    await save();
    return true;
  }

  /**
   * Counts how a read went for each fix it used (took.fixes, linkedinfind.js take): result 'worked', 'failed',
   * 'doubted' (a value that did not look right: failed for the fixes it was read with, no others) or 'fellBack' (the read worked once the companion's own were used: the fixes it used are suspended here for 24 hours).
   * A read that worked where a fix found nothing right at any place (the companion's own did) did not need it: it says
   * nothing of the fix, for or against. Returns {tell}: HyPlug should hear of its trial now.
   */
  async function outcome(counts, took, read, result, saved, now = Date.now()) {
    await loaded;
    const fixes = plain(took?.fixes) ? took.fixes : {};
    const ids = Object.keys(fixes).filter(f => /^cfx_[0-9a-hjkmnp-tv-z]{26}$/.test(f) && (fixes[f] === 'used' || result === 'failed'));
    if (!ids.length) return {tell: false};
    counts.fixes ||= {};
    for (const fix of ids) {
      const f = counts.fixes[fix] || (counts.fixes[fix] = {reads: {}});
      const c = f.reads[read] || (f.reads[read] = {worked: 0, failed: 0, fellBack: 0});
      const as = result === 'doubted' ? 'failed' : result;
      c[as] = Math.min(c[as] + 1, 100000);
      if (result === 'fellBack') local.suspended[fix] = now + MS.suspend;
    }
    let tell = false;
    const trial = saved?.heal?.trial;
    const mine = trialFixes(trial);
    if (running(trial, local, now) && ids.some(f => mine.has(f))) {
      const seen = local.trialReads[trial.id] || (local.trialReads[trial.id] = {n: 0, first: now});
      seen.n++;
      tell = seen.n >= TRIAL_TELL || now - seen.first >= MS.trialTell;
      if (tell) delete local.trialReads[trial.id];
      if (result === 'worked') local.streak[trial.id] = 0;
      else if ((local.streak[trial.id] = (local.streak[trial.id] || 0) + 1) >= STREAK) {
        local.dropped[trial.id] = now + MS.drop;
        delete local.streak[trial.id];
        const f = counts.fixes[trial.id] || (counts.fixes[trial.id] = {reads: {}});
        f.dropped = true;
        tell = true;
      }
    }
    for (const [map, keep] of [[local.suspended, now], [local.dropped, now]]) for (const k of Object.keys(map)) if (map[k] <= keep) delete map[k];
    await save();
    return {tell};
  }

  globalThis.hyplugHeal = {effective, table, wants, outcome, tried, ownValue, same, LOCAL, MS, local: () => local, loaded};
})();

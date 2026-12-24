/*
 * A LinkedIn read in a background tab (moved out of worker.js in 1.26.0;
 * loaded by it with importScripts, so it shares its globals: owned, viewed,
 * ready, persist, group, ownedTab, closeOwned, pause, safeError).
 *
 * - injectReader: puts a reader into a tab once per page, after the page
 *   locations and what checks them (READER_FILES: LinkedIn's words, the
 *   places, findcheck.js, findrecipe.js, linkedinfind.js), gives it the table
 *   to use (pagelocations.js), then runs the read.
 * - withTab: opens the page in a tab of ours and polls the read until it
 *   answers. Each read is counted for HyPlug (pagelocations.js). At each poll
 *   (1.26.0) the tab says how that poll found its places (HyplugFind.take;
 *   the last one stands, so a page still drawing is never held against a
 *   fix), a value found by a generic recipe is taken once 3 polls in a row
 *   give the same (steady: LinkedIn may not have drawn yet what the
 *   companion's own recipe looks for), and the value is checked
 *   (readchecks.js): a read that relied on HyPlug's fixes or a generic
 *   recipe and is not right counts as failed and gives nothing; one that
 *   used only the companion's own and is not right is kept, counted as
 *   doubted. A read that failed while it used HyPlug's fixes is read again
 *   with the companion's own (pagefallback.js): if that works, it counts as
 *   worked (doubted when it does not look right) and the fixes as fallen
 *   back from.
 * - op.second (1.27.0): what the second way of reading (secondway.js) is
 *   asked for this page, {read, args}: its answer is taken when the readers
 *   gave none after a fair wait, and an answer of theirs is held against it.
 */
const READER_FILES = ['linkedinwords.js', 'linkedinplaces.js', 'findcheck.js', 'findrecipe.js', 'linkedinfind.js'];
const NOT_RIGHT = 'LinkedIn showed this page in a way the companion could not read for sure. Nothing was saved; check again.';

// A script that could not be run in the tab (LinkedIn redrawing or moving the page meanwhile): read again (withTab).
function redrawnError(message) { const e = safeError(message); e.redrawn = true; return e; }

/**
 * Puts a LinkedIn reader into a tab once per page (it stays until the page changes), after FIND (linkedinfind.js,
 * where things are on the page; 1.187.0, with its recipes and checks since 1.26.0), gives it the page locations to use
 * (HyPlug's newer ones and fixes, pagelocations.js), then runs the read.
 */
async function injectReader(tabId, file, present, func, args, message) {
  try {
    const [there] = await chrome.scripting.executeScript({target: {tabId}, func: present});
    if (!there?.result) {
      await globalThis.hyplugPageLocations.sync();
      await chrome.scripting.executeScript({target: {tabId}, files: [...READER_FILES, ...[file].flat()]});
    }
    await globalThis.hyplugPageLocations.give(tabId, !there?.result);
    const [read] = await chrome.scripting.executeScript({target: {tabId}, func, args});
    return read?.result;
  } catch { throw redrawnError(message); }
}

async function inject(tabId, func, args, message) {
  return injectReader(tabId, 'reader.js', () => !!globalThis.SourcerReader && !!globalThis.HyplugFind, func, args, message);
}

// HyPlug's company reader (company.js) once per page, then the read.
async function injectCompany(tabId, func, args, message) {
  return injectReader(tabId, 'company.js', () => !!globalThis.HiringplugCompany && !!globalThis.HyplugFind, func, args, message);
}

const NOTHING_TAKEN = Object.freeze({fixes: {}, rescued: false, served: false, unsure: []});
/**
 * How the read in a tab found its places since it was last asked (HyplugFind.take): {fixes, rescued, served, unsure},
 * unsure: the places found only by a generic recipe or a fix being tried.
 */
async function takeFind(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({target: {tabId}, func: function takeFind() { return globalThis.HyplugFind?.take?.() || null; }});
    const t = r?.result;
    if (!t || typeof t !== 'object') return NOTHING_TAKEN;
    const fixes = t.fixes && typeof t.fixes === 'object' && !Array.isArray(t.fixes) ? t.fixes : {};
    return {fixes: Object.fromEntries(Object.entries(fixes).filter(([, s]) => s === 'used' || s === 'fellBack').slice(0, 40)),
      rescued: t.rescued === true, served: t.served === true,
      unsure: Object.entries(t.tiers || {}).filter(([, tier]) => tier === 'fallback' || tier === 'trial').map(([key]) => key).slice(0, 60)};
  } catch { return NOTHING_TAKEN; }
}

const RESCUED_READS = 3;
/** Whether a value has now been read the same RESCUED_READS times in a row (a new one for each tab's read). */
function steady() {
  let before = '', same = 0;
  return value => {
    const now = JSON.stringify(value);
    same = now === before ? same + 1 : 1;
    before = now;
    return same >= RESCUED_READS;
  };
}

/** The page's sample for HyPlug, when one of this kind is wanted for the read (failed: always). */
async function sampled(op, tabId, kind, sampleKind) {
  const pages = globalThis.hyplugPageLocations;
  if (sampleKind !== 'failed' && !(await pages.wants(kind, sampleKind))) return null;
  return pages.sampleOf(tabId, op?.asked, sampleKind === 'failed' || sampleKind === 'doubted' ? 'failed' : sampleKind);
}

/**
 * A read that gave a value, checked and counted: the value, or null when it must not be given (it relied on HyPlug's
 * fixes or a generic recipe and does not look right; not counted yet: the caller reads again or counts it failed).
 */
async function checkedRead(op, tabId, kind, value, took, differs = false) {
  const pages = globalThis.hyplugPageLocations;
  const why = globalThis.hyplugReadChecks.right(kind, value, op?.asked, took.unsure);
  if (why && (took.served || took.rescued)) return null;
  const doubt = !!why || differs, sampleKind = doubt ? 'doubted' : took.rescued ? 'rescued' : 'worked';
  // HyPlug checks its next fixes on the pages a read worked on: never one read with a fix it is only trying.
  const sample = !doubt && pages.trying(took) ? null : await sampled(op, tabId, kind, sampleKind);
  await pages.note(kind, true, sample, {took, rescued: took.rescued, doubted: doubt, ...(differs && !why ? {result: 'worked'} : {})});
  return value;
}

/**
 * A failed read that used HyPlug's fixes, read again with the companion's own: its value (counted worked, and the fixes
 * it used fallen back from) or null. Read so, it is checked as any read of the companion's own: one that does not look
 * right is kept, counted doubted, unless a generic recipe found it.
 */
async function fellBack(op, tabId, kind, read, took) {
  if (!took.served || op?.cancelled) return null;
  const settled = steady();
  let again = NOTHING_TAKEN;
  const value = await globalThis.hyplugPageFallback.retry(tabId, async id => {
    const v = await read(id);
    again = await takeFind(id);
    return again.rescued && v && !v.loading && !settled(v) ? {loading: true} : v;
  }, () => !!op?.cancelled);
  if (!value) return null;
  const why = globalThis.hyplugReadChecks.right(kind, value, op?.asked, again.unsure);
  if (why && again.rescued) return null;
  const sample = why ? await sampled(op, tabId, kind, 'doubted') : null;
  await globalThis.hyplugPageLocations.note(kind, true, sample, {took, result: 'fellBack', rescued: again.rescued, doubted: !!why});
  return value;
}

/** Counts a read the second way answered (secondway.js): rescued, with the page's sample; HyPlug's fixes it had, fallen back from. */
async function secondRead(op, tabId, kind, took) {
  const sample = await sampled(op, tabId, kind, 'rescued');
  await globalThis.hyplugPageLocations.note(kind, true, sample, {took, rescued: true, ...(took.served ? {result: 'fellBack'} : {})});
}
/**
 * The answer today's reader gave, held against the second way's (secondway.js settle), checked and counted: the value
 * to give, null when it must not be given (checkedRead), or {neither: true} when the two name different companies, people or ads.
 */
async function agreedRead(op, tabId, kind, spec, value, took, again) {
  // A fix or a generic recipe gave something not right: the companion's own is tried before the second way (fellBack).
  const why = v => globalThis.hyplugReadChecks.right(kind, v, op?.asked, took.unsure);
  if ((took.served || took.rescued) && why(value)) return {value: null};
  const whose = await globalThis.hyplugSecondWay.settle(tabId, kind, spec, value, again, () => !!op?.cancelled, v => !why(v));
  if (whose.by === 'neither') return {neither: true};
  if (whose.by === 'today') return {value: await checkedRead(op, tabId, kind, whose.value, took, whose.differs)};
  await secondRead(op, tabId, kind, took);
  return {value: whose.value};
}

/**
 * A read that relied on HyPlug's fixes and gave nothing where nothing may be so (op.nothing: a profile with no current
 * role): read again with the companion's own, whose find counts as fallen back to, then the second way. None finding any, the page has
 * none: worked, and it says nothing of the fixes (nor is it a page to check the next ones on).
 */
async function nothingRead(op, tabId, kind, value, read, took) {
  const own = await fellBack(op, tabId, kind, async id => { const v = await read(id); return op.nothing(v) ? {loading: true} : v; }, took).catch(() => null);
  if (own) return own;
  const other = op.second ? await globalThis.hyplugSecondWay.rescuer(kind, op.second).after(tabId, value).catch(() => null) : null;
  if (other && !op.cancelled) { await secondRead(op, tabId, kind, took); return other; }
  await globalThis.hyplugPageLocations.note(kind, true, null, {rescued: took.rescued});
  return value;
}

// Opens url in a background tab of ours and polls read until it answers;
// timedOut names what never finished (read's last answer). A read LinkedIn cut short by redrawing the page (the
// script could not run, or the page was not what it read a moment before) is read again, twice at most (1.187.0).
// Each read is counted for HyPlug, worked or failed (pagelocations.js; op.read names it, else its page).
const REDRAWS = 2, SECOND_READS = 14; // SECOND_READS: a page today's reader cannot confirm, waited for by the second way
// Today's reader's value, or null when it gave none (settle asks it again).
const answered = v => (v && !v.loading && !v.failed && typeof v.blocked !== 'string' ? v : null);
async function withTab(op, url, read, prepare, timedOut = () => 'LinkedIn did not finish loading. Check again.', maxReads = 40) {
  await ready;
  const source = op.source;
  const tab = await chrome.tabs.create({url, active: false, ...(source ? {windowId: source.windowId, openerTabId: source.id} : {})});
  owned.set(tab.id, url); (op.tabs ||= new Set()).add(tab.id); await persist();
  if (source) await group(tab.id, source.id);
  const pages = globalThis.hyplugPageLocations, kind = op.read || pages.readOf(url);
  const settled = steady(), second = globalThis.hyplugSecondWay.rescuer(kind, op.second);
  let scrolls = 0, reads = 0, redraws = 0, last, failed = false, neither = false, took = null;
  op.readFailed = false;
  try {
    for (let attempt = 0; attempt < maxReads + 60; attempt++) {
      if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
      const now = await ownedTab(tab.id);
      if (now.status === 'complete') {
        let value;
        try { value = await read(tab.id); } catch (e) {
          if (!e?.redrawn || op.cancelled) throw e;
          if (redraws++ < REDRAWS) { await pause(300); continue; }
          failed = true; throw e;
        }
        last = value;
        if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
        if (typeof value?.blocked === 'string') throw safeError(value.blocked.slice(0, 200));
        if (value?.failed) {
          if (redraws++ < REDRAWS) { await pause(300); continue; }
          // Read by the second way for as long as a page that is loading has before it is asked (secondway.js).
          const other = await second.look(tab.id, value);
          if (other) { await secondRead(op, tab.id, kind, await takeFind(tab.id)); return other; }
          if (++reads < SECOND_READS && !(await second.hopeless(tab.id))) { await pause(500); continue; }
          failed = true; throw safeError('LinkedIn needs you to sign in, or the profile or company could not be confirmed.');
        }
        took = await takeFind(tab.id); // this poll's own
        if (value && !value.loading) {
          if (took.rescued && !settled(value)) {
            if (++reads >= maxReads) break;
            await pause(500); continue;
          }
          // A part of the read that broke (currentRoles) counts it as failed, whatever it gave.
          if (op.readFailed) { await pages.note(kind, false, await sampled(op, tab.id, kind, 'failed'), {took}); return value; }
          if (took.served && op.nothing?.(value)) return await nothingRead(op, tab.id, kind, value, read, took);
          const good = await agreedRead(op, tab.id, kind, op.second, value, took, () => read(tab.id).then(answered, () => null));
          if (op.cancelled) throw safeError('The check was stopped. Nothing more was saved.');
          if (good.value) return good.value;
          failed = true; neither = !!good.neither; throw safeError(neither ? globalThis.hyplugSecondWay.DISAGREE : NOT_RIGHT);
        }
        const other = await second.look(tab.id, value);
        if (other) { await secondRead(op, tab.id, kind, took); return other; }
        if (value?.settled || ++reads >= maxReads) break; // settled: the page shows all it will, and no answer
        if (prepare && scrolls < 8 && !viewed.has(tab.id)) { scrolls++; await prepare(tab.id); }
      }
      await pause(500);
    }
    failed = true;
    throw safeError(timedOut(last));
  } catch (e) {
    if (failed && !op.cancelled) {
      took ||= await takeFind(tab.id);
      const value = neither ? null : await fellBack(op, tab.id, kind, read, took).catch(() => null);
      if (value) return value;
      const other = neither ? null : await second.after(tab.id, last).catch(() => null);
      if (other && !op.cancelled) { await secondRead(op, tab.id, kind, took); return other; }
      await pages.note(kind, false, await sampled(op, tab.id, kind, 'failed'), {took}).catch(() => undefined);
    }
    throw e;
  } finally {
    op.tabs.delete(tab.id);
    await closeOwned(tab.id, owned.get(tab.id) || viewed.get(tab.id) || url); await persist();
  }
}

globalThis.hyplugReadTab = {READER_FILES, takeFind, checkedRead, agreedRead, secondRead, fellBack, sampled, NOT_RIGHT, RESCUED_READS};

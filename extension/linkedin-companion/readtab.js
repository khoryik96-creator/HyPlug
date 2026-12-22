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
 *   answers. Each read is counted for HyPlug (pagelocations.js). At its end
 *   (1.26.0) the tab says how it found its places (HyplugFind.take) and the
 *   value is checked (readchecks.js): a read that relied on HyPlug's fixes
 *   or a generic recipe and is not right counts as failed and gives nothing;
 *   one that used only the companion's own and is not right is kept,
 *   counted as doubted. A read that failed while it used HyPlug's fixes is
 *   read again with the companion's own (pagefallback.js): if that works,
 *   it counts as worked (doubted when it does not look right) and the
 *   fixes as fallen back from.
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
    if (!there?.result) await chrome.scripting.executeScript({target: {tabId}, files: [...READER_FILES, file]});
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

const NOTHING_TAKEN = Object.freeze({fixes: {}, rescued: false, served: false});
/** How the read in a tab found its places since it was last asked (HyplugFind.take): {fixes, rescued, served}. */
async function takeFind(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({target: {tabId}, func: function takeFind() { return globalThis.HyplugFind?.take?.() || null; }});
    const t = r?.result;
    if (!t || typeof t !== 'object') return NOTHING_TAKEN;
    const fixes = t.fixes && typeof t.fixes === 'object' && !Array.isArray(t.fixes) ? t.fixes : {};
    return {fixes: Object.fromEntries(Object.entries(fixes).filter(([, s]) => s === 'used' || s === 'fellBack').slice(0, 40)),
      rescued: t.rescued === true, served: t.served === true};
  } catch { return NOTHING_TAKEN; }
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
async function checkedRead(op, tabId, kind, value, took) {
  const why = globalThis.hyplugReadChecks.right(kind, value);
  if (why && (took.served || took.rescued)) return null;
  const sampleKind = why ? 'doubted' : took.rescued ? 'rescued' : 'worked';
  const sample = await sampled(op, tabId, kind, sampleKind);
  await globalThis.hyplugPageLocations.note(kind, true, sample, {took, rescued: took.rescued, doubted: !!why});
  return value;
}

/**
 * A failed read that used HyPlug's fixes, read again with the companion's own: its value (counted worked, and the fixes
 * it used fallen back from) or null. Read so, it is checked as any read of the companion's own: one that does not look
 * right is kept, counted doubted, unless a generic recipe found it.
 */
async function fellBack(op, tabId, kind, read, took) {
  if (!took.served || op.cancelled) return null;
  const value = await globalThis.hyplugPageFallback.retry(tabId, read, () => op.cancelled);
  if (!value) return null;
  const again = await takeFind(tabId), why = globalThis.hyplugReadChecks.right(kind, value);
  if (why && again.rescued) return null;
  const sample = why ? await sampled(op, tabId, kind, 'doubted') : null;
  await globalThis.hyplugPageLocations.note(kind, true, sample, {took, result: 'fellBack', rescued: again.rescued, doubted: !!why});
  return value;
}

// Opens url in a background tab of ours and polls read until it answers;
// timedOut names what never finished (read's last answer). A read LinkedIn cut short by redrawing the page (the
// script could not run, or the page was not what it read a moment before) is read again, twice at most (1.187.0).
// Each read is counted for HyPlug, worked or failed (pagelocations.js; op.read names it, else its page).
const REDRAWS = 2;
async function withTab(op, url, read, prepare, timedOut = () => 'LinkedIn did not finish loading. Check again.', maxReads = 40) {
  await ready;
  const source = op.source;
  const tab = await chrome.tabs.create({url, active: false, ...(source ? {windowId: source.windowId, openerTabId: source.id} : {})});
  owned.set(tab.id, url); (op.tabs ||= new Set()).add(tab.id); await persist();
  if (source) await group(tab.id, source.id);
  const pages = globalThis.hyplugPageLocations, kind = op.read || pages.readOf(url);
  let scrolls = 0, reads = 0, redraws = 0, last, failed = false, took = null;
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
          failed = true; throw safeError('LinkedIn needs you to sign in, or the profile or company could not be confirmed.');
        }
        if (value && !value.loading) {
          took = await takeFind(tab.id);
          // A part of the read that broke (currentRoles) counts it as failed, whatever it gave.
          if (op.readFailed) { await pages.note(kind, false, await sampled(op, tab.id, kind, 'failed'), {took}); return value; }
          const good = await checkedRead(op, tab.id, kind, value, took);
          if (good) return good;
          failed = true; throw safeError(NOT_RIGHT);
        }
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
      const value = await fellBack(op, tab.id, kind, read, took).catch(() => null);
      if (value) return value;
      await pages.note(kind, false, await sampled(op, tab.id, kind, 'failed'), {took}).catch(() => undefined);
    }
    throw e;
  } finally {
    op.tabs.delete(tab.id);
    await closeOwned(tab.id, owned.get(tab.id) || viewed.get(tab.id) || url); await persist();
  }
}

globalThis.hyplugReadTab = {READER_FILES, takeFind, checkedRead, sampled, NOT_RIGHT};

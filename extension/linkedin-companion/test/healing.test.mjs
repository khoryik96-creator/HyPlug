// Healing (1.26.0): HyPlug's heal block (its fixes for single places) checked and built into the table the companion
// uses (linkedinfind.js validHeal, heal.js), how each read went told back (pagelocations.js), a read that looks wrong
// with a fix or a generic recipe counted failed, one that failed with fixes read again without them (readtab.js,
// pagefallback.js). A fake browser; made-up companies and people only.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser, op, plain, profile} from './browser.mjs';
import {page as bundlePage} from './bundle.mjs';
import {settle} from './page.mjs';

const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
const FIX2 = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2x';
const TRIAL = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2y';
const TFIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2z';
const ABOUT_URL = 'https://www.linkedin.com/company/contoh-logistik/';
const aboutCheck = {action: 'companyAbout', args: {operation_id: op, company_url: ABOUT_URL}};
const check = {action: 'employment', args: {operation_id: op, url: profile, company_url: ABOUT_URL, company_id: '123456'}};
const dates = {joined: '2019-04', left: '2025-08', current: false};
const CONTOH = {name: 'Contoh Logistik Sdn Bhd', industry: 'Truck Transportation', size: '51-200 employees',
  website: 'https://www.contoh-logistik.example/', headquarters: 'Shah Alam, Selangor', about: 'Contoh Logistik moves goods.'};
const nodes = [{tag: 'main', depth: 0}, {tag: 'h2', depth: 1, text: 'Overview'}, {tag: 'p', depth: 1, text: 'Aa·6 Aa·8'}];
const sample = {v: 1, nodes, keys: ['about.name', 'about.facts'], cut: false, found: {'about.name': [1]}};
const nameRecipe = {v: 1, from: 'main', steps: [{find: '[data-test-id="org-title"]'}, {keep: 'visible'}]};

// The companion's own value for a place, as a fix names it (base), from the companion's own tables.
const own = (() => {
  const w = bundlePage('<main></main>');
  return key => plain(w.HyplugPlaces.RECIPES[key] ? {recipes: w.HyplugPlaces.RECIPES[key]} : {selectors: w.HyplugFind.DEFAULTS[key]});
})();
const fixOf = (key, fix = FIX, value = {recipes: [nameRecipe]}, base = own(key)) => ({key, fix, base, value});
const answer = (heal, extra = {}) => ({version: 1, find: {}, off: [], heal: {v: 1, fileVersion: 1, fixed: [], baseline: [], ...heal}, ...extra});

/** A companion with HyPlug's answer; told: the reports HyPlug was told. */
function companion({heal, page, took, withSample = true} = {}) {
  const told = [];
  const b = browser({fast: true, took, sample: withSample ? sample : null, page,
    hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? (heal === undefined ? {version: 1, find: {}, off: []} : answer(heal))
      : ask.step === 'companionReads' ? (told.push(plain(ask.report)), {ok: true}) : undefined)});
  const pages = () => b.context.hyplugPageLocations;
  const tellNow = async () => { pages().saved().at = 0; await pages().refresh(); await settle(10); };
  return {b, told, pages, tellNow, heal: () => b.context.hyplugHeal};
}

test('validHeal keeps every good fix and drops each bad one: unknown or pinned places, odd ids, bad values, extra keys', () => {
  const w = bundlePage('<main></main>');
  const F = w.HyplugFind;
  const good = fixOf('about.name');
  const got = plain(F.validHeal(answer({
    fixed: [good, {...good, key: 'pdf.menuItem', base: own('pdf.menuItem'), value: {selectors: ['button']}}, {...good, key: 'someone.elses'},
      {...good, fix: 'cfx_short'}, {...good, value: {recipes: [{v: 1, from: 'main', steps: [{click: 'a'}]}]}}, {...good, value: {html: '<b>x</b>'}},
      {...good, extra: 1}, {...good, base: {selectors: []}}, fixOf('hr.person.name', FIX2), null, 'x'],
    trial: {id: TRIAL, until: '2026-12-31T00:00:00Z', fixed: [fixOf('about.overview', TFIX), {...good, key: 'messages.fileButton'}]},
    baseline: ['experience', 'company_about', 'Not A Read', 'experience', 7],
  })));
  assert.deepEqual(got.fixed.map(f => [f.key, f.fix]), [['about.name', FIX], ['hr.person.name', FIX2]]);
  assert.deepEqual(got.trial.fixed.map(f => f.key), ['about.overview']);
  assert.deepEqual(got.baseline, ['experience', 'company_about']);
  // A block that is not one is no block: the answer is kept as before 1.26.0.
  for (const bad of [{v: 0, fileVersion: 1}, {v: 1}, {v: 1, fileVersion: 0}, {v: '1', fileVersion: 1}, null]) assert.equal(F.validHeal({heal: bad}), null);
  assert.equal(plain(F.validHeal(answer({trial: {id: 'nope', until: 'x', fixed: []}}))).trial, undefined, 'a broken trial is left out, the rest kept');
  assert.equal(plain(F.validHeal(answer({fixed: Array(150).fill(good)}))).fixed.length, 100);
});

test('a fix is used only when it was made for this companion\'s own value (base); the first fix for a place wins', async () => {
  const c = companion({heal: {fixed: [fixOf('about.name'), fixOf('about.name', FIX2), fixOf('about.overview', FIX2, {recipes: [nameRecipe]}, {recipes: [nameRecipe]})]}});
  await settle(20);
  const t = plain(c.heal().effective(c.pages().saved()));
  assert.deepEqual(Object.keys(t.served), ['about.name']);
  assert.equal(t.served['about.name'].fix, FIX);
  assert.equal(t.served['about.name'].tier, 'fixed');
  assert.match(t.stamp, /^h[0-9a-f]{8}$/);
  assert.deepEqual(t.find, plain(c.b.context.HyplugFind.DEFAULTS), 'no newer file: the companion\'s own selectors');
  assert.deepEqual(plain(c.b.store.local.hyplugFindTable.served), t.served, 'kept for a LinkedIn tab\'s own scripts');
  // A base in another key order is the same value.
  const reordered = fixOf('about.name', FIX, {recipes: [nameRecipe]}, {recipes: own('about.name').recipes.map(r => ({steps: r.steps, from: r.from, v: r.v}))});
  assert.equal(plain(c.heal().effective({heal: plain(c.b.context.HyplugFind.validHeal(answer({fixed: [reordered]})))})).served['about.name'].fix, FIX);
});

test('a fix made for HyPlug\'s newer file is used over it; one made for the companion\'s older value is not', async () => {
  const c = companion({heal: {}});
  await settle(20);
  const H = c.heal(), F = c.b.context.HyplugFind;
  const file = {'company.cardName': ['.newer-name a'], 'company.cardSubtitle': ['.newer-line']};
  const fix = (key, base, id) => fixOf(key, id, {selectors: ['[data-test-fixed]']}, {selectors: base});
  const t = plain(H.effective({version: 2, find: file, heal: plain(F.validHeal({heal: {v: 1, fileVersion: 2,
    fixed: [fix('company.cardName', ['.newer-name a'], FIX), fix('company.cardSubtitle', plain(F.DEFAULTS['company.cardSubtitle']), FIX2)], baseline: []}}))}));
  assert.deepEqual(Object.keys(t.served), ['company.cardName']);
  assert.deepEqual(t.find['company.cardSubtitle'], ['.newer-line'], 'the newer file stands where the fix is stale');
});

test('the server\'s newer file with its fixes laid over it: the fixes, their trial and the file\'s pinned places are all used', async () => {
  const c = companion({heal: {}});
  await settle(20);
  const H = c.heal(), F = c.b.context.HyplugFind, until = new Date(Date.now() + 3600e3).toISOString();
  const file = {'company.cardName': ['.newer-name a'], 'hr.toolbar': ['.newer-bar'], 'company.cardSubtitle': ['.newer-line']};
  const value = {selectors: ['[data-test-fixed]']}, base = {selectors: file['company.cardName']};
  const heal = plain(F.validHeal({heal: {v: 1, fileVersion: 2, find: file, baseline: [], fixed: [fixOf('company.cardName', FIX, value, base)],
    trial: {id: TRIAL, until, fixed: [fixOf('company.cardName', TFIX, {selectors: ['.tried']}, base)]}}}));
  assert.deepEqual(heal.find, file);
  // find as it is served to an older companion: the fix already in it, its version over 1000.
  const t = plain(H.effective({version: 1002, find: {...file, 'company.cardName': value.selectors}, heal}));
  assert.deepEqual([t.served['company.cardName'].fix, t.served['company.cardName'].under.fix], [TFIX, FIX], 'told apart from the file, so counted and taken back');
  assert.deepEqual(t.find['company.cardName'], ['.newer-name a']);
  assert.deepEqual(t.find['hr.toolbar'], ['.newer-bar'], 'a developer\'s file moves a pinned place whatever fixes are applied');
  assert.equal('find' in plain(F.validHeal({heal: {v: 1, fileVersion: 2, find: {'hr.toolbar': ['<b>']}, fixed: [], baseline: []}})), false, 'one that breaks a rule is no file');
});

test('a doubted value counts against a fix it was read with, and three in a row drop a trial', async () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const c = companion({heal: {trial: {id: TRIAL, until, fixed: [fixOf('about.overview', TFIX)]}}});
  await settle(20);
  const note = how => c.pages().note('company_about', true, null, {doubted: true, took: {fixes: {[TFIX]: how}, rescued: false, served: false}});
  await note('fellBack');
  assert.deepEqual(plain(c.pages().healCounts().fixes), {}, 'not read with it: nothing of it');
  for (let i = 0; i < 3; i++) await note('used');
  const {reads} = plain(c.pages().healCounts().fixes)[TFIX] || {reads: c.told.flatMap(r => r.fixes).find(f => f.fix === TFIX).reads};
  assert.equal(JSON.stringify(reads).includes('"worked":0'), true);
  assert.ok(c.heal().local().dropped[TRIAL], 'dropped as three failures drop it');
});

test('a tab told to use the companion\'s own places keeps them when HyPlug\'s table changes meanwhile, until it is given one', async () => {
  const stored = {hyplugFindTable: {find: {'company.cardName': ['.served-name']}, served: {}}}, heard = [];
  const F = bundlePage('<main></main>', {before: w => {
    w.chrome = {storage: {local: {get: async () => structuredClone(stored)}, onChanged: {addListener: f => { heard.push(f); }}}};
  }}).HyplugFind;
  const change = async () => { heard.forEach(f => f({hyplugFindTable: {}}, 'local')); await settle(10); };
  await settle(10);
  assert.deepEqual(plain(F.list('company.cardName')), ['.served-name']);
  F.use({builtin: true});
  await change();
  assert.deepEqual(plain(F.list('company.cardName')), plain(F.DEFAULTS['company.cardName']), 'a read tried again without fixes gets none');
  F.use({...F.DEFAULTS});
  await change();
  assert.deepEqual(plain(F.list('company.cardName')), ['.served-name'], 'given a table again: HyPlug\'s are followed again');
});

test('a recipe is taken only where one element (or a pair) is read; a list of cards takes selectors', async () => {
  const F = bundlePage('<main></main>').HyplugFind;
  const kept = plain(F.validHeal(answer({fixed: [fixOf('jobs.card'), fixOf('jobs.card', FIX2, {selectors: ['.job']}), fixOf('company.cardName')]}))).fixed;
  assert.deepEqual(kept.map(f => [f.key, Object.keys(f.value)[0]]), [['jobs.card', 'selectors'], ['company.cardName', 'recipes']]);
});

test('one odd card of ten is not the fix\'s fault; most of them falling back is', async () => {
  const card = (line, n) => `<li class="card">${line}<p class="old">Bluewater Logistics ${n}</p></li>`;
  const read = odd => {
    const w = bundlePage(`<main><ul>${Array.from({length: 10}, (_, n) => card(odd(n) ? '' : `<p class="new">Northwind Trading ${n}</p>`, n)).join('')}</ul></main>`);
    const F = w.HyplugFind;
    F.use({...F.DEFAULTS, 'company.cardName': ['.old']}, {served: {'company.cardName': {fix: FIX, tier: 'fixed', value: {selectors: ['.new']}}}});
    for (const el of w.document.querySelectorAll('.card')) assert.ok(F.one(el, 'company.cardName'));
    return plain(F.take()).fixes;
  };
  assert.deepEqual(read(n => n === 4), {[FIX]: 'used'});
  assert.deepEqual(read(n => n !== 4), {[FIX]: 'fellBack'});
});

test('a fix used at one of its places is used, though the companion\'s own way found another of them', async () => {
  const w = bundlePage('<main><p class="name">Northwind Trading</p><p class="old">Freight, Shah Alam</p></main>');
  const F = w.HyplugFind, served = s => ({fix: FIX, tier: 'fixed', value: {selectors: [s]}});
  F.use({...F.DEFAULTS, 'company.cardSubtitle': ['.old']}, {served: {'company.cardName': served('.name'), 'company.cardSubtitle': served('.gone')}});
  assert.equal(F.one(w.document, 'company.cardName')?.className, 'name');
  assert.equal(F.one(w.document, 'company.cardSubtitle')?.className, 'old');
  assert.deepEqual(plain(F.take()).fixes, {[FIX]: 'used'});
});

test('a read that worked without a fix says nothing of it; one that failed counts against it whatever it found', async () => {
  const c = companion({heal: {fixed: [fixOf('about.name')]}});
  await settle(20);
  const took = {fixes: {[FIX]: 'fellBack'}, rescued: false, served: false};
  await c.pages().note('company_about', true, null, {took});
  assert.deepEqual(plain(c.pages().healCounts().fixes), {});
  await c.pages().note('company_about', false, null, {took});
  await settle(10);
  assert.deepEqual(c.told.at(-1).fixes, [{fix: FIX, reads: [{read: 'company_about', worked: 0, failed: 1, fellBack: 0}]}]);
});

test('what is pressed, scrolled, typed in or sent is never served: not in a generated file (version over 1000), not in a heal block', async () => {
  const w = bundlePage('<main></main>');
  const F = w.HyplugFind;
  const pins = {'pdf.menuItem': ['button.evil'], 'messages.fileButton': ['a.evil'], 'search.next': ['button.evil'], 'hr.toolbar': ['div.evil']};
  const generated = plain(F.merged({version: 1001, find: {...pins, 'profile.name': ['h1.fixed']}}));
  for (const key of Object.keys(pins)) assert.deepEqual(generated[key], plain(F.DEFAULTS[key]), `${key}: the companion's own`);
  assert.deepEqual(generated['profile.name'], ['h1.fixed'], 'the rest of the file is used');
  const developer = plain(F.merged({version: 2, find: {'messages.link': ['a.dev']}}));
  assert.deepEqual(developer['messages.link'], ['a.dev'], 'a developer\'s file (version 1000 or less) may still move one');
  // In a heal block: dropped when checked, skipped when built, refused by a page.
  const entries = Object.entries(pins).map(([key, selectors]) => fixOf(key, FIX, {selectors}));
  assert.deepEqual(plain(F.validHeal(answer({fixed: entries}))).fixed, []);
  const c = companion({heal: {}});
  await settle(20);
  const H = c.heal();
  assert.deepEqual(plain(H.effective({heal: {v: 1, fileVersion: 1, fixed: entries, baseline: []}})).served, {}, 'built: skipped');
  assert.deepEqual(plain(H.effective({heal: {v: 1, fileVersion: 2, fixed: [], baseline: []}, find: pins})).find['pdf.menuItem'],
    ['button.evil'], 'a developer\'s file served with heal (fileVersion above the companion\'s) may move one, as before');
  const made = plain(H.effective({heal: {v: 1, fileVersion: 2, fixed: [], baseline: []}, version: 1002, find: {...pins, 'profile.name': ['h1.fixed']}}));
  for (const key of Object.keys(pins)) assert.deepEqual(made.find[key], plain(F.DEFAULTS[key]), `${key}: never from a find made with fixes`);
  assert.deepEqual(made.find['profile.name'], ['h1.fixed'], 'its other places are used');
  F.use(F.DEFAULTS, {served: Object.fromEntries(Object.entries(pins).map(([key, selectors]) => [key, {fix: FIX, tier: 'fixed', value: {selectors}}]))});
  for (const key of Object.keys(pins)) assert.deepEqual([...F.list(key)], plain(F.DEFAULTS[key]), `${key} in a page: the companion's own`);
  assert.deepEqual(plain(F.served()), {});
});

test('a trial is put over the fixes while it runs; once dropped or over it is not, and the table\'s stamp changes', async () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const c = companion({heal: {fixed: [fixOf('about.name')], trial: {id: TRIAL, until, fixed: [fixOf('about.name', TFIX), fixOf('about.overview', TFIX)]}}});
  await settle(20);
  const H = c.heal(), saved = c.pages().saved();
  const now = Date.now();
  const running = plain(H.effective(saved, H.local(), now));
  assert.deepEqual(Object.entries(running.served).map(([k, s]) => [k, s.fix, s.tier]), [['about.name', TFIX, 'trial'], ['about.overview', TFIX, 'trial']]);
  const fixedOnly = plain(H.effective(saved, H.local(), Date.parse(until) + 1));
  assert.deepEqual(Object.entries(fixedOnly.served).map(([k, s]) => [k, s.fix, s.tier]), [['about.name', FIX, 'fixed']]);
  const dropped = plain(H.effective(saved, {...H.local(), dropped: {[TRIAL]: now + 1000}}, now));
  assert.deepEqual(dropped.served, fixedOnly.served);
  assert.notEqual(running.stamp, fixedOnly.stamp);
  assert.equal(dropped.stamp, fixedOnly.stamp);
  assert.equal(plain(H.effective({heal: {v: 1, fileVersion: 1, fixed: [], baseline: []}})).stamp, 'builtin');
});

test('a rescued read whose company is named "Overview" gives nothing and counts failed, with its page\'s sample', async () => {
  const c = companion({heal: {}, took: {fixes: {}, rescued: true, served: false}, page: () => ({...CONTOH, name: 'Overview'})});
  await settle(20);
  const res = plain(await c.b.send(aboutCheck));
  assert.match(res.error, /could not read for sure/);
  await settle(10);
  assert.deepEqual(c.told.at(-1).reads, [{read: 'company_about', worked: 0, failed: 1}], 'told at once, as a failure is');
  assert.deepEqual(c.told.at(-1).samples.map(s => [s.read, s.kind]), [['company_about', 'failed']]);
  assert.deepEqual(c.b.calls.sampled.map(s => s.how), [{words2: true, found: true}], 'a HyPlug that heals gets the labels and found');
  assert.deepEqual(c.b.calls.sampled.map(s => s.asked), [{company: 'contoh logistik'}], 'what was asked: the page\'s own name');
});

test('the companion\'s own read that does not look right is kept, counted doubted, with one sample a day, told as such', async () => {
  const c = companion({heal: {}, page: () => ({...CONTOH, name: 'Overview'})});
  await settle(20);
  assert.equal(plain(await c.b.send(aboutCheck)).result.name, 'Overview', 'nothing served or rescued: the read stands');
  assert.equal(plain(await c.b.send(aboutCheck)).result.name, 'Overview');
  assert.deepEqual(plain(c.pages().counts().reads), {company_about: {worked: 2, failed: 0, doubted: 2}});
  assert.equal(c.b.calls.sampled.length, 1, 'one doubted sample a day for the read');
  await c.tellNow();
  assert.deepEqual(c.told.at(-1), {companionVersion: '1.0.0', reads: [{read: 'company_about', worked: 2, failed: 0, doubted: 2}],
    samples: [{read: 'company_about', nodes, keys: ['about.name', 'about.facts'], cut: false, kind: 'failed', found: {'about.name': [1]}}], fixes: []});
  assert.deepEqual(plain(c.pages().counts().reads), {}, 'told: taken off');
  assert.deepEqual(plain(c.pages().healCounts().samples), []);
});

test('a read that failed with a fix is read again with the companion\'s own: it works, the fix counts fell back and is left out for 24 hours', async () => {
  let builtin = false;
  const c = companion({heal: {fixed: [fixOf('about.name')]}, took: (tab, n) => (n === 0 ? {fixes: {[FIX]: 'used'}, rescued: false, served: true} : {fixes: {}}),
    page: () => (builtin ? CONTOH : {...CONTOH, name: 'Overview'})});
  await settle(20);
  const realExec = c.b.context.chrome.scripting.executeScript;
  c.b.context.chrome.scripting.executeScript = async details => { if (details.func?.name === 'useBuiltin') builtin = true; return realExec(details); };
  assert.equal(c.heal().effective(c.pages().saved()).served['about.name'].fix, FIX);
  const res = plain(await c.b.send(aboutCheck));
  assert.equal(res.result.name, 'Contoh Logistik Sdn Bhd', 'the recruiter still gets the read');
  assert.equal(c.b.calls.builtin.length, 1);
  assert.equal(c.b.calls.served[0].served['about.name'].fix, FIX, 'the tab was given the fix first');
  assert.deepEqual(plain(c.pages().counts().reads), {company_about: {worked: 1, failed: 0}});
  assert.deepEqual(plain(c.pages().healCounts().fixes), {[FIX]: {reads: {company_about: {worked: 0, failed: 0, fellBack: 1}}}});
  const until = c.heal().local().suspended[FIX];
  assert.ok(until > Date.now() + 23.9 * 3600e3 && until <= Date.now() + 24 * 3600e3);
  assert.deepEqual(plain(c.heal().effective(c.pages().saved()).served), {}, 'left out meanwhile');
  await c.tellNow();
  assert.deepEqual(c.told.at(-1).fixes, [{fix: FIX, reads: [{read: 'company_about', worked: 0, failed: 0, fellBack: 1}]}]);
});

test('read again with the companion\'s own, a company named in LinkedIn\'s words only is kept as doubted, not lost to the fix', async () => {
  const odd = {...CONTOH, name: 'Premium Network Services'};
  const served = {fixes: {[FIX]: 'used'}, rescued: false, served: true};
  const c = companion({heal: {fixed: [fixOf('about.name')]}, took: (tab, n) => (n === 0 ? served : {fixes: {}}), page: () => odd});
  await settle(20);
  const res = plain(await c.b.send(aboutCheck));
  assert.equal(res.result.name, 'Premium Network Services', 'the recruiter gets what the companion\'s own read');
  assert.equal(c.b.calls.builtin.length, 1);
  assert.deepEqual(plain(c.pages().counts().reads), {company_about: {worked: 1, failed: 0, doubted: 1}});
  assert.deepEqual(plain(c.pages().healCounts().fixes), {[FIX]: {reads: {company_about: {worked: 0, failed: 0, fellBack: 1}}}});
  assert.equal(plain(c.pages().healCounts().samples)[0]?.kind, 'failed', 'its page, for HyPlug to look at');
  // Found again only by a generic recipe, it is not trusted: failed, nothing given.
  const rescued = companion({heal: {fixed: [fixOf('about.name')]}, took: (tab, n) => (n === 0 ? served : {fixes: {}, rescued: true}), page: () => odd});
  await settle(20);
  const failed = plain(await rescued.b.send(aboutCheck));
  assert.ok(failed.error, 'nothing read');
  await settle(10);
  assert.deepEqual(rescued.told.at(-1).reads, [{read: 'company_about', worked: 0, failed: 1}], 'counted failed (and told at once)');
});

test('a tab read again with the companion\'s own is given HyPlug\'s fixes again on its next read', async () => {
  const c = companion({heal: {fixed: [fixOf('about.name')]}});
  await settle(20);
  const pages = c.pages(), tabId = 1;
  await pages.give(tabId, true);
  await pages.give(tabId);
  assert.equal(c.b.calls.served.length, 1, 'given once while nothing changed');
  assert.equal(await c.b.context.hyplugPageFallback.retry(tabId, async () => ({...CONTOH})).then(v => v?.name), CONTOH.name);
  assert.equal(c.b.calls.builtin.length, 1);
  await pages.give(tabId);
  assert.equal(c.b.calls.served.length, 2, 'the tab uses the companion\'s own no longer than that one read');
  assert.equal(c.b.calls.served[1].served['about.name'].fix, FIX);
});

test('a trial that fails 3 reads in a row is dropped here for 6 hours, and HyPlug is told so once', async () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const c = companion({heal: {trial: {id: TRIAL, until, fixed: [fixOf('about.overview', TFIX)]}}});
  await settle(20);
  const took = {fixes: {[TFIX]: 'used'}, rescued: false, served: true};
  await c.pages().note('company_about', false, null, {took});
  await c.pages().note('company_about', true, null, {took}); // a worked read starts the count again
  for (let i = 0; i < 2; i++) await c.pages().note('company_about', false, null, {took});
  assert.equal(c.heal().local().dropped[TRIAL], undefined, 'two in a row: still running');
  await c.pages().note('company_about', false, null, {took});
  const dropped = c.heal().local().dropped[TRIAL];
  assert.ok(dropped > Date.now() + 5.9 * 3600e3 && dropped <= Date.now() + 6 * 3600e3);
  assert.deepEqual(plain(c.heal().effective(c.pages().saved()).served), {}, 'no longer put over the table');
  await c.tellNow();
  const report = c.told.at(-1);
  assert.deepEqual(report.fixes.find(f => f.fix === TRIAL), {fix: TRIAL, reads: [], dropped: true});
  assert.deepEqual(report.fixes.find(f => f.fix === TFIX).reads, [{read: 'company_about', worked: 1, failed: 3, fellBack: 0}],
    'the first failure was told at once');
  await c.pages().note('company_about', false, null, {took});
  await c.tellNow();
  assert.equal(c.told.at(-1).fixes.some(f => f.dropped), false, 'told once');
});

test('a worked read\'s sample is taken only for a read HyPlug\'s baseline lists, once in 6 hours', async () => {
  const c = companion({heal: {baseline: ['experience']}});
  await settle(20);
  assert.equal(plain(await c.b.send(check)).result.joined, '2019-04');
  assert.equal(plain(await c.b.send(check)).result.joined, '2019-04');
  assert.equal(c.b.calls.sampled.length, 1);
  assert.deepEqual(plain(c.pages().healCounts().samples).map(s => [s.read, s.kind]), [['experience', 'worked']]);
  const about = companion({heal: {baseline: ['experience']}, page: () => CONTOH});
  await settle(20);
  assert.equal(plain(await about.b.send(aboutCheck)).result.name, CONTOH.name);
  assert.equal(about.b.calls.sampled.length, 0, 'not listed: no sample');
  const older = companion({page: () => dates});
  await settle(20);
  await older.b.send(check);
  assert.equal(older.b.calls.sampled.length, 0, 'a HyPlug without healing asks for none');
});

test('a sign-in page is said and not counted; a part of the read that broke (where they work now) counts it failed', async () => {
  const blocked = companion({page: (tab, args, func) => {
    blocked.b.context.SourcerReader = {readHRJoined: () => { throw Error('LinkedIn needs you to sign in or complete a check. The agent will stop.'); }};
    try { return func(...args); } finally { delete blocked.b.context.SourcerReader; }
  }});
  await settle(20);
  assert.equal(plain(await blocked.b.send(check)).error, 'LinkedIn needs you to sign in or complete a check. Nothing was read.');
  assert.deepEqual(plain(blocked.pages().counts().reads), {}, 'LinkedIn asking for a sign-in is no failed read');
  const broken = companion({page: (tab, args) => { if (args.length === 2) throw Error('roles broke'); return dates; }});
  await settle(20);
  assert.equal(plain(await broken.b.send(check)).result.joined, '2019-04', 'the dates still come back');
  await settle(10);
  assert.deepEqual(broken.told.at(-1).reads, [{read: 'experience', worked: 0, failed: 1}]);
  // Broken once while LinkedIn drew the page, then read: worked.
  let rolesAsked = 0;
  const role = {company_url: 'https://www.linkedin.com/company/northwind-trading/', company_name: 'Northwind Trading', title: 'HR Lead', since: '2025-09'};
  const once = companion({page: (tab, args) => {
    if (args.length === 1) return {name: 'Dana Lim', url: profile};
    if (!rolesAsked++) throw Error('roles broke');
    return [role];
  }});
  await settle(20);
  const got = plain(await once.b.send({action: 'profile', args: {operation_id: op, url: profile}}));
  assert.equal(got.result.roles.length, 1);
  assert.deepEqual(plain(once.pages().counts().reads).experience, {worked: 1, failed: 0});
});

test('a HyPlug without healing is told exactly as before: the reads\' counts and one failed sample', async () => {
  const c = companion({took: {fixes: {[FIX]: 'used'}, rescued: true, served: false}, page: () => ({...CONTOH, name: 'Overview'})});
  await settle(20);
  await c.b.send(aboutCheck);
  await settle(20);
  assert.deepEqual(c.told.at(-1), {companionVersion: '1.0.0', reads: [{read: 'company_about', worked: 0, failed: 1}],
    sample: {read: 'company_about', nodes, keys: ['about.name', 'about.facts'], cut: false}});
  assert.deepEqual(c.b.calls.sampled.map(s => s.how), [undefined], 'no labels or found for it');
});

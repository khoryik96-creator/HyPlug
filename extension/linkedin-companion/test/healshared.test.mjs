// What the companion and HyPlug's server must agree on for healing (1.26.0), from the files both sides' tests take: what
// each place is (pagelocations.json), the values a fix may give a place and a companion's report (testdata/healcases.json),
// and the server's whole answer with fixes of every kind (testdata/healanswer.json). Made-up pages and names only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {browser, plain} from './browser.mjs';
import {page as bundlePage} from './bundle.mjs';
import {settle} from './page.mjs';

const server = file => JSON.parse(readFileSync(new URL('../../../backend/internal/modules/companion/' + file, import.meta.url), 'utf8'));
const shared = server('testdata/healcases.json');
const answer = server('testdata/healanswer.json');
const FIX = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w', TRIAL = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2x';

test('what each place is, its own recipes and the places each read owns are the server\'s (pagelocations.json)', () => {
  const {PLACES, RECIPES, READS} = plain(bundlePage('<main></main>').HyplugPlaces);
  const file = server('pagelocations.json');
  assert.deepEqual(file.places, PLACES);
  assert.deepEqual(file.recipes, RECIPES);
  assert.deepEqual(file.reads, READS);
});

test('a fix may give a place exactly the values the server lets it (healcases.json)', () => {
  const w = bundlePage('<main></main>');
  const own = key => (w.HyplugPlaces.RECIPES[key] ? {recipes: plain(w.HyplugPlaces.RECIPES[key])} : {selectors: plain(w.HyplugFind.DEFAULTS[key] || ['h1'])});
  assert.ok(shared.values.length >= 30);
  for (const c of shared.values) {
    const got = plain(w.HyplugFind.validHeal({heal: {v: 1, fileVersion: 1, fixed: [{key: c.key, fix: FIX, base: own(c.key), value: c.value}], baseline: []}}));
    assert.equal(got.fixed.length === 1, c.ok, c.name);
  }
});

test('the server\'s answer is taken whole: each fix is kept and used over the companion\'s own place, the trial over the fix', async () => {
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? structuredClone(answer) : {ok: true})});
  await settle(20);
  const F = b.context.HyplugFind, saved = b.context.hyplugPageLocations.saved();
  assert.ok(F.valid(answer), 'an older companion takes it too');
  assert.deepEqual(plain(saved.heal), answer.heal, 'nothing in it is refused or changed');
  const t = plain(b.context.hyplugHeal.effective(saved, undefined, Date.parse('2026-12-23T00:00:00Z')));
  assert.deepEqual(Object.fromEntries(Object.entries(t.served).map(([key, s]) => [key, [s.tier, s.fix, s.under?.fix]])), {
    'about.facts': ['fixed', FIX, undefined], 'about.name': ['trial', TRIAL, FIX], 'company.cardName': ['trial', TRIAL, undefined],
    'hr.person.name': ['fixed', FIX, undefined], 'jobs.card': ['fixed', FIX, undefined]}, 'every base is the value the companion has');
  const later = plain(b.context.hyplugHeal.effective(saved, undefined, Date.parse('2026-12-25T00:00:00Z')));
  assert.deepEqual([later.served['about.name'].tier, 'company.cardName' in later.served], ['fixed', false], 'the trial is over');
  assert.deepEqual(plain(saved.off), ['connect']);
});

/** Every field a value has, a list's items together ("samples[].kind"), a map's own names left out. */
function fields(value, at = '', maps = /\.(?:found|attrs)$/) {
  if (Array.isArray(value)) return value.flatMap(v => fields(v, at + '[]', maps));
  if (!value || typeof value !== 'object') return [`${at}: ${typeof value}`];
  return Object.entries(value).flatMap(([k, v]) => fields(v, maps.test(at) ? at + '.*' : `${at}.${k}`, maps));
}

test('a companion\'s report has only fields HyPlug takes, each of them sent (healcases.json report)', async () => {
  const until = new Date(Date.now() + 3600e3).toISOString();
  const told = [];
  const nodes = plain(shared.report.samples[0].nodes);
  const heal = {...structuredClone(answer.heal), trial: {...structuredClone(answer.heal.trial), until}, baseline: ['company_about']};
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'pageLocations' ? {...structuredClone(answer), heal} : (told.push(plain(ask.report)), {ok: true})),
    sample: {v: 1, nodes, keys: ['about.name', 'about.facts'], cut: false, found: {'about.name': [2]}}});
  await settle(20);
  const pages = b.context.hyplugPageLocations;
  const took = {fixes: {[TRIAL]: 'used', [FIX]: 'fellBack'}, rescued: true, served: true};
  const sample = kind => pages.sampleOf(1, {company: 'contoh logistik'}, kind);
  await pages.note('people_search', true, await sample('worked'), {took});
  await pages.note('job_ad', true, await sample('rescued'), {rescued: true, doubted: false, took});
  await pages.note('company_about', true, await sample('failed'), {doubted: true, rescued: true, took});
  for (let i = 0; i < 3; i++) await pages.note('company_about', false, i ? null : await sample('failed'), {took});
  pages.saved().at = 0;
  await pages.refresh();
  await settle(10);
  const sent = new Set(told.flatMap(r => fields(r))), takes = new Set(fields(shared.report));
  assert.deepEqual([...sent].filter(f => !takes.has(f)), [], 'one more would have the whole report refused, and its counts lost');
  assert.deepEqual([...takes].filter(f => !sent.has(f)), [], 'the report HyPlug is tested with is a companion\'s own');
  assert.ok(told.every(r => r.samples.length <= 4 && r.samples.every(s => ['failed', 'rescued', 'worked'].includes(s.kind))));
});

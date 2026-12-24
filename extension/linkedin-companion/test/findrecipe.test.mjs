// Find recipes (1.26.0, findrecipe.js): small read-only steps that find an element ("the paragraph saying Industry,
// then the first paragraph of the part after it"), checked before they run, never code. The same cases are HyPlug's
// server's (backend/internal/modules/companion/testdata/recipecases.json), so both read a recipe the same way.
// Made-up pages only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {fromSample, page, plain, read} from './bundle.mjs';

const cases = JSON.parse(readFileSync(new URL('../../../backend/internal/modules/companion/testdata/recipecases.json', import.meta.url), 'utf8'));
const R = (steps, more = {}) => ({v: 1, from: 'main', steps, ...more});
// What the page's scripts give comes from the page's own realm: compared as plain data.
const eq = (actual, expected, message) => assert.deepEqual(plain(actual), plain(expected), message);

const ABOUT = `<body><header><a href="/company/northwind-trading/">Home</a></header><main>
  <section><div componentkey="pages.topCard"><h2>Northwind Trading</h2></div></section>
  <section><h2>Overview</h2><p>Northwind Trading sells tea to the region.</p>
    <div><div><p>Industry</p></div><div><p>Wholesale</p></div></div>
    <div><div><p>Website</p></div><div><a href="https://northwind.example/"><p>northwind.example</p></a></div></div></section>
  <aside><div><p>Industry</p></div><div><p>Software Development</p></div></aside></main></body>`;

test('each operation finds what it says, in the page\'s order (the shared cases)', () => {
  const run = cases.cases.filter(c => c.expected);
  assert.ok(run.length >= 35, 'the shared cases cover every operation');
  const ops = new Set(run.flatMap(c => [...c.recipe.steps, ...(c.recipe.value || [])].map(s => Object.keys(s).find(k => k !== 'max'))));
  eq([...ops].sort(), ['find', 'has', 'inside', 'is', 'keep', 'label', 'links', 'named', 'next', 'not', 'nth', 'outer', 'outside', 'part', 'prev', 'text', 'textStarts', 'up']);
  for (const c of run) {
    const {window, els} = fromSample(c.nodes);
    const H = window.HyplugRecipe;
    const root = c.scope === undefined ? window.document : els[c.scope];
    assert.equal(H.valid(c.recipe, !!c.pairs), '', c.name);
    const found = H.run(c.recipe, root, {sample: true});
    const got = c.pairs ? found.map(l => [els.indexOf(l), els.indexOf(H.value(c.recipe, l, root, {sample: true}))]) : found.map(el => els.indexOf(el));
    eq(got, c.expected, c.name);
  }
});

test('a recipe the companion cannot take is refused, with why (the shared refusal table)', () => {
  const {window} = fromSample([{tag: 'p', depth: 0}]);
  const H = window.HyplugRecipe;
  const refused = cases.cases.filter(c => c.invalid);
  assert.ok(refused.length >= 20);
  for (const c of refused) assert.equal(H.valid(c.recipe, false), c.invalid, c.name);
  for (const c of cases.cases.filter(c => c.skip)) assert.equal(H.valid(c.recipe, false), 'skip', c.name);
  // Not a recipe at all.
  for (const bad of [null, 'p', [], {v: 1}, {v: 1, from: 'main', steps: 'p'}, {v: 1, from: 'main', steps: [null]}, {v: 1, from: 'main', steps: [{find: 3}]}]) {
    assert.ok(H.valid(bad, false) && H.valid(bad, false) !== 'skip', JSON.stringify(bad));
  }
});

test('the bounds: 8 steps, 6 value steps, 8 phrases of 4 words, up to 12, part to 4, nth -1 to 9, 2 KB', () => {
  const {window} = fromSample([{tag: 'p', depth: 0}]);
  const H = window.HyplugRecipe;
  const ok = r => H.valid(r, 'value' in r) === '';
  assert.ok(ok(R(Array.from({length: 8}, () => ({find: 'p'})))));
  assert.ok(!ok(R(Array.from({length: 9}, () => ({find: 'p'})))));
  assert.ok(ok(R([{find: 'dt'}], {value: Array.from({length: 6}, () => ({next: 'dd'}))})));
  assert.ok(!ok(R([{find: 'dt'}], {value: Array.from({length: 7}, () => ({next: 'dd'}))})));
  assert.ok(!ok(R([{find: 'dt'}], {value: []})));
  assert.ok(ok(R([{find: 'p'}, {text: ['industry', 'website', 'company size', 'headquarters', 'overview', 'founded', 'type', 'show all']}])));
  assert.ok(!ok(R([{find: 'p'}, {text: ['industry', 'website', 'company size', 'headquarters', 'overview', 'founded', 'type', 'show all', 'size']}])));
  assert.ok(!ok(R([{find: 'p'}, {text: []}])));
  assert.ok(ok(R([{find: 'p'}, {textStarts: ['show all people at']}])));
  assert.ok(!ok(R([{find: 'p'}, {textStarts: ['show all people at the']}])));
  for (const [step, good] of [[{up: 'div', max: 12}, true], [{up: 'div', max: 0}, false], [{up: 'div', max: 1.5}, false], [{part: 1}, true],
    [{part: 4}, true], [{part: 0}, false], [{nth: -1}, true], [{nth: 9}, true], [{nth: -2}, false], [{nth: '0'}, false], [{outer: true}, true],
    [{links: 'jobs'}, true], [{keep: 'visible'}, true], [{up: 'div', nth: 1}, false]]) {
    assert.equal(ok(R([{find: 'p'}, step])), good, JSON.stringify(step));
  }
  const sized = n => R(Array.from({length: 7}, (_, i) => ({find: `div[data-test-${i}="${'x'.repeat(n)}"]`})));
  let n = 280;
  while (JSON.stringify(sized(n)).length > 2048) n--;
  assert.ok(JSON.stringify(sized(n)).length > 2040);
  assert.ok(ok(sized(n)), '2 KB is taken');
  assert.equal(H.valid(sized(n + 1), false), 'over 2 KB', 'a byte more is not');
  // UTF-8 bytes, not characters: the server counts the same.
  const wide = R(Array.from({length: 6}, () => ({find: '[aria-label="' + 'é'.repeat(250) + '"]'})));
  assert.ok(JSON.stringify(wide).length < 2048 && new TextEncoder().encode(JSON.stringify(wide)).length > 2048);
  assert.equal(H.valid(wide, false), 'over 2 KB');
  eq({...H.MAX}, {steps: 8, value: 6, recipes: 4, bytes: 2048, working: 2000, phrases: 8, selectors: 12});
});

test('a find of more than 2000 elements at any step finds none: no recipe can make a page slow', () => {
  const many = n => page(`<body><main>${'<p>x</p>'.repeat(n)}</main></body>`);
  assert.equal(many(2000).HyplugRecipe.run(R([{find: 'p'}]), null).length, 2000);
  eq(many(2001).HyplugRecipe.run(R([{find: 'p'}]), null), []);
  eq(many(2001).HyplugRecipe.run(R([{find: 'p'}, {nth: 0}]), null), [], 'a later step does not save it');
});

test('a served value is selectors or recipes, never both; a newer recipe is left out, the rest kept', () => {
  const {window} = fromSample([{tag: 'p', depth: 0}]);
  const H = window.HyplugRecipe;
  const r = R([{find: 'h1'}]);
  eq(H.placeValue({selectors: ['main h1']}), {selectors: ['main h1']});
  eq(H.placeValue({recipes: [{v: 2, from: 'main', steps: [{later: 1}]}, r]}), {recipes: [r]});
  eq(H.placeValue({recipes: [{v: 2, from: 'main', steps: []}]}), {skip: true});
  for (const bad of [{}, {selectors: []}, {selectors: Array(13).fill('h1')}, {recipes: []}, {recipes: Array(5).fill(r)}, {selectors: ['h1'], recipes: [r]},
    {recipes: [r, {v: 1, from: 'main', steps: [{click: 'a'}]}]}, {selectors: ['h1{}']}, {selectors: ['[hidden]']}, {html: '<b>'}, null, []]) {
    assert.equal(H.placeValue(bad), null, JSON.stringify(bad));
  }
  assert.equal(H.placeValue({selectors: ['dt']}, true), null, 'facts are label and value: recipes only');
  eq(H.placeValue({recipes: [{...r, value: [{next: 'dd'}]}]}, true), {recipes: [{...r, value: [{next: 'dd'}]}]});
});

test('a page\'s steps: from main, from the whole page, from a card; up and part stay inside; visible on a live page', () => {
  const hidden = new Set();
  const w = page(ABOUT, {url: 'https://www.linkedin.com/company/northwind-trading/about/', shown: el => !hidden.has(el)});
  const H = w.HyplugRecipe, doc = w.document;
  const text = els => els.map(el => el.textContent.trim());
  eq(text(H.run(R([{find: 'p'}, {text: ['industry']}]), null)), ['Industry', 'Industry']);
  eq(text(H.run(R([{find: 'p'}, {text: ['industry']}, {outside: 'aside'}]), null)), ['Industry']);
  eq(text(H.run({v: 1, from: 'document', steps: [{find: 'a'}, {links: 'company'}]}, null)), ['Home']);
  eq(text(H.run(R([{find: 'a'}, {links: 'company'}]), null)), [], 'from main: not the header above it');
  const card = doc.querySelector('aside');
  eq(text(H.run({v: 1, from: 'scope', steps: [{find: 'p'}, {nth: -1}]}, card)), ['Software Development']);
  eq(H.run({v: 1, from: 'scope', steps: [{find: 'p'}]}, null), [], 'from a card with no card: nothing');
  eq(H.run({v: 1, from: 'scope', steps: [{find: 'p'}, {up: 'main'}]}, card), [], 'up never leaves the card');
  hidden.add(doc.querySelector('section:nth-of-type(2) > h2'));
  eq(text(H.run(R([{find: 'h2'}, {keep: 'visible'}]), null)), ['Northwind Trading']);
  const facts = R([{find: 'p'}, {text: ['industry', 'website']}, {outside: 'aside'}], {value: [{part: 3}, {next: '*'}, {find: 'p'}, {nth: 0}]});
  eq(H.run(facts, null).map(l => [l.textContent, H.value(facts, l, null).textContent]), [['Industry', 'Wholesale'], ['Website', 'northwind.example']]);
  eq(H.run(R([{find: 'p['}]), null), [], 'a recipe that is not valid never runs');
});

test('every recipe of the companion\'s own is valid, and each place is named the same in every table', () => {
  const w = page('<body><main></main></body>');
  const {PLACES, RECIPES, READS} = w.HyplugPlaces, F = w.HyplugFind, H = w.HyplugRecipe;
  for (const [key, list] of Object.entries(RECIPES)) {
    assert.ok(PLACES[key], key);
    assert.ok(list.length >= 1 && list.length <= 8, key);
    for (const r of list) assert.equal(H.valid(r, PLACES[key].mode === 'pairs'), '', `${key}: ${JSON.stringify(r)}`);
  }
  for (const key of Object.keys(F.DEFAULTS)) assert.ok(PLACES[key], `${key} has a kind`);
  for (const [key, p] of Object.entries(PLACES)) {
    assert.ok(F.DEFAULTS[key] || RECIPES[key], `${key} is found somehow`);
    assert.ok(['name', 'line', 'card', 'region', 'control', 'field', 'any'].includes(p.kind), key);
    assert.ok(['pin', 'owner', 'auto'].includes(p.cls), key);
    if (p.scope) assert.ok(PLACES[p.scope], `${key}'s scope`);
  }
  eq(Object.keys(PLACES).filter(k => PLACES[k].cls === 'pin').sort(), [...F.PINNED].sort(), 'pinned in both tables');
  assert.equal(F.PINNED.length, 26);
  eq(Object.keys(PLACES).filter(k => PLACES[k].cls === 'owner').sort(), ['company.header', 'company.heading', 'company.notResults',
    'company.primary', 'hr.card', 'hr.cardName', 'hr.cardNested', 'hr.person.first', 'hr.person.link', 'hr.person.name', 'job.about', 'job.notHeader',
    'jobs.modernCardFor', 'search.primary']);
  for (const [read, keys] of Object.entries(READS)) {
    assert.match(read, /^[a-z_]{1,40}$/);
    // A read may list a pinned place (its sample shows it), but no fix for one is ever used (pagelocations tests).
    for (const key of keys) assert.ok(PLACES[key], `${read}: ${key}`);
  }
  assert.ok(Object.isFrozen(PLACES) && Object.isFrozen(PLACES['about.facts']) && Object.isFrozen(RECIPES['about.facts'][0].steps));
});

test('the recipe engine and the places only find: no click, typing, scrolling, markup, address or code in their source', () => {
  const banned = [/\.click\(/, /dispatchEvent/, /\.focus\(/, /scrollIntoView/, /scrollBy/, /\.value\s*=[^=]/, /innerHTML/, /outerHTML/,
    /insertAdjacent/, /setAttribute\(/, /location(?:\.[a-z]+)?\s*=[^=]/i, /\bfetch\(/, /\beval\(/, /\bFunction\(/, /\bimport\(/, /XMLHttpRequest/,
    /\bchrome\./];
  for (const file of ['findrecipe.js', 'findcheck.js', 'linkedinplaces.js', 'linkedinfind.js', 'linkedinwords.js']) {
    const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    for (const re of banned) {
      const hits = code.split('\n').filter(line => re.test(line));
      // linkedinfind.js reads the kept table from chrome.storage.local (its load()), and nothing else of chrome's.
      const allowed = file === 'linkedinfind.js' && re.source === '\\bchrome\\.' ? hits.filter(l => !/chrome\.storage\.(?:local|onChanged)|chrome\?\.storage|typeof chrome/.test(l)) : hits;
      eq(allowed, [], `${file}: ${re}`);
    }
  }
});

test('who a card is about is its link itself, never a part drawn inside it', () => {
  const {HyplugCheck: check, document} = page(`<body><main><div role="listitem"><a href="/in/dana-lim/"><div><span>Dana Lim</span></div></a></div></main></body>`);
  assert.equal(check.ok('hr.person.link', [document.querySelector('a')]), true);
  assert.equal(check.ok('hr.person.link', [document.querySelector('span')]), false);
  assert.equal(check.ok('hr.person.link', [document.querySelector('a > div')]), false);
});

test('a list item of words alone is a line (a job card\'s town); one that holds a card is not', () => {
  const {HyplugCheck: check, document} = page('<body><main><ul><li>Shah Alam, Selangor</li><li><div>Shah Alam, Selangor</div></li></ul></main></body>');
  assert.deepEqual([...document.querySelectorAll('li')].map(el => check.fits('jobs.cardLocation', el)), [true, false]);
});

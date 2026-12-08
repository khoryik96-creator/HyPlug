// The side panel's Add | Connect tabs (paneltabs.js): one shown at a time,
// the choice kept in chrome.storage.local (Connect until one is chosen, and
// nothing breaks when storage does), real tab buttons the arrow keys, Home
// and End move between, and each tab's dot for what happens in it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {page, settle} from './page.mjs';

/** The panel's tabs alone, with a chrome.storage.local holding `kept` (or failing). */
function tabs({kept, failing = false, slow = 0} = {}) {
  const store = kept === undefined ? {} : {hyplugPanelTab: kept};
  const writes = [];
  const local = failing
    ? {get: async () => { throw Error('storage is off'); }, set: () => { throw Error('storage is off'); }}
    : {
      get: async key => { await settle(slow); return {[key]: store[key]}; },
      set: async values => { writes.push(JSON.parse(JSON.stringify(values))); Object.assign(store, values); },
    };
  const observed = [];
  class MutationObserver { constructor(f) { this.f = f; } observe(el, options) { observed.push({id: el.id, options, f: this.f}); } }
  const p = page({storage: {local}}, ['paneltabs.js'], {MutationObserver});
  const keys = [];
  const key = async name => {
    const e = {key: name, preventDefault: () => { keys.push(name); }};
    for (const f of p.el('tabs').listeners.keydown || []) f(e);
    await settle();
  };
  const seen = () => ({
    add: [p.el('tab-add').getAttribute('aria-selected'), p.el('tab-add').tabIndex, p.el('pane-add').hidden],
    connect: [p.el('tab-connect').getAttribute('aria-selected'), p.el('tab-connect').tabIndex, p.el('pane-connect').hidden],
  });
  return {...p, store, writes, observed, key, keys, seen, api: p.context.hyplugPanelTabs};
}

const ON_ADD = {add: ['true', 0, false], connect: ['false', -1, true]};
const ON_CONNECT = {add: ['false', -1, true], connect: ['true', 0, false]};

test('opens on Connect until a tab is chosen; a click shows its pane and is kept', async () => {
  const t = tabs();
  await t.api.ready;
  assert.deepEqual(t.seen(), ON_CONNECT);
  assert.equal(t.api.shown(), 'connect');
  await t.el('tab-add').click();
  assert.deepEqual(t.seen(), ON_ADD);
  assert.deepEqual(t.writes, [{hyplugPanelTab: 'add'}]);
  await t.el('tab-connect').click();
  assert.deepEqual(t.seen(), ON_CONNECT);
  assert.equal(t.store.hyplugPanelTab, 'connect');
});

test('the panel opens again on the tab chosen last; an unknown value is Connect', async () => {
  const add = tabs({kept: 'add'});
  await add.api.ready;
  assert.deepEqual(add.seen(), ON_ADD);
  assert.deepEqual(add.writes, [], 'reading the choice does not write it');
  const odd = tabs({kept: 'settings'});
  await odd.api.ready;
  assert.deepEqual(odd.seen(), ON_CONNECT);
});

test('a tab chosen before the kept choice is read wins over it', async () => {
  const t = tabs({kept: 'add', slow: 30});
  await t.el('tab-connect').click();
  await t.api.ready;
  assert.deepEqual(t.seen(), ON_CONNECT);
  assert.equal(t.store.hyplugPanelTab, 'connect');
});

test('storage that fails only means the choice is not kept: the tabs still work', async () => {
  const t = tabs({failing: true});
  await t.api.ready;
  assert.deepEqual(t.seen(), ON_CONNECT);
  await t.el('tab-add').click();
  assert.deepEqual(t.seen(), ON_ADD);
  const none = page({}, ['paneltabs.js']); // no chrome.storage at all, no MutationObserver
  await none.context.hyplugPanelTabs.ready;
  assert.equal(none.context.hyplugPanelTabs.shown(), 'connect');
});

test('the arrow keys, Home and End move between the tabs, focus the one chosen and keep it; other keys do nothing', async () => {
  const t = tabs();
  await t.api.ready;
  await t.key('ArrowRight');
  assert.deepEqual(t.seen(), ON_ADD, 'past the last tab: the first');
  assert.equal(t.document.activeElement, t.el('tab-add'));
  await t.key('ArrowRight');
  assert.deepEqual(t.seen(), ON_CONNECT);
  assert.equal(t.document.activeElement, t.el('tab-connect'));
  await t.key('ArrowLeft');
  assert.deepEqual(t.seen(), ON_ADD);
  await t.key('End');
  assert.deepEqual(t.seen(), ON_CONNECT);
  await t.key('Home');
  assert.deepEqual(t.seen(), ON_ADD);
  assert.equal(t.store.hyplugPanelTab, 'add');
  await t.key('Enter');
  await t.key('a');
  assert.deepEqual(t.seen(), ON_ADD);
  assert.deepEqual(t.keys, ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'End', 'Home'], 'only the keys it uses are taken from the page');
});

test("each tab's dot: busy, then done or went wrong, only while the other tab is shown; a result seen does not come back, a new one does", async () => {
  const t = tabs();
  await t.api.ready;
  assert.deepEqual(t.observed.map(o => o.id), ['add', 'li-status', 'li-stop']);
  const dots = () => [t.el('badge-add').className, t.el('badge-connect').className];
  t.el('li-stop').hidden = true;
  t.el('add-result').hidden = true;
  t.api.marks();
  assert.deepEqual(dots(), ['badge', 'badge']);
  // On Connect: Add's work shows on its tab, Connect's own never does.
  t.el('add-progress').textContent = 'Saving the PDF…';
  t.el('li-stop').hidden = false;
  t.api.marks();
  assert.deepEqual(dots(), ['badge busy', 'badge'], 'the tab in front has no dot');
  t.el('add-progress').textContent = '';
  t.el('add-result').hidden = false;
  t.el('li-stop').hidden = true;
  t.el('li-status').className = 'ok';
  t.api.marks();
  assert.deepEqual(dots(), ['badge ok', 'badge']);
  // Opening Add clears its dot; leaving it, the same result does not come back.
  await t.el('tab-add').click();
  assert.deepEqual(dots(), ['badge', 'badge'], "Connect's done came while Connect was in front: already seen");
  await t.el('tab-connect').click();
  assert.deepEqual(dots(), ['badge', 'badge'], 'both results were seen');
  t.api.marks();
  assert.deepEqual(dots(), ['badge', 'badge']);
  // A new result on Add shows again: one that went wrong ...
  t.el('add-result').hidden = true;
  t.el('add-error').textContent = 'HyPlug is not signed in.';
  t.observed[0].f(); // as the page's observer calls it
  assert.deepEqual(dots(), ['badge bad', 'badge']);
  // ... and a second done after a run, even though the last one seen was done too.
  await t.el('tab-add').click();
  await t.el('tab-connect').click();
  t.el('add-error').textContent = '';
  t.el('add-result').hidden = false;
  t.api.marks();
  assert.deepEqual(dots(), ['badge ok', 'badge']);
  await t.el('tab-add').click();
  await t.el('tab-connect').click();
  assert.deepEqual(dots(), ['badge', 'badge']);
  t.el('add-result').hidden = true;
  t.el('add-progress').textContent = 'Saving the PDF…';
  t.api.marks();
  assert.deepEqual(dots(), ['badge busy', 'badge']);
  t.el('add-progress').textContent = '';
  t.el('add-result').hidden = false;
  t.api.marks();
  assert.deepEqual(dots(), ['badge ok', 'badge'], 'a new done after a run shows');
});

test("each tab's dot is said in words to a screen reader too (the dot is colour only, the other pane hidden)", async () => {
  const t = tabs();
  await t.api.ready;
  const said = () => [t.el('badge-add-text').textContent, t.el('badge-connect-text').textContent];
  t.el('li-stop').hidden = true;
  t.el('add-result').hidden = true;
  t.api.marks();
  assert.deepEqual(said(), ['', '']);
  t.el('add-progress').textContent = 'Saving the PDF…';
  t.api.marks();
  assert.deepEqual(said(), [' (running)', '']);
  t.el('add-progress').textContent = '';
  t.el('add-error').textContent = 'HyPlug is not signed in.';
  t.api.marks();
  assert.deepEqual(said(), [' (needs attention)', '']);
  await t.el('tab-add').click();
  t.el('li-stop').hidden = false;
  t.api.marks();
  assert.deepEqual(said(), ['', ' (running)'], 'the tab in front says nothing; the other says its run');
  t.el('li-stop').hidden = true;
  t.el('li-status').className = 'ok';
  t.api.marks();
  assert.deepEqual(said(), ['', ' (done)']);
});

test('panel.html: two tab buttons named for their panes, the dots said in words (not as colour), the script after the panes it drives', () => {
  const html = readFileSync(new URL('../panel.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="tabs" class="seg" role="tablist" aria-label="Task">/);
  assert.match(html, /<button id="tab-add" type="button" role="tab" aria-controls="pane-add" aria-selected="false" tabindex="-1">Add <i id="badge-add" class="badge" aria-hidden="true"><\/i><span id="badge-add-text" class="sr"><\/span><\/button>/);
  assert.match(html, /<button id="tab-connect" type="button" role="tab" aria-controls="pane-connect" aria-selected="true">Connect <i id="badge-connect" class="badge" aria-hidden="true"><\/i><span id="badge-connect-text" class="sr"><\/span><\/button>/);
  assert.match(html, /<section id="pane-add" class="pane" role="tabpanel" aria-labelledby="tab-add" hidden>/);
  assert.match(html, /<section id="pane-connect" class="pane li" role="tabpanel" aria-labelledby="tab-connect">/);
  assert.match(html, /<p id="add-hint" class="muted small"><\/p>\n\s*<\/div>\n\s*<p class="pane-empty">Open a person's profile to add them\.<\/p>/, 'Add says what to open, never an empty box');
  assert.ok(readFileSync(new URL('../panel.css', import.meta.url), 'utf8').includes('#add:not([hidden]) + .pane-empty { display: none; }'));
  assert.ok(html.indexOf('<script src="paneltabs.js"></script>') > html.indexOf('<script src="panelimport.js"></script>'), 'after panelimport.js');
  assert.ok(!/localStorage/.test(readFileSync(new URL('../paneltabs.js', import.meta.url), 'utf8')), 'kept in chrome.storage.local, as the rest of the companion');
});

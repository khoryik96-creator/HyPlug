// Connect + note's saved notes across several open panels (1.16.0), a port
// of Kano's li_template_sync_fixture.js against the real worker: a note
// being written is never overwritten by another window's save; an open
// panel keeps its own choice, a newly opened one restores the last; Save
// and Delete are disabled while a save is in flight, and edits made then
// are said to be unsaved; a failed save keeps the draft; deleting the
// chosen note keeps the text being written; a note chosen while a save is
// in flight keeps its own line; the panel looks again when it is focused
// or shown; and the saved-note code never reaches the network.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser, plain} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const FILES = ['dock.js', 'panel.js', 'connect/panel.js', 'connect/panellimits.js'];

/** One worker (one browser), with panels opened on it; storage changes reach every panel that listens, as Chrome's do. */
function world() {
  const fetches = [];
  const b = browser({fetch: async url => { fetches.push(String(url)); throw new Error('no network in this test'); }});
  b.context.chrome.scripting.executeScript = async () => [{}];
  const changed = [];
  const set = b.context.chrome.storage.local.set;
  b.context.chrome.storage.local.set = async values => {
    await set(values);
    const changes = Object.fromEntries(Object.keys(values).map(k => [k, {newValue: values[k]}]));
    for (const f of [...changed]) f(changes, 'local');
  };
  const stored = async () => plain((await b.context.chrome.storage.local.get('hyplugLiNoteTemplates')).hyplugLiNoteTemplates) || [];
  /** A panel; listen: false misses storage changes (only focus or pageshow then shows them). */
  const open = async ({listen = true} = {}) => {
    const win = {};
    const gate = {hold: null, fail: '', saves: 0};
    const chrome = {
      sidePanel: {open: async () => {}, close: async () => {}}, windows: {getCurrent: async () => ({id: 7})},
      runtime: {getManifest: () => ({version: '1.16.0'}), sendMessage: async message => {
        const op = message.action === 'connectTemplates' ? message.args.operation : null;
        if (op && gate.fail) return {error: gate.fail};
        if (op?.type === 'save') { gate.saves++; if (gate.hold) await gate.hold; }
        return b.sendFrom(message, PANEL);
      }},
      tabs: {onActivated: {addListener: () => {}}, onUpdated: {addListener: () => {}}, onRemoved: {addListener: () => {}}},
      storage: {onChanged: {addListener: f => { if (listen) changed.push(f); }}},
    };
    const p = page(chrome, FILES, {confirm: () => true, addEventListener: (type, f) => { (win[type] ||= []).push(f); }});
    const fire = async (id, type, value) => {
      const el = p.el(id);
      if (value !== undefined) el.value = value;
      await Promise.all((el.listeners[type] || []).map(f => f({target: el})));
      await settle(30);
    };
    const read = () => ({selected: p.el('li-template-select').value, names: p.el('li-template-select').children.map(o => o.value).filter(Boolean),
      name: p.el('li-note-name').value, text: p.el('li-note-text').value});
    const save = async (name, text) => { await fire('li-note-name', 'input', name); await fire('li-note-text', 'input', text); await fire('li-note-save', 'click'); await settle(50); };
    const select = async name => { await fire('li-template-select', 'change', name); await settle(50); };
    const dispatch = async type => { await Promise.all((win[type] || []).map(f => f({type}))); await settle(50); };
    await settle(100);
    return {p, el: p.el, fire, read, save, select, dispatch, gate};
  };
  return {b, open, stored, fetches};
}

test("Kano's live sync: another window's save never overwrites a note being written; open panels keep their choice, a new one restores it", async () => {
  const w = world();
  const [a, b] = [await w.open(), await w.open()];
  await a.save('Intro', 'Hello {name}, original');
  assert.ok(b.read().names.includes('Intro'));
  assert.equal(a.read().selected, 'Intro');
  await b.select('Intro');
  await a.save('intro', 'Hello {name}, updated');
  assert.deepEqual([b.read().selected, b.read().text], ['Intro', 'Hello {name}, updated'], 'a clean panel follows its chosen note');
  // A live edit elsewhere must not overwrite a note being personalised here.
  await b.fire('li-note-text', 'input', 'My unsaved personalisation');
  await a.save('Intro', 'Remote revision');
  await b.dispatch('focus');
  assert.equal(b.read().text, 'My unsaved personalisation');
  await a.save('Second', 'Second template');
  assert.equal(b.read().selected, 'Intro', "a new note does not switch another panel's choice");
  assert.equal(b.read().text, 'My unsaved personalisation');
  await b.select('Second');
  // A newly opened panel restores the last choice and its text; an open clean one keeps its own.
  const c = await w.open();
  assert.deepEqual([c.read().selected, c.read().text], ['Second', 'Second template']);
  await a.save('Third', 'Third template');
  assert.ok(c.read().names.includes('Third'));
  assert.equal(c.read().selected, 'Second', 'an open clean panel keeps its choice');
  // Two panels saving at once: both kept (one change at a time in the worker, never the last list wins).
  await Promise.all([a.save('Concurrent A', 'a'), b.save('Concurrent B', 'b')]);
  assert.ok(['Concurrent A', 'Concurrent B'].every(n => c.read().names.includes(n)), JSON.stringify(c.read().names));
  // Deleting the chosen note: gone everywhere, never still chosen, and the text being written stays.
  await a.select('Second');
  await a.fire('li-template-delete', 'click');
  await settle(50);
  assert.ok(!c.read().names.includes('Second'));
  assert.equal(c.read().selected, '', 'a deleted note cannot stay chosen');
  assert.equal(c.read().text, 'Second template', 'deleting does not wipe the note being written');
  await b.select('Intro');
  const d = await w.open();
  assert.deepEqual([d.read().selected, d.read().text], ['Intro', 'Remote revision']);
  assert.deepEqual(w.fetches, [], 'saved notes never reach the network');
});

test('a save in flight: Save and Delete disabled, one request; edits made meanwhile are said to be unsaved, and the next Save keeps them', async () => {
  for (const edited of ['li-note-text', 'li-note-name']) {
    const w = world();
    const p = await w.open();
    let release;
    p.gate.hold = new Promise(resolve => { release = resolve; });
    await p.fire('li-note-name', 'input', 'Pending save');
    await p.fire('li-note-text', 'input', 'First revision');
    const first = p.fire('li-note-save', 'click');
    await settle(20);
    await p.fire(edited, 'input', 'Second revision');
    await p.fire('li-note-save', 'click');
    assert.equal(p.el('li-note-save').disabled, true, 'a save in flight is shown disabled');
    assert.equal(p.el('li-template-delete').disabled, true, 'delete cannot race it');
    assert.equal(p.gate.saves, 1);
    assert.match(p.el('li-status-text').textContent, /Saving/);
    p.gate.hold = null;
    release();
    await first;
    await settle(50);
    assert.equal((await w.stored()).find(t => t.name === 'Pending save').text, 'First revision');
    assert.match(p.el('li-status-text').textContent, /newer changes are not saved/);
    assert.deepEqual([p.el('li-note-save').disabled, p.el('li-template-delete').disabled], [false, false]);
    const draft = p.read();
    assert.equal(edited === 'li-note-text' ? draft.text : draft.name, 'Second revision');
    await p.save(draft.name, draft.text);
    assert.equal((await w.stored()).find(t => t.name === draft.name).text, draft.text, 'the retry saves the latest draft');
  }
});

test('a failed save keeps the draft, says why and gives the buttons back; nothing is listed as saved', async () => {
  const w = world();
  const [p, other] = [await w.open(), await w.open()];
  p.gate.fail = 'fixture storage failure';
  await p.save('Failed save', 'Keep this unsaved draft');
  assert.match(p.el('li-status-text').textContent, /Could not save the note: fixture storage failure/);
  assert.equal(p.read().text, 'Keep this unsaved draft');
  assert.deepEqual([p.el('li-note-save').disabled, p.el('li-template-delete').disabled], [false, false]);
  assert.ok(!other.read().names.includes('Failed save'));
});

test('a saved note chosen while a save is in flight keeps its own "Loaded" line and its text', async () => {
  const w = world();
  const p = await w.open();
  await p.save('Intro', 'Hello {name}');
  let release;
  p.gate.hold = new Promise(resolve => { release = resolve; });
  await p.fire('li-note-name', 'input', 'Rev');
  await p.fire('li-note-text', 'input', 'Rev text');
  const saving = p.fire('li-note-save', 'click');
  await settle(20);
  await p.select('Intro');
  p.gate.hold = null;
  release();
  await saving;
  await settle(50);
  assert.equal(p.el('li-status-text').textContent, 'Loaded "Intro".');
  assert.deepEqual([p.read().selected, p.read().text], ['Intro', 'Hello {name}']);
  assert.ok((await w.stored()).some(t => t.name === 'Rev'), 'the save itself went through');
});

test('the panel looks again when its window is focused or the page shown (a change it did not hear)', async () => {
  const w = world();
  const [a, deaf] = [await w.open(), await w.open({listen: false})];
  await a.save('Focus note', 'one');
  assert.ok(!deaf.read().names.includes('Focus note'));
  await deaf.dispatch('focus');
  assert.ok(deaf.read().names.includes('Focus note'));
  await a.save('Shown note', 'two');
  await deaf.dispatch('pageshow');
  assert.ok(deaf.read().names.includes('Shown note'));
});

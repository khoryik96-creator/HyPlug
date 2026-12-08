// Connect + note's saved notes and wiring (1.16.0), a port of Kano's
// li_note_template_tests.js: the template helpers (trimmed, one per name in
// any case, sorted, blank names ignored), the worker's one-at-a-time saves,
// the panel's markup (the note limit an editable number, Auto-send off) and
// the injected run's own rules (the limit applied, the rail left alone, Send
// never clicked the multi-target way).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {browser, plain} from './browser.mjs';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const names = list => list.map(t => t.name).join('|');

test('saved notes: trimmed, the first of a name in any case kept, sorted; upsert and remove by name in any case', () => {
  const T = browser().context.hyplugLiTemplates;
  let list = T.normalize([{name: '  Recruiter Intro ', text: 'a'}, {name: 'recruiter intro', text: 'dupe'}, {name: '', text: 'no name'}, {name: 'Alumni', text: 'b'}]);
  assert.equal(names(list), 'Alumni|Recruiter Intro');
  assert.equal(list.find(t => t.name === 'Recruiter Intro').text, 'a');
  assert.equal(T.normalize(null).length, 0);
  list = T.upsert([], 'SAP Outreach', 'Hi {name}');
  assert.deepEqual([list.length, list[0].text], [1, 'Hi {name}']);
  list = T.upsert(list, 'sap outreach', 'Updated body');
  assert.deepEqual([list.length, list[0].name, list[0].text], [1, 'SAP Outreach', 'Updated body']);
  list = T.upsert(list, 'Second', 'another');
  assert.equal(names(T.upsert(list, '   ', 'ignored')), 'SAP Outreach|Second', 'a blank name changes nothing');
  assert.equal(names(T.remove(list, 'SECOND')), 'SAP Outreach');
});

test('the worker saves one at a time: two panels saving at once both keep their note; select and delete; a failed write is no "Saved"', async () => {
  const b = browser();
  const store = b.context.chrome.storage.local;
  await store.set({hyplugLiNoteTemplates: [{name: 'Existing', text: 'older note', updatedAt: ''}]});
  const mutate = operation => b.sendFrom({action: 'connectTemplates', args: {operation}}, PANEL).then(plain);
  const results = await Promise.all([mutate({type: 'save', name: 'Alpha', text: 'one'}), mutate({type: 'save', name: 'Beta', text: 'two'})]);
  assert.ok(results.every(r => r.result?.ok), JSON.stringify(results));
  const saved = async key => plain((await store.get(key))[key]);
  assert.equal(names(await saved('hyplugLiNoteTemplates')), 'Alpha|Beta|Existing');
  await mutate({type: 'save', name: 'alpha', text: 'updated'});
  assert.equal(await saved('hyplugLiSelectedTemplate'), 'Alpha', 'the saved name as first written is remembered');
  assert.equal((await saved('hyplugLiNoteTemplates')).find(t => t.name === 'Alpha').text, 'updated');
  await mutate({type: 'select', name: 'Beta'});
  await mutate({type: 'delete', name: 'Alpha'});
  assert.equal(await saved('hyplugLiSelectedTemplate'), 'Beta', 'deleting another note keeps the choice');
  await mutate({type: 'delete', name: 'Beta'});
  assert.equal(await saved('hyplugLiSelectedTemplate'), '', 'the chosen note deleted: no choice');
  assert.match((await mutate({type: 'select', name: 'missing'})).error, /no longer exists/);
  assert.match((await mutate({type: 'save', name: '  '})).error, /Enter a name/);
  const set = store.set;
  store.set = async () => { store.set = set; throw Error('QUOTA_BYTES quota exceeded'); };
  const failed = await mutate({type: 'save', name: 'Lost', text: 'not kept'});
  assert.ok(failed.error && !failed.result, 'a write that failed is never "Saved"');
  assert.ok(!(await saved('hyplugLiNoteTemplates')).some(t => t.name === 'Lost'));
  assert.equal((await mutate({type: 'save', name: 'Recovered', text: 'ok'})).result.ok, true, 'one failure does not hold up the next');
});

test("the panel's Connect section: every control, the note limit an editable number (300), Auto-send off", () => {
  const html = read('panel.html');
  for (const id of ['li-note-text', 'li-note-count', 'li-note-name', 'li-note-save', 'li-template-select', 'li-template-delete', 'li-connect-btn', 'li-status', 'li-note-cap',
    'li-autosend', 'li-stop', 'li-daily', 'li-weekly', 'li-gap', 'li-defaults', 'li-clear', 'li-counts', 'li-stopday']) {
    assert.ok(html.includes(`id="${id}"`), id);
  }
  assert.match(html, /id="li-note-cap" type="number" min="1" max="3000" step="1" value="300"/);
  assert.match(html, /<textarea id="li-note-text"[^>]*maxlength="300"/);
  assert.ok(!/id="li-autosend"[^>]*\bchecked\b/.test(html), 'Auto-send is off until turned on');
  for (const id of ['li-daily', 'li-weekly', 'li-gap']) assert.ok(!new RegExp(`id="${id}"[^>]*\\bmax=`).test(html), `${id} has no maximum`);
  assert.ok(read('connect/panellimits.js').includes('LinkedIn may restrict accounts'), 'the note while a limit is looser than its default');
  assert.match(html, /<label class="li-switch" for="li-autosend" title="Off: you press Send on LinkedIn\. On: the companion presses it, once\.">/, 'Auto-send explains itself in a tooltip');
  assert.match(html, /id="li-template-delete"[^>]*title="Delete the selected saved note"><svg[^]*?<span class="sr">Delete<\/span>/, 'Delete is a trash icon, named for screen readers');
  assert.match(html, /title="\{name\}: first name; \{fullname\}: full name; \{last\}: last name, from the profile\.">Use <code>\{name\}<\/code> · <code>\{fullname\}<\/code> · <code>\{last\}<\/code>/, 'the token hint, each explained in its tooltip');
});

test('the injected run keeps the limit, the rail and the one Send', () => {
  const page = read('connect/page.js'), find = read('connect/find.js'), send = read('connect/send.js'), panel = read('connect/panel.js');
  assert.match(page, /const noteCap = Math\.max\(1, Math\.min\(3000/);
  assert.ok(page.includes('resolvedNote.slice(0, noteCap)'), 'the note is cut at the limit');
  assert.ok(read('connect/dom.js').includes("closest('aside, .scaffold-layout__aside')") && find.includes('inSuggestionRail'), 'never the rail');
  assert.ok(!/fireClick\(\s*(send|button)\s*\)/.test(page + send), 'Send is never pressed the multi-target way');
  assert.ok(page.includes("const autoSend = !!(opts && opts.autoSend)"), 'Send only with Auto-send');
  assert.ok(panel.includes("$('li-note-text').maxLength = cap"), 'the limit stops typing');
  assert.match(panel, /globalThis\.confirm\(`Delete the saved note/);
});

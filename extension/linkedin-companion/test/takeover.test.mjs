// No reload after an update (1.21.0), on the page's side: a copy of
// whatsapp.js or linkedinmessages.js put into a tab already open (opentabs.js)
// takes the place of the copy Chrome cut off from the companion, which clears
// itself away, and nothing shows twice. In a real tab each copy runs in its own
// world; here they share one window, so a copy's connection to the companion is
// the chrome.runtime it started with.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {app} from './browser.mjs';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const whatsapp = read('whatsapp.js'), photos = read('photospdf.js'), linkedin = read('linkedinfind.js') + '\n;\n' + read('linkedinmessages.js'); // as the manifest puts them in
const wait = ms => new Promise(resolve => { setTimeout(resolve, ms); });

/** A connection to the companion; cut() is Chrome cutting it off (an update or reload). */
function runtime(answer = async () => ({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'})) {
  const sent = [];
  const r = {id: 'companion', sendMessage: async m => { sent.push(m); return answer(m); }, sent};
  r.cut = () => { delete r.id; r.sendMessage = () => { throw new Error('Extension context invalidated.'); }; };
  return r;
}

/** Runs a copy of a page script in the window, with its own connection. */
function run(w, sources, r) {
  w.chrome = {runtime: r};
  for (const s of sources) w.eval(s);
}

// ---- WhatsApp Web.

function chat() {
  const dom = new JSDOM(`<div id="app"><div id="main"><header><span dir="auto" title="Siti Aminah">Siti Aminah</span></header>
    <div data-id="false_60123456789@c.us_BBB"><div><img src="blob:https://web.whatsapp.com/pic-1"></div></div>
    <div data-id="false_60123456789@c.us_CCC"><div><span data-icon="document-PDF-icon"></span><span title="Siti_Aminah_CV.pdf">Siti_Aminah_CV.pdf</span>
      <div role="button"><span data-icon="audio-download"></span></div></div></div>
  </div></div>`, {url: 'https://web.whatsapp.com/', runScripts: 'outside-only'});
  const w = dom.window;
  w.fetch = async () => ({blob: async () => new w.Blob(['%PDF-1.7'], {type: 'application/pdf'})});
  return w;
}
const whatsappCopy = (w, r) => run(w, [photos, whatsapp], r);
const newestWhatsApp = w => w.document.documentElement.getAttribute('data-hyplug-whatsapp-companion');
const count = (w, sel) => w.document.querySelectorAll(sel).length;
const rows = w => [...w.document.querySelectorAll('#main [data-id]')];

test('an update while WhatsApp is open: the new copy takes over and the cut-off one clears its buttons, bar, alerts and style away', async () => {
  const w = chat();
  const old = runtime();
  whatsappCopy(w, old);
  const oldCopy = newestWhatsApp(w);
  assert.ok(oldCopy, 'the page knows its copy');
  old.cut();
  const now = runtime();
  whatsappCopy(w, now);
  const copy = newestWhatsApp(w);
  assert.notEqual(copy, oldCopy);
  assert.equal(count(w, `[data-hyplug-copy="${oldCopy}"]`), 0, 'nothing of the old copy is left');
  for (const row of rows(w)) {
    const acts = row.querySelectorAll('.hyplug-acts');
    assert.equal(acts.length, 1, 'one set of buttons under each file');
    assert.equal(acts[0].getAttribute('data-hyplug-copy'), copy);
  }
  assert.deepEqual([count(w, '.hyplug-toasts'), count(w, '.hyplug-bar'), count(w, 'style[data-hyplug-copy]')], [1, 1, 1]);
  assert.equal(w.hyplugWhatsApp.copy, copy);
  // Import CV works with no reload: through the new copy's connection.
  const btn = w.document.querySelector('[data-id$="_BBB"] [data-what="cv"]');
  btn.click();
  await wait(50);
  assert.deepEqual([now.sent.length, now.sent[0]?.action], [1, 'whatsappImport']);
  assert.equal(btn.dataset.state, 'done');
  assert.doesNotMatch(btn.textContent, /Reload WhatsApp/);
});

test('after the take-over, a message WhatsApp draws again gets one set of buttons, never the old copy\'s too', async () => {
  const w = chat();
  const old = runtime();
  whatsappCopy(w, old);
  old.cut();
  whatsappCopy(w, runtime());
  for (const acts of w.document.querySelectorAll('.hyplug-acts')) acts.remove(); // WhatsApp redraws the chat
  const row = w.document.createElement('div');
  row.setAttribute('data-id', 'false_60123456789@c.us_DDD');
  row.innerHTML = '<div><img src="blob:https://web.whatsapp.com/pic-2"></div>';
  w.document.querySelector('#main').append(row);
  await wait(450); // the page is looked at again at most every 400 ms
  const copy = newestWhatsApp(w);
  assert.ok(copy, 'the new copy runs');
  assert.deepEqual(rows(w).map(r => [...r.querySelectorAll('.hyplug-acts')].map(a => a.getAttribute('data-hyplug-copy'))), [[copy], [copy], [copy]],
    'one set under each, all the new copy\'s');
});

test('buttons of a companion from before 1.21.0 are replaced, and a copy still connected is never run twice', () => {
  const w = chat();
  // What an older companion left (unmarked): buttons under each file, its alerts and its bar.
  for (const row of rows(w)) row.insertAdjacentHTML('beforeend', '<div class="hyplug-acts"><a class="hyplug-btn" data-what="cv">Import CV</a></div>');
  w.document.body.insertAdjacentHTML('beforeend', '<div class="hyplug-toasts"></div><div class="hyplug-bar" hidden></div>');
  const now = runtime();
  whatsappCopy(w, now);
  whatsappCopy(w, now); // put in again while still connected
  const copy = newestWhatsApp(w);
  assert.deepEqual(rows(w).map(r => [...r.querySelectorAll('.hyplug-acts')].map(a => a.getAttribute('data-hyplug-copy'))), [[copy], [copy]]);
  assert.deepEqual([count(w, '.hyplug-toasts'), count(w, '.hyplug-bar'), count(w, 'style[data-hyplug-copy]')], [1, 1, 1]);
});

test('with no new copy (the worker could not put one in), the cut-off copy keeps its buttons, and a click says to reload WhatsApp', async () => {
  const w = chat();
  const old = runtime();
  whatsappCopy(w, old);
  old.cut();
  w.chrome = {}; // Chrome takes chrome.runtime from the cut-off copy's world
  w.document.querySelector('#main').append(w.document.createElement('span')); // the page changes: looked at again
  await wait(450);
  const btn = w.document.querySelector('[data-id$="_BBB"] [data-what="cv"]');
  assert.ok(btn, 'its buttons stay');
  btn.click();
  await wait(50);
  assert.match(btn.textContent, /Reload WhatsApp \(press F5\)/);
});

// ---- LinkedIn messages.

const FILE = 'https://www.linkedin.com/dms/prv/vid/v2/D5606AQ_abc/messaging-attachmentFile/0/1734000000000?m=AQ';
function conversation() {
  const dom = new JSDOM(`<main><div class="msg-convo-wrapper"><h2 class="msg-entity-lockup__entity-title">Siti Aminah</h2>
    <ul class="msg-s-message-list"><li><div class="msg-s-event-listitem__attachment-item"><div class="ui-attachment">
      <p class="ui-attachment__filename">Siti_Aminah_CV.pdf</p>
      <a class="ui-attachment__download-button" href="${FILE}" aria-label="Download Siti_Aminah_CV.pdf">Download</a></div></div></li></ul></div>
  </main>`, {url: 'https://www.linkedin.com/messaging/thread/2-abc/', runScripts: 'outside-only'});
  return dom.window;
}
const newestLinkedIn = w => w.document.documentElement.getAttribute('data-hyplug-linkedin-companion');

test('an update while LinkedIn is open: the new copy\'s buttons replace the cut-off one\'s, which clears itself away', async () => {
  const w = conversation();
  const old = runtime();
  run(w, [linkedin], old);
  const oldCopy = newestLinkedIn(w);
  old.cut();
  const now = runtime();
  run(w, [linkedin], now);
  const copy = newestLinkedIn(w);
  assert.notEqual(copy, oldCopy);
  assert.equal(count(w, `[data-hyplug-copy="${oldCopy}"]`), 0, 'nothing of the old copy is left');
  const acts = [...w.document.querySelectorAll('.hyplug-li-acts')];
  assert.deepEqual(acts.map(a => a.getAttribute('data-hyplug-copy')), [copy], 'one set of buttons, the new copy\'s');
  assert.equal(count(w, 'style[data-hyplug-copy]'), 1);
  acts[0].querySelector('[data-what="cv"]').click();
  await wait(30);
  assert.deepEqual([now.sent.length, now.sent[0]?.action], [1, 'linkedinMessageImport']);
  assert.match(acts[0].querySelector('[data-what="cv"]').textContent, /Uploaded/);
  // LinkedIn draws the message again: still one set, the new copy's.
  acts[0].remove();
  await wait(300);
  assert.deepEqual([...w.document.querySelectorAll('.hyplug-li-acts')].map(a => a.getAttribute('data-hyplug-copy')), [copy]);
});

test('LinkedIn buttons of a companion from before 1.21.0 are replaced, not doubled', () => {
  const w = conversation();
  w.document.querySelector('.msg-s-event-listitem__attachment-item').insertAdjacentHTML('afterend',
    '<div class="hyplug-li-acts"><a class="hyplug-li-btn" data-what="cv">Import CV</a></div>');
  run(w, [linkedin], runtime());
  assert.ok(newestLinkedIn(w), 'the page knows its copy');
  assert.deepEqual([...w.document.querySelectorAll('.hyplug-li-acts')].map(a => a.getAttribute('data-hyplug-copy')), [newestLinkedIn(w)]);
});

test("HyPlug's newer page locations stay in use in a LinkedIn tab whose scripts are put in again while they run (a browser start)", async () => {
  const w = conversation();
  const r = runtime();
  // What the worker kept of HyPlug's answer: LinkedIn now draws a sent file as a.msg-file-v2.
  const kept = {version: 2, find: {'messages.link': ['a.msg-file-v2']}, off: [], at: 1};
  const storage = {local: {get: async () => ({hyplugPageLocations: kept})}, onChanged: {addListener() {}}};
  const copy = () => { w.chrome = {runtime: r, storage}; w.eval(linkedin); };
  copy();
  await wait(20);
  assert.deepEqual([...w.HyplugFind.list('messages.link')], ['a.msg-file-v2'], "HyPlug's page locations are used");
  copy(); // the worker's open-tabs pass (opentabs.js), with this copy still connected
  await wait(20);
  assert.deepEqual([...w.HyplugFind.list('messages.link')], ['a.msg-file-v2'], "still HyPlug's, not the companion's own");
  w.document.querySelector('ul').insertAdjacentHTML('beforeend',
    '<li><a class="msg-file-v2" href="https://media.licdn.com/v2/file/nurul-huda">Nurul_Huda_CV.pdf</a></li>');
  await wait(300);
  assert.ok(w.document.querySelector('a.msg-file-v2').nextElementSibling?.classList.contains('hyplug-li-acts'),
    'a file found only by HyPlug\'s newer place gets Import CV and Create job');
});

test("WhatsApp's own-page part, put in again, keeps a file's address once, not twice over", () => {
  const w = new JSDOM('<p></p>', {url: 'https://web.whatsapp.com/', runScripts: 'outside-only'}).window;
  const revoked = [];
  w.URL.revokeObjectURL = url => { revoked.push(url); };
  const keep = read('whatsappkeep.js');
  w.eval(keep);
  const kept = w.URL.revokeObjectURL;
  w.eval(keep); // the worker puts it into the open tab again after an update
  assert.equal(w.URL.revokeObjectURL, kept, 'wrapped once');
  w.URL.revokeObjectURL('blob:https://web.whatsapp.com/1');
  assert.deepEqual(revoked, ['blob:https://web.whatsapp.com/1'], 'let go at once while no file is being taken');
});

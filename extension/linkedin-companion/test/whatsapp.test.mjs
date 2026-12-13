// Import CV and Create job on WhatsApp Web (1.11.0): the page's buttons
// (whatsapp.js, on a stand-in chat) and the worker handing the file to HyPlug
// (whatsappimport.js, in the fake browser).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {app, browser, plain} from './browser.mjs';

const WA = 'https://web.whatsapp.com';
const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../whatsapp.js', import.meta.url), 'utf8');
const photos = readFileSync(new URL('../photospdf.js', import.meta.url), 'utf8');

// ---- The worker's side.

const file = {name: 'Siti_Aminah_CV.pdf', type: 'application/pdf', data: btoa('%PDF-1.7')};
const fromWhatsApp = (b, message) => b.send(message, WA);

test('a file from WhatsApp goes to the HyPlug tab, and its answer comes back', async () => {
  const b = browser({hyplug: (id, ask) => (ask.step === 'importReady' ? {ready: true} : ask.step === 'import' ? {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'} : undefined)});
  const answer = await fromWhatsApp(b, {action: 'whatsappImport', what: 'cv', key: 'false_60123456789@c.us_3EB0', file, chat: {name: 'Siti Aminah', number: '+60123456789'}});
  assert.deepEqual(plain(answer), {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'});
  const asked = b.calls.asked.find(a => a.step === 'import');
  assert.equal(asked.tabId, 1);
  assert.equal(asked.frameId, 0);
  assert.deepEqual(plain(asked.file), file);
  assert.deepEqual(plain(asked.chat), {name: 'Siti Aminah', number: '+60123456789'});
});

test('a job description opens Add job in HyPlug, its tab brought forward', async () => {
  const b = browser({hyplug: (id, ask) => (ask.step === 'importReady' ? {ready: true} : {opened: true, url: app + '/#/jobs'})});
  assert.deepEqual(plain(await fromWhatsApp(b, {action: 'whatsappImport', what: 'job', key: 'k', file, chat: {}})), {opened: true, url: app + '/#/jobs'});
  assert.deepEqual(b.calls.focused, [{tabId: 1}]);
});

test('says what to do without HyPlug open, with an older HyPlug tab, or with a file too big', async () => {
  const none = browser({origins: []});
  assert.match((await fromWhatsApp(none, {action: 'whatsappImport', what: 'cv', key: 'k', file, chat: {}})).error, /Open HyPlug in a tab/);
  const old = browser({hyplug: () => undefined});
  assert.match((await fromWhatsApp(old, {action: 'whatsappImport', what: 'cv', key: 'k', file, chat: {}})).error, /Sign in to HyPlug in its tab \(or refresh it\)/);
  const signedOut = browser({hyplug: (id, ask) => (ask.step === 'importReady' ? null : {status: 'created'})});
  assert.match((await fromWhatsApp(signedOut, {action: 'whatsappImport', what: 'cv', key: 'k', file, chat: {}})).error, /Sign in to HyPlug/);
  const steps = signedOut.calls.asked.map(a => a.step).filter(step => step !== 'pageLocations'); // its page locations: asked on start
  assert.deepEqual(steps, ['importReady'], 'passed over at once: the file is not sent to wait there');
  const big = browser({hyplug: () => ({status: 'created'})});
  const huge = {...file, data: 'A'.repeat(28 * 1024 * 1024)};
  assert.match((await fromWhatsApp(big, {action: 'whatsappImport', what: 'cv', key: 'k', file: huge, chat: {}})).error, /over 20 MB/);
  assert.equal(big.calls.asked.filter(a => a.step !== 'pageLocations').length, 0, 'not sent to HyPlug');
});

test('only WhatsApp Web itself may ask: another site is told to connect a HyPlug, and nothing is imported', async () => {
  const b = browser({hyplug: () => ({status: 'created'})});
  const answer = await b.send({action: 'whatsappImport', what: 'cv', key: 'k', file, chat: {}}, 'https://evil.test');
  assert.match(answer.error, /Connect this HyPlug first/);
  assert.equal(b.calls.asked.filter(a => a.step !== 'pageLocations').length, 0);
});

test("WhatsApp's download of the file is caught: stopped, taken off the list, its address handed to the page", async () => {
  const b = browser();
  const caught = fromWhatsApp(b, {action: 'whatsappCatchDownload'});
  b.download({id: 40, url: 'https://elsewhere.test/x.pdf'}); // not WhatsApp's: left alone
  b.download({id: 41, url: WA.replace('https', 'blob:https') + '/1234-abcd', filename: 'C:\\Users\\aina\\Downloads\\Siti CV.pdf'});
  assert.deepEqual(plain(await caught), {url: 'blob:' + WA + '/1234-abcd', name: 'Siti CV.pdf'});
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.deepEqual(b.done.cancelled, [41]);
  assert.deepEqual(b.done.erased, [41]);
});

test("after an update, WhatsApp Web's buttons run this version's files, not those an older companion registered", async () => {
  const older = () => [
    {id: 'whatsapp-keep', matches: [WA + '/*'], js: ['whatsappkeep.js'], world: 'MAIN', runAt: 'document_start'},
    {id: 'whatsapp', matches: [WA + '/*'], js: ['whatsapp.js'], runAt: 'document_idle'}, // 1.11: before photospdf.js
  ];
  const b = browser({allowed: [WA + '/*'], registered: older()});
  await b.installed('update');
  assert.deepEqual(plain(b.registered.find(r => r.id === 'whatsapp').js), ['photospdf.js', 'whatsapp.js']);
  assert.deepEqual(plain(b.registered.map(r => r.id)).sort(), ['whatsapp', 'whatsapp-keep']);
  // Turned off (Off takes the access back), an older registration left behind: nothing registered again.
  const taken = browser({registered: older()});
  await taken.installed('update');
  assert.deepEqual(plain(taken.registered.find(r => r.id === 'whatsapp').js), ['whatsapp.js']);
  // Never on: nothing registered.
  const never = browser();
  await never.installed('update');
  assert.deepEqual(never.registered, []);
});

test('after an update that dropped the registration, WhatsApp Web still allowed: its scripts are registered again', async () => {
  // Chrome may drop scripts registered at run time when the companion is updated or reloaded (the self-update reloads it).
  const b = browser({allowed: [WA + '/*']});
  await b.installed('update');
  assert.deepEqual(plain(b.registered.map(r => [r.id, r.js, r.world || 'ISOLATED', r.runAt])), [
    ['whatsapp-keep', ['whatsappkeep.js'], 'MAIN', 'document_start'],
    ['whatsapp', ['photospdf.js', 'whatsapp.js'], 'ISOLATED', 'document_idle'],
  ]);
  // Half of it gone: both made again, once each.
  const half = browser({allowed: [WA + '/*'], registered: [{id: 'whatsapp', matches: [WA + '/*'], js: ['photospdf.js', 'whatsapp.js'], runAt: 'document_idle'}]});
  await half.installed('update');
  assert.deepEqual(plain(half.registered.map(r => r.id)).sort(), ['whatsapp', 'whatsapp-keep']);
  // Already this version's: left as it is (not made again).
  const kept = plain(b.registered);
  const same = browser({allowed: [WA + '/*'], registered: kept.map(r => ({...r}))});
  const objects = [...same.registered];
  await same.installed('update');
  assert.deepEqual(same.registered.map((r, i) => r === objects[i]), [true, true], 'the same registrations, untouched');
  // A first install registers nothing: Use in WhatsApp Web in the popup does.
  const fresh = browser({allowed: [WA + '/*']});
  await fresh.installed('install');
  assert.deepEqual(fresh.registered, []);
});

// ---- The page's side: a stand-in for a WhatsApp Web chat.

function chat(sendMessage) {
  const dom = new JSDOM(`<div id="app"><div id="main"><header><span dir="auto" title="Siti Aminah">Siti Aminah</span></header>
    <div data-id="false_60123456789@c.us_AAA"><div><span>Hi Aina, here's my CV.</span></div></div>
    <div data-id="false_60123456789@c.us_BBB"><div><img src="blob:https://web.whatsapp.com/pic-1"></div></div>
    <div data-id="false_60123456789@c.us_CCC"><div><span data-icon="document-PDF-icon"></span><span title="Siti_Aminah_CV.pdf">Siti_Aminah_CV.pdf</span>
      <div role="button"><span data-icon="audio-download"></span></div></div></div>
    <div data-id="false_60123456789@c.us_EEE"><div><img src="blob:https://web.whatsapp.com/album-1"><img src="blob:https://web.whatsapp.com/album-2"><img src="blob:https://web.whatsapp.com/album-3"></div></div>
    <div data-id="false_60123456789@c.us_FFF"><div><img src="blob:https://web.whatsapp.com/pic-2"></div></div>
  </div></div>`, {url: WA + '/', runScripts: 'outside-only'});
  const w = dom.window;
  w.chrome = {runtime: {sendMessage}};
  w.fetch = async () => ({blob: async () => new w.Blob(['%PDF-1.7'], {type: 'application/pdf'})});
  w.eval(photos);
  // jsdom draws no pictures: each becomes a tiny stand-in JPEG; the PDF is the real one.
  w.hyplugPhotosPdf.asJpeg = async () => ({jpeg: new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]), width: 800, height: 1100});
  w.eval(source);
  return w;
}
const settle = () => new Promise(resolve => { setTimeout(resolve, 260); });

test('Import CV and Create job under each file and picture, and only there', () => {
  const w = chat(async () => ({}));
  const rows = [...w.document.querySelectorAll('[data-id]')];
  assert.deepEqual(rows.map(r => r.querySelectorAll('.hyplug-btn').length), [0, 3, 2, 2, 3], 'not under a plain message');
  assert.deepEqual([...rows[1].querySelectorAll('.hyplug-btn')].map(b => b.textContent), ['Import CV', 'Create job', '＋ Add to one CV']);
  assert.deepEqual([...rows[2].querySelectorAll('.hyplug-btn')].map(b => b.textContent), ['Import CV', 'Create job'], 'a document: no picking');
  assert.deepEqual([...rows[3].querySelectorAll('.hyplug-btn')].map(b => b.textContent), ['Import CV (3 pictures)', 'Create job'], 'an album: all its photos');
});

test("one click imports the picture: the chat's name and number go with it, and the button and an alert give the link", async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}; });
  const btn = w.document.querySelectorAll('[data-id]')[1].querySelector('[data-what="cv"]');
  btn.click();
  assert.equal(btn.dataset.state, 'busy');
  await settle();
  assert.equal(sent[0].action, 'whatsappImport');
  assert.deepEqual(plain(sent[0].chat), {name: 'Siti Aminah', number: '+60123456789'});
  assert.equal(atob(sent[0].file.data), '%PDF-1.7');
  assert.equal(btn.dataset.state, 'done');
  assert.equal(btn.textContent, '✓ Uploaded · Siti Aminah ↗');
  assert.equal(btn.getAttribute('href'), app + '/#/candidates/cand_1');
  assert.equal(btn.parentElement.querySelector('[data-what="job"]').hidden, true, 'imported as a CV: Create job no longer offered');
  const alert = w.document.querySelector('.hyplug-toast');
  assert.match(alert.textContent, /Siti Aminah in HyPlug/);
  assert.equal(alert.querySelector('a').getAttribute('href'), app + '/#/candidates/cand_1');
});

test("a document is taken through WhatsApp's own download, caught by the companion", async () => {
  const sent = [];
  const w = chat(async m => {
    sent.push(m.action);
    return m.action === 'whatsappCatchDownload' ? {url: 'blob:https://web.whatsapp.com/doc-1', name: 'Siti_Aminah_CV.pdf'} : {status: 'duplicate', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'};
  });
  const row = w.document.querySelectorAll('[data-id]')[2];
  let downloaded = 0;
  row.querySelector('[role="button"]').addEventListener('click', () => { downloaded++; });
  const btn = row.querySelector('[data-what="cv"]');
  btn.click();
  await settle();
  await settle();
  assert.deepEqual(sent, ['whatsappCatchDownload', 'whatsappImport'], 'the catch is asked for before the click');
  assert.equal(downloaded, 1, "WhatsApp's download arrow clicked once");
  assert.equal(btn.textContent, '✓ Already in HyPlug · Siti Aminah ↗');
});

test('the file keeps its own name: never the "5 pages" under it, and the chat\'s when WhatsApp shows none', async () => {
  // The download's name is not known yet when it is caught (Chrome says so later): the bubble's is used.
  const sentName = async shown => {
    let name = null;
    const w = chat(async m => {
      if (m.action === 'whatsappImport') name = m.file.name;
      return m.action === 'whatsappCatchDownload' ? {url: 'blob:https://web.whatsapp.com/doc-1', name: ''} : {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'};
    });
    const row = w.document.querySelectorAll('[data-id]')[2];
    row.innerHTML = `<div><span data-icon="document-PDF-icon"></span><span title="5 pages">5 pages</span>${shown}<span>PDF • 120 kB</span>
      <div role="button"><span data-icon="audio-download"></span></div></div>`;
    await settle();
    await settle();
    row.querySelector('[data-what="cv"]').click();
    await settle();
    await settle();
    return name;
  };
  assert.equal(await sentName('<span dir="auto">Siti_Aminah_CV.pdf</span>'), 'Siti_Aminah_CV.pdf');
  assert.equal(await sentName(''), 'CV from Siti Aminah on WhatsApp.pdf');
  assert.equal(await sentName('<span dir="auto">Ahmad.Ali</span><span>Apply at jobstreet.com</span>'), 'CV from Siti Aminah on WhatsApp.pdf',
    'a sender or a caption with a dot is no file\'s name');
});

test('a failure says why on the button and in a red alert', async () => {
  const w = chat(async () => ({error: 'Your role cannot import CVs in HyPlug.'}));
  const btn = w.document.querySelectorAll('[data-id]')[1].querySelector('[data-what="cv"]');
  btn.click();
  await settle();
  assert.equal(btn.dataset.state, 'failed');
  assert.match(btn.textContent, /Your role cannot import CVs/);
  assert.ok(w.document.querySelector('.hyplug-toast.bad'));
});

test('a message WhatsApp draws again gets its buttons back, an imported one still green with its link', async () => {
  const w = chat(async () => ({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}));
  const row = w.document.querySelectorAll('[data-id]')[1];
  row.querySelector('[data-what="cv"]').click();
  await settle();
  row.innerHTML = '<div><img src="blob:https://web.whatsapp.com/pic-1"></div>'; // redrawn as the chat scrolls
  await settle();
  await settle();
  const btn = row.querySelector('[data-what="cv"]');
  assert.equal(btn.textContent, '✓ Uploaded · Siti Aminah ↗');
  assert.equal(btn.getAttribute('href'), app + '/#/candidates/cand_1');
  assert.equal(row.querySelector('[data-what="job"]').hidden, true);
});

test("WhatsApp's blob: addresses are kept a minute only while a file is being taken, not all the time", async () => {
  const keep = readFileSync(new URL('../whatsappkeep.js', import.meta.url), 'utf8');
  let ask;
  const revoked = [];
  const w = chat(m => (m.action === 'whatsappCatchDownload' ? new Promise(resolve => { ask = resolve; }) : Promise.resolve({status: 'created'})));
  w.URL.revokeObjectURL = u => { revoked.push(u); };
  w.eval(keep); // WhatsApp's own page, at its start
  w.URL.revokeObjectURL('blob:https://web.whatsapp.com/thumb-1');
  assert.deepEqual(revoked, ['blob:https://web.whatsapp.com/thumb-1'], 'a thumbnail WhatsApp lets go: let go at once');
  w.document.querySelectorAll('[data-id]')[2].querySelector('[data-what="cv"]').click();
  await settle();
  w.URL.revokeObjectURL('blob:https://web.whatsapp.com/doc-9'); // the file being downloaded
  assert.equal(revoked.length, 1, 'while the companion takes the file: kept, to be read');
  ask({url: 'blob:https://web.whatsapp.com/doc-9', name: 'CV.pdf'});
  await settle();
  w.URL.revokeObjectURL('blob:https://web.whatsapp.com/thumb-2');
  assert.deepEqual(revoked.at(-1), 'blob:https://web.whatsapp.com/thumb-2', 'taken: let go at once again');
  w.close(); // the kept address's minute
});

test('a document WhatsApp already has (no download arrow): the file itself is clicked to hand it over', async () => {
  const w = chat(async m => (m.action === 'whatsappCatchDownload' ? {url: 'blob:https://web.whatsapp.com/doc-2', name: 'CV.pdf'} : {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}));
  const row = w.document.querySelectorAll('[data-id]')[2];
  row.querySelector('[data-icon="audio-download"]').parentElement.remove();
  row.firstElementChild.setAttribute('role', 'button');
  let opened = 0;
  row.firstElementChild.addEventListener('click', e => { if (!e.target.closest('.hyplug-acts')) opened++; });
  row.querySelector('[data-what="cv"]').click();
  await settle();
  await settle();
  assert.equal(opened, 1);
  assert.equal(row.querySelector('[data-what="cv"]').dataset.state, 'done');
});

test("a PDF WhatsApp opens in its viewer: the viewer's download is pressed and the viewer closed, one click on Import CV", async () => {
  let handOver;
  const sent = [];
  const w = chat(m => {
    sent.push(m.action);
    if (m.action === 'whatsappCatchDownload') return new Promise(resolve => { handOver = resolve; });
    return Promise.resolve({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'});
  });
  const doc = w.document;
  // Already downloaded (no arrow): clicking the file opens WhatsApp's viewer, outside the chat.
  const row = doc.querySelectorAll('[data-id]')[2];
  row.querySelector('[data-icon="audio-download"]').parentElement.remove();
  row.firstElementChild.setAttribute('role', 'button');
  const pressed = [];
  row.firstElementChild.addEventListener('click', e => {
    if (e.target.closest('.hyplug-acts')) return;
    const viewer = doc.createElement('div');
    viewer.innerHTML = '<div role="button" aria-label="Download"><span data-icon="download"></span></div><div role="button" aria-label="Close"><span data-icon="x-viewer"></span></div>';
    viewer.querySelector('[aria-label="Download"]').addEventListener('click', () => { pressed.push('download'); handOver({url: 'blob:https://web.whatsapp.com/doc-3', name: 'CV.pdf'}); });
    viewer.querySelector('[aria-label="Close"]').addEventListener('click', () => { pressed.push('close'); viewer.remove(); });
    doc.getElementById('app').append(viewer);
  });
  const btn = row.querySelector('[data-what="cv"]');
  btn.click();
  assert.equal(btn.textContent, 'Getting the file from WhatsApp…', 'says what it is doing');
  for (let i = 0; i < 4 && btn.dataset.state !== 'done'; i++) await settle();
  assert.deepEqual(pressed, ['download', 'close'], "the viewer's own download, then closed");
  assert.deepEqual(sent, ['whatsappCatchDownload', 'whatsappImport']);
  assert.equal(btn.textContent, '✓ Uploaded · Siti Aminah ↗');
});

test("says so when WhatsApp's viewer stays open after the file is taken, and not when it is only hidden", async () => {
  for (const visible of [true, false]) {
    let handOver;
    const w = chat(m => (m.action === 'whatsappCatchDownload' ? new Promise(resolve => { handOver = resolve; })
      : Promise.resolve({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'})));
    const doc = w.document;
    const row = doc.querySelectorAll('[data-id]')[2];
    row.querySelector('[data-icon="audio-download"]').parentElement.remove();
    row.firstElementChild.setAttribute('role', 'button');
    row.firstElementChild.addEventListener('click', e => {
      if (e.target.closest('.hyplug-acts')) return;
      const viewer = doc.createElement('div'); // a viewer with no Close WhatsApp's way: it stays
      viewer.innerHTML = '<div role="button" aria-label="Download"><span data-icon="download"></span></div>';
      const download = viewer.firstElementChild;
      download.getClientRects = () => (visible ? [{}] : []);
      download.addEventListener('click', () => { handOver({url: 'blob:https://web.whatsapp.com/doc-4', name: 'CV.pdf'}); });
      doc.getElementById('app').append(viewer);
    });
    row.querySelector('[data-what="cv"]').click();
    for (let i = 0; i < 6; i++) await settle();
    const said = [...doc.querySelectorAll('.hyplug-toast')].some(t => /viewer is still open/.test(t.textContent));
    assert.equal(said, visible, visible ? 'still shown: said' : 'hidden: nothing said');
  }
});

test('a second click while it is busy does nothing: one import', async () => {
  let answer;
  const sent = [];
  const w = chat(m => { sent.push(m); return new Promise(resolve => { answer = resolve; }); });
  const btn = w.document.querySelectorAll('[data-id]')[1].querySelector('[data-what="cv"]');
  btn.click();
  await settle();
  btn.click();
  btn.click();
  assert.equal(btn.textContent, 'Uploading to HyPlug…');
  answer({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'});
  await settle();
  assert.equal(sent.length, 1);
});

test('the buttons line up under the bubble, on its side, measured once at a width (WhatsApp stays smooth)', async () => {
  const w = chat(async () => ({}));
  const doc = w.document;
  const main = doc.getElementById('main');
  let width = 1000, measured = 0;
  Object.defineProperty(main, 'clientWidth', {get: () => width});
  const rect = (left, right) => ({left, right, width: right - left, top: 0, bottom: 20, height: 20});
  w.Element.prototype.getBoundingClientRect = function () {
    measured++;
    if (this.matches('[data-id]')) return rect(0, width);
    if (this.matches('img')) return this.closest('[data-id="false_60123456789@c.us_BBB"]') ? rect(80, 380) : rect(width - 380, width - 80);
    return rect(0, width); // the row's inner box: as wide as the row
  };
  const shift = () => new Promise(resolve => { setTimeout(resolve, 450); });
  doc.body.append(doc.createElement('i')); // a change: WhatsApp's page is looked at again
  await shift();
  const acts = doc.querySelector('[data-id="false_60123456789@c.us_BBB"] > .hyplug-acts');
  assert.equal(acts.dataset.side, 'in');
  assert.equal(acts.style.marginLeft, '80px');
  const sent = doc.querySelector('[data-id="false_60123456789@c.us_FFF"] > .hyplug-acts');
  assert.equal(sent.dataset.side, 'out', "a sent message's buttons on the right");
  assert.equal(sent.style.marginRight, '80px');
  measured = 0;
  doc.body.append(doc.createElement('i'));
  await shift();
  assert.equal(measured, 0, 'the same width: nothing measured again');
  width = 800;
  doc.body.append(doc.createElement('i'));
  await shift();
  assert.ok(measured > 0, 'a new width: lined up again');
});

/** The pages of a PDF the companion made (counted from its page objects). */
const pagesOf = base64 => (atob(base64).match(/\/Type \/Page /g) || []).length;

test("Import CV on an album takes all its photos as one CV: one PDF, a page each", async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}; });
  w.document.querySelectorAll('[data-id]')[3].querySelector('[data-what="cv"]').click();
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].file.type, 'application/pdf');
  assert.match(sent[0].file.name, /^WhatsApp pictures \d{4}-\d{2}-\d{2} \(3 pages\)\.pdf$/);
  assert.equal(pagesOf(sent[0].file.data), 3);
});

test('Create job on an album with photos not drawn says a job description would miss pages, not a CV', async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created'}; });
  const doc = w.document;
  const row = doc.createElement('div');
  row.setAttribute('data-id', 'false_60123456789@c.us_HHH');
  row.innerHTML = `<div>${[1, 2, 3, 4].map(i => `<div><img src="blob:https://web.whatsapp.com/jd-${String(i)}"></div>`).join('')}<div><div>+2</div></div></div>`;
  doc.getElementById('main').append(row);
  await settle();
  await settle();
  const real = w.setTimeout;
  w.setTimeout = (f, ms, ...rest) => real(f, ms === 8000 ? 0 : ms, ...rest);
  row.querySelector('[data-what="job"]').click();
  await new Promise(resolve => { setTimeout(resolve, 20); });
  assert.equal(sent.length, 0, 'nothing sent');
  const said = doc.querySelector('.hyplug-toast.bad').textContent;
  assert.match(said, /only 4 of this album's 6 photos here, so a job description made from them would miss pages\. Ask for the job description as a document/);
  assert.doesNotMatch(said, /CV/);
  w.setTimeout = real;
});

test('an album of more photos than WhatsApp draws ("+2" on its last tile) is not imported with pages missing', async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created'}; });
  const doc = w.document;
  const row = doc.createElement('div');
  row.setAttribute('data-id', 'false_60123456789@c.us_GGG');
  row.innerHTML = `<div>${[1, 2, 3, 4].map(i => `<div><img src="blob:https://web.whatsapp.com/big-${String(i)}"></div>`).join('')}<div><div>+2</div></div></div>`;
  doc.getElementById('main').append(row);
  await settle();
  await settle();
  const btn = row.querySelector('[data-what="cv"]');
  // Said before any click: all its photos counted, not the 4 drawn, and that it cannot be imported.
  assert.equal(btn.textContent, "Can't import: only 4 of 6 pictures shown");
  assert.equal(btn.dataset.short, 'true');
  assert.match(btn.title, /only 4 of this album's 6 photos.*Ask for the CV as a document/);
  // Clicked anyway: the reason, and nothing imported; then the button says it again (not a plain "Import CV").
  const real = w.setTimeout;
  w.setTimeout = (f, ms, ...rest) => real(f, ms === 8000 ? 0 : ms, ...rest);
  btn.click();
  await new Promise(resolve => { setTimeout(resolve, 20); });
  assert.equal(sent.length, 0, 'nothing imported');
  assert.match(doc.querySelector('.hyplug-toast.bad').textContent, /only 4 of this album's 6 photos/);
  await settle();
  assert.equal(btn.dataset.state, undefined);
  assert.equal(btn.textContent, "Can't import: only 4 of 6 pictures shown");
  w.setTimeout = real;
});

test('separate photos picked with "Add to one CV" are imported together from the bar, in the chat\'s order', async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}; });
  const rows = w.document.querySelectorAll('[data-id]');
  const bar = w.document.querySelector('.hyplug-bar');
  assert.equal(bar.hidden, true);
  rows[4].querySelector('[data-what="pick"]').click(); // the later one first: the chat's order still wins
  rows[1].querySelector('[data-what="pick"]').click();
  assert.equal(bar.hidden, false);
  assert.match(bar.textContent, /2 pictures picked.*Import 2 pictures as one CV/);
  bar.querySelector('.go').click();
  await settle();
  assert.equal(sent.length, 1, 'one import');
  assert.equal(sent[0].key, 'picked:false_60123456789@c.us_BBB,false_60123456789@c.us_FFF');
  assert.equal(pagesOf(sent[0].file.data), 2);
  assert.equal(bar.hidden, true, 'done: the picks cleared');
  assert.equal(rows[1].querySelector('[data-what="cv"]').textContent, '✓ Uploaded · Siti Aminah ↗');
  assert.match(w.document.querySelector('.hyplug-toast').textContent, /From 2 pictures/);
});

test('a picked photo WhatsApp draws again stays picked, and is imported with the others', async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}; });
  const doc = w.document;
  doc.querySelectorAll('[data-id]')[1].querySelector('[data-what="pick"]').click();
  doc.querySelectorAll('[data-id]')[4].querySelector('[data-what="pick"]').click();
  // Scrolling (or another chat and back): WhatsApp draws the first photo's message anew.
  const old = doc.querySelectorAll('[data-id]')[1];
  const fresh = old.cloneNode(false);
  fresh.innerHTML = '<div><img src="blob:https://web.whatsapp.com/pic-1"></div>';
  old.replaceWith(fresh);
  await settle();
  await settle();
  const pick = fresh.querySelector('[data-what="pick"]');
  assert.equal(pick.getAttribute('aria-pressed'), 'true', 'shown as picked');
  assert.equal(pick.textContent, '✓ Picked');
  const bar = doc.querySelector('.hyplug-bar');
  assert.match(bar.textContent, /2 pictures picked/);
  bar.querySelector('.go').click();
  await settle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, 'picked:false_60123456789@c.us_BBB,false_60123456789@c.us_FFF');
  assert.equal(pagesOf(sent[0].file.data), 2, 'both pages');
});

test('a picked photo no longer in the page: nothing is imported, and it is said', async () => {
  const sent = [];
  const w = chat(async m => { sent.push(m); return {status: 'created'}; });
  const doc = w.document;
  doc.querySelectorAll('[data-id]')[1].querySelector('[data-what="pick"]').click();
  doc.querySelectorAll('[data-id]')[4].querySelector('[data-what="pick"]').click();
  doc.querySelectorAll('[data-id]')[1].remove(); // scrolled far away: WhatsApp drew it out of the page
  await settle();
  const bar = doc.querySelector('.hyplug-bar');
  assert.match(bar.textContent, /2 pictures picked/, 'still picked');
  bar.querySelector('.go').click();
  await settle();
  assert.equal(sent.length, 0, 'not a CV with a page missing');
  assert.match(doc.querySelector('.hyplug-toast.bad').textContent, /1 picked picture is not in the open chat/);
  assert.equal(bar.hidden, false);
});

test('a pick can be taken back, and Clear drops them all', () => {
  const w = chat(async () => ({}));
  const rows = w.document.querySelectorAll('[data-id]');
  const bar = w.document.querySelector('.hyplug-bar');
  const pick = rows[1].querySelector('[data-what="pick"]');
  pick.click();
  assert.equal(pick.textContent, '✓ Picked');
  pick.click();
  assert.equal(bar.hidden, true);
  pick.click();
  rows[4].querySelector('[data-what="pick"]').click();
  bar.querySelector('.clear').click();
  assert.equal(bar.hidden, true);
  assert.equal(pick.getAttribute('aria-pressed'), 'false');
});

test('the PDF made from photos is well formed: every object where its index says', () => {
  const ctx = {TextEncoder, Uint8Array, String, Math, Error};
  ctx.globalThis = ctx;
  const vm = createRequire(import.meta.url)('node:vm');
  vm.runInNewContext(photos, ctx);
  const jpeg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]);
  const pdf = Buffer.from(ctx.hyplugPhotosPdf.photosPdf([{jpeg, width: 800, height: 1100}, {jpeg, width: 1200, height: 900}])).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4\n') && pdf.endsWith('%%EOF\n'));
  const xref = Number(/startxref\n(\d+)/.exec(pdf)[1]);
  const offsets = pdf.slice(xref).match(/^\d{10} 00000 n $/gm).map(l => Number(l.slice(0, 10)));
  offsets.forEach((at, i) => { assert.ok(pdf.startsWith(`${i + 1} 0 obj`, at), `object ${i + 1}`); });
  assert.match(pdf, /\/MediaBox \[0 0 595 818\]/, 'A4-wide, in the photo\'s proportions');
  assert.throws(() => ctx.hyplugPhotosPdf.photosPdf([]));
});

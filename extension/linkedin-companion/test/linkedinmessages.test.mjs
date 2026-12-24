// Import CV and Create job in LinkedIn messages (1.19.0), as on WhatsApp Web:
// the page's buttons (linkedinmessages.js, on a stand-in conversation) and the
// worker fetching the file from LinkedIn and handing it to HyPlug
// (linkedinmessagesimport.js, in the fake browser).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

import {app, browser, plain} from './browser.mjs';

const LI = 'https://www.linkedin.com';
const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../linkedinfind.js', import.meta.url), 'utf8') + '\n;\n' + readFileSync(new URL('../linkedinmessages.js', import.meta.url), 'utf8');
const FILE = LI + '/dms/prv/vid/v2/D5606AQ_abc/messaging-attachmentFile/0/1734000000000?m=AQ';

// ---- The worker's side.

const fromLinkedIn = (b, message, origin = LI) => b.sendFrom(message, {id: 'companion', tab: {id: 20, windowId: 7}, frameId: 0, origin});
const message = {action: 'linkedinMessageImport', what: 'cv', url: FILE, name: 'Siti_Aminah_CV.pdf', key: FILE, chat: {name: 'Siti Aminah'}};

function companion(fetched = new Response('%PDF-1.7', {headers: {'content-type': 'application/pdf'}})) {
  const got = [];
  const b = browser({fast: true, fetch: async (url, init) => { got.push({url, init}); return typeof fetched === 'function' ? fetched() : fetched; },
    hyplug: (tabId, ask) => (ask.step === 'importReady' ? {ready: true}
      : ask.step === 'import' ? (ask.what === 'job' ? {opened: true, url: app + '/#/jobs'} : {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}) : undefined)});
  return {b, got};
}

test("a LinkedIn message's file is fetched from LinkedIn with its sign-in and handed to HyPlug as from a LinkedIn message", async () => {
  const {b, got} = companion();
  const answer = await fromLinkedIn(b, message);
  assert.deepEqual(plain(answer), {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'});
  assert.equal(got[0].url, FILE);
  assert.equal(got[0].init.credentials, 'include', "with the recruiter's LinkedIn sign-in");
  const asked = b.calls.asked.find(a => a.step === 'import');
  assert.equal(asked.tabId, 1);
  assert.deepEqual([asked.from, asked.what, asked.file.name, asked.file.type, atob(asked.file.data)], ['linkedin-message', 'cv', 'Siti_Aminah_CV.pdf', 'application/pdf', '%PDF-1.7']);
  assert.deepEqual(plain(asked.chat), {name: 'Siti Aminah', number: ''});
});

test('only a file on LinkedIn, asked for by LinkedIn\'s own page', async () => {
  const {b, got} = companion();
  assert.match((await fromLinkedIn(b, {...message, url: 'https://evil.example/cv.pdf'})).error, /not on LinkedIn/);
  assert.match((await fromLinkedIn(b, {...message, url: 'http://www.linkedin.com/dms/x'})).error, /not on LinkedIn/);
  assert.equal(got.length, 0, 'nothing fetched');
  const elsewhere = await fromLinkedIn(b, message, 'https://evil.example');
  assert.equal(b.calls.asked.filter(a => a.step === 'import').length, 0, 'another site is never answered as LinkedIn');
  assert.notEqual(elsewhere?.status, 'created');
});

test('says why when LinkedIn does not hand the file over, or it is too big', async () => {
  assert.match((await fromLinkedIn(companion(new Response('no', {status: 403})).b, message)).error, /did not hand over the file/);
  assert.match((await fromLinkedIn(companion(new Response('')).b, message)).error, /empty file/);
  assert.match((await fromLinkedIn(companion(new Response(new Uint8Array(21 * 1024 * 1024))).b, message)).error, /over 20 MB/);
});

// ---- The page's side: a stand-in for a LinkedIn conversation (the messaging page) and a chat box.

function conversation(sendMessage) {
  const dom = new JSDOM(`<main>
    <div class="msg-convo-wrapper"><h2 class="msg-entity-lockup__entity-title">Siti Aminah</h2>
      <ul class="msg-s-message-list">
        <li><p class="msg-s-event-listitem__body">Hi Aina, here's my CV.</p></li>
        <li><div class="msg-s-event-listitem__attachment-item"><div class="ui-attachment">
          <p class="ui-attachment__filename">Siti_Aminah_CV.pdf</p><p class="ui-attachment__filesize">120 KB</p>
          <a class="ui-attachment__download-button" href="${FILE}" aria-label="Download Siti_Aminah_CV.pdf">Download</a></div></div></li>
        <li><a href="${LI}/in/siti-aminah/">Siti's profile</a></li>
        <li><div class="ui-attachment"><p class="ui-attachment__filename">holiday.mp4</p><a class="ui-attachment__download-button" href="${LI}/dms/prv/vid/2">Download</a></div></li>
      </ul></div>
    <div class="msg-overlay-conversation-bubble"><h2 class="msg-overlay-bubble-header__title">Ravi Kumar</h2>
      <div class="ui-attachment"><a href="${LI}/dms/prv/vid/3" download="Finance_Manager_JD.docx">Finance_Manager_JD.docx</a></div></div>
  </main>`, {url: LI + '/messaging/thread/2-abc/', runScripts: 'outside-only'});
  const w = dom.window;
  w.chrome = {runtime: {sendMessage}};
  w.eval(source);
  return w;
}
const settle = () => new Promise(resolve => { setTimeout(resolve, 20); });

test('Import CV and Create job under each CV or job description sent, and only there', () => {
  const w = conversation(async () => ({}));
  const acts = [...w.document.querySelectorAll('.hyplug-li-acts')];
  assert.equal(acts.length, 2, 'not under a profile link, a plain message or a video');
  assert.deepEqual([...acts[0].querySelectorAll('.hyplug-li-btn')].map(b => b.textContent), ['Import CV', 'Create job']);
  assert.ok(acts[0].previousElementSibling.matches('.msg-s-event-listitem__attachment-item'), 'right under the file');
  w.eval(source);
  assert.equal(w.document.querySelectorAll('.hyplug-li-acts').length, 2, 'run twice: once each');
});

test('one click imports the file with its conversation\'s name, and the button links to HyPlug', async () => {
  const sent = [];
  const w = conversation(async m => { sent.push(m); return {status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}; });
  const btn = w.document.querySelector('.hyplug-li-btn[data-what="cv"]');
  btn.click();
  assert.equal(btn.dataset.state, 'busy');
  await settle();
  assert.deepEqual(plain(sent[0]), {action: 'linkedinMessageImport', what: 'cv', url: FILE, name: 'Siti_Aminah_CV.pdf', key: FILE.slice(0, 200), chat: {name: 'Siti Aminah'}});
  assert.equal(btn.dataset.state, 'done');
  assert.equal(btn.textContent, '✓ Uploaded · Siti Aminah ↗');
  assert.equal(btn.getAttribute('href'), app + '/#/candidates/cand_1');
  assert.equal(btn.parentElement.querySelector('[data-what="job"]').hidden, true);
});

test('Create job in a chat box sends the job description with that chat\'s name; a failure says why and can be tried again', async () => {
  const sent = [];
  let answer = {error: 'Open HyPlug in a tab (signed in), then try again.'};
  const w = conversation(async m => { sent.push(m); return answer; });
  const btn = w.document.querySelectorAll('.hyplug-li-acts')[1].querySelector('[data-what="job"]');
  btn.click();
  await settle();
  assert.deepEqual([sent[0].what, sent[0].name, sent[0].chat.name], ['job', 'Finance_Manager_JD.docx', 'Ravi Kumar']);
  assert.equal(btn.dataset.state, 'failed');
  assert.match(btn.textContent, /Open HyPlug in a tab/);
  answer = {opened: true, url: app + '/#/jobs'};
  btn.click();
  await settle();
  assert.equal(btn.dataset.state, 'done');
  assert.equal(btn.textContent, '✓ Add job opened in HyPlug ↗');
});

// ---- Review of 1.19.0.

test('a redirect away from LinkedIn is not followed into HyPlug', async () => {
  const away = {ok: true, url: 'https://files.example/cv.pdf', headers: new Headers({'content-type': 'application/pdf'}), arrayBuffer: async () => new TextEncoder().encode('%PDF').buffer};
  const {b} = companion(() => away);
  assert.match((await fromLinkedIn(b, message)).error, /not on LinkedIn/);
  assert.equal(b.calls.asked.filter(a => a.step === 'import').length, 0);
});

test('LinkedIn tabs open before an install or update get the buttons too', async () => {
  const b = browser({fast: true, justLoaded: true, open: [{id: 30, url: LI + '/messaging/thread/2-abc/'}]});
  await b.installed('update');
  assert.deepEqual(b.calls.injected.filter(o => o.files.includes('linkedinmessages.js')).map(o => o.tabId), [30], 'only the LinkedIn tab');
});

test('buttons LinkedIn drops when it draws a message again come back, with what the file became', async () => {
  const w = conversation(async () => ({status: 'created', candidateName: 'Siti Aminah', url: app + '/#/candidates/cand_1'}));
  w.document.querySelector('.hyplug-li-btn[data-what="cv"]').click();
  await settle();
  for (const acts of w.document.querySelectorAll('.hyplug-li-acts')) acts.remove(); // LinkedIn redraws the list
  await new Promise(resolve => { setTimeout(resolve, 400); });
  const acts = [...w.document.querySelectorAll('.hyplug-li-acts')];
  assert.equal(acts.length, 2, 'back under both files');
  const cv = acts[0].querySelector('[data-what="cv"]');
  assert.equal(cv.dataset.state, 'done');
  assert.equal(cv.getAttribute('href'), app + '/#/candidates/cand_1');
});

test("on the messaging page, a file's conversation is its thread's, not another chat box's", async () => {
  const sent = [];
  const w = conversation(async m => { sent.push(m); return {status: 'created', url: app + '/#/candidates/cand_1'}; });
  w.document.querySelector('.msg-convo-wrapper').classList.remove('msg-convo-wrapper'); // its thread box not known
  w.document.querySelector('.hyplug-li-btn[data-what="cv"]').click();
  await settle();
  assert.equal(sent[0].chat.name, 'Siti Aminah', 'never Ravi Kumar, whose chat box is open too');
});

// ---- Since December 2026 LinkedIn shows a file sent as a Download button with no link (companion 1.22.1).

test("the download LinkedIn's button starts is caught: stopped, taken off the list, its address handed to the page", async () => {
  const b = browser();
  assert.deepEqual(plain(await fromLinkedIn(b, {action: 'linkedinMessageCatch'})), {armed: true}, 'ready before the page presses the button');
  const caught = fromLinkedIn(b, {action: 'linkedinMessageCaught'});
  b.download({id: 50, url: 'https://elsewhere.test/x.pdf'}); // not LinkedIn's: left alone
  b.download({id: 51, url: FILE, filename: 'C:\\Users\\aina\\Downloads\\Daniel_Tan_CV.docx'});
  assert.deepEqual(plain(await caught), {url: FILE, name: 'Daniel_Tan_CV.docx'});
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.deepEqual([b.done.cancelled, b.done.erased], [[51], [51]], 'nothing saved to Downloads');
  assert.match((await fromLinkedIn(b, {action: 'linkedinMessageCaught'})).error, /did not hand over/, 'asked again with no catch ready');
  await fromLinkedIn(b, {action: 'linkedinMessageCatch'});
  const blob = fromLinkedIn(b, {action: 'linkedinMessageCaught'});
  b.download({id: 52, url: 'blob:' + LI + '/5f1c-77aa'});
  assert.equal((await blob).url, 'blob:' + LI + '/5f1c-77aa', "or the page's own copy");
});

test("a file the page read itself is handed to HyPlug as from a LinkedIn message, nothing fetched", async () => {
  const {b, got} = companion();
  const answer = await fromLinkedIn(b, {action: 'linkedinMessageImport', what: 'cv', name: 'Daniel_Tan_CV.docx', type: 'application/msword', data: btoa('DOCX'), key: 'Daniel Tan|Daniel_Tan_CV.docx', chat: {name: 'Daniel Tan'}});
  assert.equal(answer.status, 'created');
  assert.equal(got.length, 0);
  const asked = b.calls.asked.find(a => a.step === 'import');
  assert.deepEqual([asked.from, asked.file.name, asked.file.type, atob(asked.file.data)], ['linkedin-message', 'Daniel_Tan_CV.docx', 'application/msword', 'DOCX']);
  assert.match((await fromLinkedIn(b, {action: 'linkedinMessageImport', what: 'cv', name: 'x.pdf', data: ''})).error, /empty file/);
});

/** A conversation as LinkedIn draws it since December 2026: the file is a button, with no link. */
function buttonConversation(sendMessage, fetched) {
  const dom = new JSDOM(`<main><div class="msg-convo-wrapper"><h2 class="msg-entity-lockup__entity-title">Daniel Tan</h2>
    <ul class="msg-s-message-list"><li><div class="msg-s-event-listitem__message-bubble msg-s-event-listitem__attachment-item" tabindex="0">
      <div class="msg-s-event-listitem__actions-container artdeco-card"><button title="Open Emoji Keyboard" type="button">Open Emoji Keyboard</button></div>
      <button class="msg-s-event-listitem__download-attachment-button t-14" type="button"><div class="ui-attachment ui-attachment--doc">
        <div><p class="ui-attachment__filename">Daniel_Tan_CV.docx</p><p class="ui-attachment__filesize">47 KB</p></div>
        <div><p>Download</p></div></div></button></div></li></ul></div></main>`, {url: LI + '/messaging/thread/2-def/', runScripts: 'outside-only'});
  const w = dom.window;
  w.chrome = {runtime: {sendMessage}};
  w.fetch = fetched;
  w.eval(source);
  return w;
}

test("Import CV is under a file LinkedIn shows as a Download button: LinkedIn's button is pressed and the caught file imported", async () => {
  const sent = [];
  let pressedWhenAsked = -1;
  const w = buttonConversation(async m => {
    sent.push(m);
    if (m.action === 'linkedinMessageCatch') return {armed: true};
    if (m.action === 'linkedinMessageCaught') { pressedWhenAsked = pressed; return {url: FILE, name: 'Daniel_Tan_CV.docx'}; }
    return {status: 'created', candidateName: 'Daniel Tan', url: app + '/#/candidates/cand_2'};
  });
  const acts = [...w.document.querySelectorAll('.hyplug-li-acts')];
  assert.equal(acts.length, 1, 'under the file, not under the emoji button');
  let pressed = 0;
  w.document.querySelector('.msg-s-event-listitem__download-attachment-button').addEventListener('click', () => { pressed++; });
  const btn = acts[0].querySelector('[data-what="cv"]');
  btn.click();
  await new Promise(resolve => { setTimeout(resolve, 300); });
  assert.equal(pressed, 1, "LinkedIn's own Download is pressed once");
  assert.deepEqual(sent.map(m => m.action), ['linkedinMessageCatch', 'linkedinMessageCaught', 'linkedinMessageImport'], 'ready before the press, the file after it');
  assert.equal(pressedWhenAsked, 1);
  assert.deepEqual(plain(sent[2]), {action: 'linkedinMessageImport', what: 'cv', name: 'Daniel_Tan_CV.docx', key: 'Daniel Tan|Daniel_Tan_CV.docx', chat: {name: 'Daniel Tan'}, url: FILE});
  assert.equal(btn.textContent, '✓ Uploaded · Daniel Tan ↗');
  assert.equal(w.document.documentElement.hasAttribute('data-hyplug-keep-until'), false, 'LinkedIn may let its copy go again');
});

test("LinkedIn's own copy (blob:) is read by the page and sent as it is; a download never caught says so", async () => {
  const sent = [];
  let reply = {url: 'blob:' + LI + '/5f1c-77aa'};
  const w = buttonConversation(async m => { sent.push(m); return m.action === 'linkedinMessageCatch' ? {armed: true} : m.action === 'linkedinMessageCaught' ? reply : {opened: true, url: app + '/#/jobs'}; },
    async url => (url === 'blob:' + LI + '/5f1c-77aa' ? {blob: async () => new w.Blob(['JD text'], {type: 'application/pdf'})} : Promise.reject(Error('no'))));
  const job = w.document.querySelector('[data-what="job"]');
  job.click();
  await new Promise(resolve => { setTimeout(resolve, 300); });
  assert.deepEqual([sent[2].what, sent[2].type, atob(sent[2].data), sent[2].url], ['job', 'application/pdf', 'JD text', undefined]);
  assert.equal(job.dataset.state, 'done');
  const w2 = buttonConversation(async m => { sent.push(m); return m.action === 'linkedinMessageCatch' ? {armed: true} : m.action === 'linkedinMessageCaught' ? reply : {}; });
  reply = {error: 'LinkedIn did not hand over the file. Click its Download once, then try again.'};
  const cv = w2.document.querySelector('[data-what="cv"]');
  cv.click();
  await new Promise(resolve => { setTimeout(resolve, 300); });
  assert.equal(cv.dataset.state, 'failed');
  assert.match(cv.textContent, /did not hand over the file/);
});

// ---- 1.26.0: on every LinkedIn page, but never a read's place, and never moved by a fix.
test("on a company's About page the messages script looks for its files without counting them as the read's places", () => {
  const dom = new JSDOM('<main><section><h1>Contoh Logistik</h1></section></main>', {url: LI + '/company/contoh-logistik/about/', runScripts: 'outside-only'});
  dom.window.chrome = {runtime: {id: 'companion', sendMessage: () => undefined}};
  dom.window.eval(source);
  const F = dom.window.HyplugFind;
  assert.deepEqual([...F.used()].filter(k => k.startsWith('messages.')), [], 'a failed About read\'s sample never names the messages places');
  F.own('access.captcha');
  assert.deepEqual([...F.used()], ['access.captcha'], 'what a read looks for still is');
});

test('a fix served for a messages place is never used: the Download button found is the companion\'s own', async () => {
  const sent = [];
  const w = conversation(m => { sent.push(m); return Promise.resolve({status: 'created'}); });
  const fix = 'cfx_01jf8z3k4m5n6p7q8r9s0t1v2w';
  w.HyplugFind.use(w.HyplugFind.DEFAULTS, {served: {'messages.link': {fix, tier: 'fixed', value: {selectors: ['a[href*="/in/"]']}},
    'messages.fileButton': {fix, tier: 'fixed', value: {selectors: ['p']}}}});
  assert.deepEqual([...w.HyplugFind.list('messages.link')], plain(w.HyplugFind.DEFAULTS['messages.link']));
  assert.deepEqual([...w.HyplugFind.list('messages.fileButton')], plain(w.HyplugFind.DEFAULTS['messages.fileButton']));
  assert.deepEqual(plain(w.HyplugFind.served()), {});
});

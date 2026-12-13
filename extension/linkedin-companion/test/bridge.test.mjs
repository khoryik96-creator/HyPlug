// The bridge between the HyPlug page and the companion (bridge.js): the
// companion's questions passed to the page, and its answers back; a page
// that does not answer is no answer, after a while.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../bridge.js', import.meta.url), 'utf8');
const origin = 'https://ats.agency.test';

/** A HyPlug page: its window and DOM, shared by every extension's bridge on it. */
function hyplugPage() {
  const listeners = [];
  const posted = [];
  const window = {
    addEventListener: (_type, f) => { listeners.push(f); },
    removeEventListener: (_type, f) => { listeners.splice(listeners.indexOf(f), 1); },
    postMessage: message => { posted.push(message); },
  };
  // The page's events reach every copy (each in its own world): an older copy hears that a newer one is here (1.21.0).
  const document = Object.assign(new EventTarget(), {documentElement: {dataset: {}}});
  return {window, listeners, posted, document};
}

/** The bridge on a HyPlug page, with time that moves only when told. store: installed from the Chrome Web Store. */
function bridge({store = false, on = hyplugPage(), context: world = null} = {}) {
  const {window, listeners, posted, document} = on;
  const timers = [];
  let now = 0;
  let onMessage;
  const forwarded = [];
  const chrome = {runtime: {id: 'companion', getManifest: () => ({version: '1.10.1', ...(store ? {update_url: 'https://clients2.google.com/service/update2/crx'} : {})}),
    sendMessage: async m => { forwarded.push(m.action); return {}; },
    onMessage: {addListener: f => { onMessage = f; }}}};
  const context = vm.createContext({window, document, chrome, Event, location: {origin}, crypto: {randomUUID: () => `ask-${String(posted.length)}`},
    setTimeout: (f, ms) => { timers.push({f, at: now + ms}); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; }, globalThis: {}});
  vm.runInContext(source, world || context);
  const ask = a => {
    let answer;
    let answered = false;
    onMessage({to: 'hyplug-page', ask: a}, {id: 'companion'}, reply => { answered = true; answer = reply; });
    return {get answered() { return answered; }, get answer() { return answer; }, id: posted.at(-1).id};
  };
  const pageAnswers = (id, answer) => {
    for (const f of [...listeners]) f({source: window, origin, data: {source: 'hiringplug-app', type: 'answer', id, answer}});
  };
  const wait = ms => {
    now += ms;
    for (const t of timers) if (t.f && t.at <= now) { const f = t.f; t.f = null; f(); }
  };
  const pageCalls = action => {
    for (const f of [...listeners]) f({source: window, origin, data: {source: 'hiringplug-app', type: 'call', id: 'c1', action, args: {}}});
  };
  return {ask, pageAnswers, pageCalls, wait, posted, forwarded, document, chrome, context, listeners};
}

test('a question the page does not answer in 5 seconds is no answer (an older HyPlug)', () => {
  const b = bridge();
  const q = b.ask({step: 'ask', kind: 'tab'});
  b.wait(4900);
  assert.equal(q.answered, false);
  b.wait(200);
  assert.equal(q.answered, true);
  assert.equal(q.answer, null);
});

test('starting a recording waits for the recruiter to allow the microphone in HyPlug', () => {
  const b = bridge();
  const q = b.ask({step: 'record', kind: 'screen', streamId: 's', audio: true});
  b.wait(30000); // the microphone prompt, answered after a while
  assert.equal(q.answered, false);
  b.pageAnswers(q.id, {started: true});
  assert.equal(q.answered, true);
  assert.deepEqual({...q.answer}, {started: true});
});

test("whether HyPlug can take a LinkedIn profile is waited for while it asks its server, not for ever", () => {
  const b = bridge();
  const q = b.ask({step: 'importCheck', from: 'linkedin', linkedinUrl: 'https://www.linkedin.com/in/ana-lim-example'});
  b.wait(10000);
  assert.equal(q.answered, false, 'longer than a plain question');
  b.wait(20100);
  assert.equal(q.answered, true);
  assert.equal(q.answer, null);
});

test('it says it is there, its version, and whether Chrome updates it from the Web Store', () => {
  const ready = b => ({...b.posted.find(m => m.type === 'ready')});
  assert.deepEqual(ready(bridge()), {source: 'hiringplug-companion', type: 'ready', version: '1.10.1', store: false});
  assert.equal(ready(bridge({store: true})).store, true);
});

test("with the store's companion and one from a folder on the same page, only the store's acts", () => {
  const page = hyplugPage();
  const folder = bridge({on: page}); // the hand-loaded one, already there
  const store = bridge({store: true, on: page});
  assert.equal(page.document.documentElement.dataset.hyplugCompanions, 'folder store', 'HyPlug can tell both are installed');
  store.pageCalls('status'); // the page asks once; every bridge on it hears
  assert.deepEqual(folder.forwarded, [], 'the folder one does nothing');
  assert.deepEqual(store.forwarded, ['status']);
  // Its own shortcuts say why nothing happens.
  assert.match(folder.ask({step: 'ask', kind: 'tab'}).answer.why, /Two HyPlug companions are installed/);
  // Alone, it acts as ever.
  const alone = bridge();
  alone.pageCalls('status');
  assert.deepEqual(alone.forwarded, ['status']);
});

// ---- No reload after an update (1.21.0): the worker puts a new bridge into the HyPlug tabs already open (opentabs.js).

test('an update with HyPlug open: the new bridge answers, and the one Chrome cut off stays silent and stops listening', async () => {
  const page = hyplugPage();
  const old = bridge({on: page});
  delete old.chrome.runtime; // Chrome cuts the old copy off: its world has no chrome.runtime any more
  page.posted.length = 0;
  const now = bridge({on: page}); // the new copy, in its own world
  bridge({on: page, context: now.context}); // and put in again while connected: not run twice
  assert.equal(page.listeners.length, 1, 'only the new copy hears the page');
  assert.deepEqual(page.posted.map(m => [m.type, m.version]), [['ready', '1.10.1']], 'HyPlug hears the companion is back, once');
  page.posted.length = 0;
  now.pageCalls('status');
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.deepEqual(now.forwarded, ['status']);
  assert.deepEqual(page.posted.filter(m => m.type === 'reply').map(m => m.error ?? 'answered'), ['answered'], 'one answer, never "Refresh this page"');
  // The side panel's and the shortcuts' questions reach the page through the new copy.
  const q = now.ask({step: 'importReady'});
  now.pageAnswers(q.id, {ready: true});
  assert.deepEqual({...q.answer}, {ready: true});
});

test('with no new bridge (the worker could not put one in), a call from HyPlug says to refresh the page instead of going unanswered', async () => {
  const b = bridge();
  delete b.chrome.runtime;
  b.posted.length = 0;
  b.pageCalls('status');
  await new Promise(resolve => { setTimeout(resolve, 0); });
  assert.deepEqual(b.posted.filter(m => m.type === 'reply').map(m => m.error), ['The companion was reloaded. Refresh this page.']);
});

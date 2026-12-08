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
  return {window, listeners, posted, document: {documentElement: {dataset: {}}}};
}

/** The bridge on a HyPlug page, with time that moves only when told. store: installed from the Chrome Web Store. */
function bridge({store = false, on = hyplugPage()} = {}) {
  const {window, listeners, posted, document} = on;
  const timers = [];
  let now = 0;
  let onMessage;
  const forwarded = [];
  const chrome = {runtime: {id: 'companion', getManifest: () => ({version: '1.10.1', ...(store ? {update_url: 'https://clients2.google.com/service/update2/crx'} : {})}),
    sendMessage: async m => { forwarded.push(m.action); return {}; },
    onMessage: {addListener: f => { onMessage = f; }}}};
  const context = vm.createContext({window, document, chrome, location: {origin}, crypto: {randomUUID: () => `ask-${String(posted.length)}`},
    setTimeout: (f, ms) => { timers.push({f, at: now + ms}); return timers.length; },
    clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = null; }, globalThis: {}});
  vm.runInContext(source, context);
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
  return {ask, pageAnswers, pageCalls, wait, posted, forwarded, document};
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

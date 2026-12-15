// No reload after an update (1.21.0): the tabs already open on LinkedIn,
// WhatsApp Web and a connected HyPlug get this version's page scripts from the
// worker (opentabs.js), in the order and worlds Chrome would use, once per
// loaded companion, and only where the companion may run them.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {app, browser, plain} from './browser.mjs';

const LI = 'https://www.linkedin.com';
const WA = 'https://web.whatsapp.com';
const HYPLUG = 'https://ats.agency.test/*'; // the connected HyPlug's access (its host)

test('after an update, every tab already open on LinkedIn, WhatsApp Web and the HyPlug gets this version\'s page scripts, in order', async () => {
  const b = browser({justLoaded: true, allowed: [WA + '/*', HYPLUG], open: [
    {id: 20, url: LI + '/messaging/thread/2-abc/'},
    {id: 21, url: WA + '/'},
    {id: 22, url: app + '/#/candidates'}, // a second HyPlug tab
    {id: 23, url: 'https://news.example/'}, // none of the companion's
    {id: 24, url: LI + '/feed/', discarded: true}, // Chrome loads it again when it is opened: with the scripts
  ]});
  await b.installed('update');
  assert.deepEqual(plain(b.calls.injected), [
    {tabId: 20, files: ['whatsappkeep.js'], world: 'MAIN'}, // the manifest's page scripts: a file's copy kept readable (1.22.1),
    {tabId: 20, files: ['linkedinfind.js', 'linkedinmessages.js'], world: 'ISOLATED'}, // then Import CV in messages
    {tabId: 21, files: ['whatsappkeep.js'], world: 'MAIN'}, // WhatsApp's, as whatsappsetup.js registers them
    {tabId: 21, files: ['photospdf.js', 'whatsapp.js'], world: 'ISOLATED'},
    {tabId: 1, files: ['bridge.js'], world: 'ISOLATED'}, // both HyPlug tabs: the side panel, Owl and HyPlug's calls go through it
    {tabId: 22, files: ['bridge.js'], world: 'ISOLATED'},
  ], 'each once, though both the worker\'s start and onInstalled asked');
});

test('only where the companion may: WhatsApp Web turned off, a HyPlug not connected, another port, or its access taken back', async () => {
  const b = browser({justLoaded: true, origins: [app], allowed: [HYPLUG], open: [
    {id: 21, url: WA + '/'}, // WhatsApp Web is off (its access not allowed)
    {id: 25, url: 'https://ats.agency.test:8443/#/'}, // the same host, but not the HyPlug connected
    {id: 26, url: 'https://other-agency.test/#/'}, // a HyPlug never connected
  ]});
  await b.installed('install');
  assert.deepEqual(plain(b.calls.injected).map(i => [i.tabId, i.files.join(' ')]), [[1, 'bridge.js']]);
  const taken = browser({justLoaded: true, origins: [app], allowed: [], open: [{id: 22, url: app + '/#/jobs'}]}); // connected once, its access taken back since
  await taken.installed('update');
  assert.deepEqual(taken.calls.injected, []);
});

test('once per loaded companion: a worker started again later (Chrome stops an idle one) puts nothing in again', async () => {
  const first = browser({justLoaded: true, allowed: [HYPLUG]});
  await first.installed('update');
  assert.equal(first.calls.injected.length, 1, 'the HyPlug tab, once');
  // Chrome empties storage.session only when the companion is updated, reloaded, turned off and on, or the browser starts.
  const again = browser({allowed: [HYPLUG], session: first.store.session});
  await again.context.hyplugOpenTabs.once();
  assert.deepEqual(again.calls.injected, []);
});

test('a tab that cannot take the scripts does not stop the others', async () => {
  const b = browser({justLoaded: true, allowed: [HYPLUG], open: [{id: 20, url: LI + '/messaging/'}, {id: 22, url: app + '/#/jobs'}]});
  const run = b.context.chrome.scripting.executeScript;
  b.context.chrome.scripting.executeScript = async opts => {
    if (opts.target.tabId === 20) throw Error('Cannot access contents of the page.');
    return run(opts);
  };
  assert.deepEqual(plain(await b.context.hyplugOpenTabs.once()), {added: 2, failed: 2}); // LinkedIn's two scripts (1.22.1)
  assert.deepEqual(plain(b.calls.injected).map(i => i.tabId), [1, 22], 'both HyPlug tabs still');
});

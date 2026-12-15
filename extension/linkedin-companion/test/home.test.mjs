// Connected by itself (1.22.0): the store's companion comes with its HyPlug's
// address (home.js's HOME, written in by web/companionStore.ts) and access to
// it, and connects it when installed, updated or the browser starts, as the
// popup's Connect does: only a HyPlug, once, and never one disconnected.
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {browser, plain} from './browser.mjs';

const HOME = 'https://hyplug.test';
const ACCESS = HOME + '/*';
const ID = 'bridge-' + Buffer.from(HOME).toString('hex');

/** HOME answering as a HyPlug (its companion bundle), or not; the addresses asked are kept in asked. */
function site(isHyPlug = true) {
  const asked = [];
  const fetch = async url => {
    asked.push(url);
    if (!isHyPlug || url !== HOME + '/linkedin-companion.json') return {ok: false, json: async () => ({})};
    const manifest = JSON.stringify({manifest_version: 3, name: 'HyPlug LinkedIn Companion', version: '1.22.0'});
    return {ok: true, json: async () => ({version: '1.22.0', files: {'manifest.json': manifest}})};
  };
  return {fetch, asked};
}

test('installed from the store, it connects its HyPlug: the bridge registered, the address kept, and its open tabs given the bridge', async () => {
  const {fetch} = site();
  const b = browser({home: HOME, allowed: [ACCESS], origins: [], fetch, open: [
    {id: 30, url: HOME + '/#/candidates'},
    {id: 31, url: 'https://hyplug.test:8443/#/'}, // the same host, another address
    {id: 32, url: HOME + '/#/jobs', discarded: true}, // gets it when Chrome loads it again
  ]});
  await b.installed('install');
  assert.deepEqual(plain(b.registered), [{id: ID, matches: [ACCESS], js: ['bridge.js'], runAt: 'document_idle'}]);
  assert.deepEqual(plain(b.store.local.hiringplugOrigins), [HOME]);
  assert.deepEqual(plain(b.calls.injected), [{tabId: 30, files: ['bridge.js'], world: 'ISOLATED'}]);
});

test('connected already: nothing asked again; on the browser starting, a lost registration comes back', async () => {
  const {fetch, asked} = site();
  const b = browser({home: HOME, allowed: [ACCESS], origins: [HOME], fetch, registered: [{id: ID, matches: [ACCESS], js: ['bridge.js']}]});
  assert.equal(await b.context.hyplugHome.connectHome(), true);
  assert.deepEqual(asked, [], 'no check, no registering again');
  const lost = browser({home: HOME, allowed: [ACCESS], origins: [HOME], fetch});
  assert.equal(await lost.context.hyplugHome.connect(), true);
  assert.deepEqual(plain(lost.registered).map(r => r.id), [ID]);
  assert.deepEqual(plain(lost.store.local.hiringplugOrigins), [HOME], 'kept once');
});

test('not connected: an address that does not answer as a HyPlug, access not given, or the download (no HOME)', async () => {
  const notHyPlug = browser({home: HOME, allowed: [ACCESS], origins: [], fetch: site(false).fetch});
  assert.equal(await notHyPlug.context.hyplugHome.connectHome(), false);
  assert.deepEqual(notHyPlug.registered, []);
  assert.deepEqual(plain(notHyPlug.store.local.hiringplugOrigins), []);
  const noAccess = browser({home: HOME, allowed: [], origins: [], fetch: site().fetch});
  assert.equal(await noAccess.context.hyplugHome.connectHome(), false);
  assert.deepEqual(noAccess.registered, []);
  const {fetch, asked} = site();
  const download = browser({allowed: [ACCESS], origins: [], fetch});
  await download.installed('install');
  assert.deepEqual(download.registered, []);
  assert.deepEqual(asked, [], 'it asks nobody');
});

test('disconnected in the popup, it stays off until connected there again', async () => {
  const {fetch} = site();
  const b = browser({home: HOME, allowed: [ACCESS], origins: [], fetch, stored: {hyplugHomeOff: true}});
  await b.installed('update');
  assert.deepEqual(b.registered, [], 'off: not connected at the worker\'s start or the update');
  await b.context.hyplugHome.homeChosen(HOME, false);
  await b.context.hyplugHome.homeChosen('https://other-agency.test', true); // another HyPlug: no change
  assert.equal(await b.context.hyplugHome.connectHome(), false);
  assert.deepEqual(b.registered, []);
  await b.context.hyplugHome.homeChosen(HOME, true);
  assert.equal(await b.context.hyplugHome.connectHome(), true);
});

test('the worker\'s start and onInstalled together connect it once; the start alone connects it (allowed after an update)', async () => {
  const {fetch, asked} = site();
  const b = browser({home: HOME, allowed: [ACCESS], origins: [], fetch});
  await Promise.all([b.context.hyplugHome.connect(), b.installed('update')]);
  assert.equal(asked.length, 1);
  assert.deepEqual(plain(b.registered).map(r => r.id), [ID]);
  const started = browser({home: HOME, allowed: [ACCESS], origins: [], fetch: site().fetch});
  await started.context.hyplugHome.connect();
  assert.deepEqual(plain(started.registered).map(r => r.id), [ID]);
});

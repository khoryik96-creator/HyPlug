// The popup connects only a HyPlug: an address serving this companion's bundle.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({AbortController, setTimeout, clearTimeout, JSON});
context.globalThis = context;
vm.runInContext(readFileSync(new URL('../hyplugcheck.js', import.meta.url), 'utf8'), context);
const {isHyPlug} = context.hiringplugCheck;

const bundle = (name, version = '1.10.3', manifestVersion = version) =>
  ({version, files: {'manifest.json': JSON.stringify({manifest_version: 3, name, version: manifestVersion})}});
/** A site answering path with body (status 200), or with status alone. */
const site = (answers) => async (url, init) => {
  assert.equal(init.credentials, 'omit'); // no cookies of the site sent
  const a = answers[new URL(url).pathname];
  if (!a) return {ok: false, status: 404, json: async () => ({})};
  return {ok: true, status: 200, json: async () => a};
};

test('a HyPlug serving this companion is one', async () => {
  assert.equal(await isHyPlug('https://hyplug.hyppies.com', site({'/linkedin-companion.json': bundle('HiringPlug LinkedIn Companion')})), true);
  assert.equal(await isHyPlug('https://hyplug.hyppies.com', site({'/linkedin-companion.json': bundle('HyPlug LinkedIn Companion')})), true);
});

test('claude.ai and other sites are not, whatever they answer', async () => {
  assert.equal(await isHyPlug('https://claude.ai', site({})), false); // no bundle
  assert.equal(await isHyPlug('https://example.com', site({'/linkedin-companion.json': {version: '1', files: {}}})), false);
  assert.equal(await isHyPlug('https://example.com', site({'/linkedin-companion.json': bundle('Another extension')})), false);
  assert.equal(await isHyPlug('https://example.com', site({'/linkedin-companion.json': bundle('HyPlug LinkedIn Companion', '1.10.3', '9.9.9')})), false);
  assert.equal(await isHyPlug('https://example.com', site({'/linkedin-companion.json': 'not json'})), false);
});

test('a site that does not answer is not one', async () => {
  assert.equal(await isHyPlug('https://down.example', async () => { throw new TypeError('Failed to fetch'); }), false);
});

// A WhatsApp tab the companion was updated or reloaded under (1.17.2): Chrome
// cuts the page off from the companion, and Import CV says to reload WhatsApp
// instead of "Cannot read properties of undefined (reading 'sendMessage')".
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../whatsapp.js', import.meta.url), 'utf8');
const photos = readFileSync(new URL('../photospdf.js', import.meta.url), 'utf8');

function chat(runtime) {
  const dom = new JSDOM(`<div id="app"><div id="main"><header><span dir="auto" title="Tong Poh Kuan">Tong Poh Kuan</span></header>
    <div data-id="false_60123456789@c.us_CCC"><div><span data-icon="document-PDF-icon"></span><span title="Tong_CV.pdf">Tong_CV.pdf</span>
      <div role="button"><span data-icon="audio-download"></span></div></div></div>
    <div data-id="false_60123456789@c.us_BBB"><div><img src="blob:https://web.whatsapp.com/pic-1"></div></div>
  </div></div>`, {url: 'https://web.whatsapp.com/', runScripts: 'outside-only'});
  const w = dom.window;
  w.chrome = {runtime: {sendMessage: async () => ({})}};
  w.fetch = async () => ({blob: async () => new w.Blob(['%PDF-1.7'], {type: 'application/pdf'})});
  w.eval(photos);
  w.eval(source);
  w.chrome.runtime = runtime; // the companion is updated after the page was opened
  return w;
}
const settle = () => new Promise(resolve => { setTimeout(resolve, 260); });
const RELOAD = /The HyPlug companion was updated\. Reload WhatsApp \(press F5\), then try again\./;

test('a companion cut off from the page: Import CV says to reload WhatsApp, and WhatsApp is not asked for the file', async () => {
  const w = chat(undefined);
  const row = w.document.querySelector('[data-id$="_CCC"]');
  let downloaded = 0;
  row.querySelector('[role="button"]').addEventListener('click', () => { downloaded++; });
  const btn = row.querySelector('[data-what="cv"]');
  btn.click();
  await settle();
  assert.equal(btn.dataset.state, 'failed');
  assert.match(btn.textContent, RELOAD);
  assert.doesNotMatch(btn.textContent, /Cannot read properties/);
  assert.equal(downloaded, 0);
});

test('Chrome\'s "Extension context invalidated" says the same', async () => {
  const w = chat({sendMessage: () => { throw new Error('Extension context invalidated.'); }});
  const btn = w.document.querySelector('[data-id$="_BBB"] [data-what="cv"]');
  btn.click();
  await settle();
  assert.match(btn.textContent, RELOAD);
});

test('picked photos imported from the bar say the same', async () => {
  const w = chat({sendMessage: async () => { throw new Error('Extension context invalidated.'); }});
  w.document.querySelector('[data-id$="_BBB"] [data-what="pick"]').click();
  const go = w.document.querySelector('.hyplug-bar .go');
  go.click();
  await settle();
  assert.match(w.document.querySelector('.hyplug-toast').textContent, RELOAD);
});

// On a LinkedIn profile (pdf.js): the profile's own More menu opened, then
// LinkedIn's "Save to PDF" clicked, once; never on another profile or at a
// sign-in page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {test} from 'node:test';

const {JSDOM} = createRequire(new URL('../../../web/package.json', import.meta.url))('jsdom');
const source = readFileSync(new URL('../pdf.js', import.meta.url), 'utf8');
const url = 'https://www.linkedin.com/in/ana-lim-example';
const about = '<p>Finance manager with group reporting and month-end close experience across four entities.</p>';

function page(body, at = url + '/') {
  const dom = new JSDOM(body, {url: at, runScripts: 'outside-only'});
  const {window} = dom;
  window.Element.prototype.getClientRects = function () { return this.hidden ? [] : [{}]; };
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  window.eval(source);
  return window;
}

// The profile with its More menu; opening it draws the menu's items.
function profile(clicks) {
  const w = page(`<main><h1>Ana  Lim</h1>${about}<button aria-label="More actions" aria-expanded="false">More</button>
    <div class="menu"></div></main><header><button hidden aria-label="More actions">More</button></header>`);
  const more = w.document.querySelector('main button');
  more.addEventListener('click', () => {
    clicks.push('more');
    more.setAttribute('aria-expanded', 'true');
    w.document.querySelector('.menu').innerHTML =
      '<div role="button" aria-label="Send profile in a message">Send</div><div role="button" aria-label="Save to PDF"><span>Save to PDF</span></div>';
    w.document.querySelector('[aria-label="Save to PDF"]').addEventListener('click', () => { clicks.push('pdf'); });
  });
  return w;
}

test('opens the profile\'s More menu, then clicks Save to PDF', () => {
  const clicks = [];
  const w = profile(clicks);
  assert.deepEqual({...w.HiringplugPdf.saveToPdf(url)}, {loading: true, step: 'menu', name: 'Ana Lim'});
  assert.deepEqual({...w.HiringplugPdf.saveToPdf(url)}, {clicked: true, name: 'Ana Lim'});
  assert.deepEqual(clicks, ['more', 'pdf'], 'the visible More (not the hidden header copy), then Save to PDF');
});

test('an open menu is not clicked shut again', () => {
  const clicks = [];
  const w = profile(clicks);
  w.document.querySelector('main button').setAttribute('aria-expanded', 'true');
  assert.equal(w.HiringplugPdf.saveToPdf(url).step, 'menu');
  assert.deepEqual(clicks, [], 'already open: the menu is still drawing');
});

test('waits for the profile to draw, and for its More button', () => {
  assert.deepEqual({...page('<main></main>').HiringplugPdf.saveToPdf(url)}, {loading: true, step: 'profile'});
  assert.equal(page(`<main><h1>Ana Lim</h1>${about}</main>`).HiringplugPdf.saveToPdf(url).step, 'more');
});

test('never on another profile, nor at a sign-in or check page', () => {
  const other = page(`<main><h1>Someone Else</h1>${about}</main>`, 'https://www.linkedin.com/in/someone-else/');
  assert.deepEqual({...other.HiringplugPdf.saveToPdf(url)}, {failed: true});
  const signIn = page('<main><h1>Sign in</h1></main>', 'https://www.linkedin.com/login');
  assert.match(signIn.HiringplugPdf.saveToPdf(url).blocked, /sign in/);
  const check = page(`<main><h2>Security verification</h2>${about}</main>`);
  assert.match(check.HiringplugPdf.saveToPdf(url).blocked, /restriction/);
});

test('the same profile whatever the case of its address', () => {
  const w = page(`<main><h1>Ana Lim</h1>${about}</main>`, 'https://www.linkedin.com/in/Ana-Lim-Example/');
  assert.equal(w.HiringplugPdf.saveToPdf(url).failed, undefined);
});

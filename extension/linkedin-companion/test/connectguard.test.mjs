// Connect + note's guards in a real browser (1.16.0, after review): the run
// acts only on the profile the worker checked (LinkedIn changes pages
// without reloading); a Stop pressed before the run began holds; a press is
// reported whatever ends the run, an error included; an "Invite <someone
// else> to connect" in the main column is never pressed; and each control
// hears ONE click, so a Next never skips a step.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {after, before, test} from 'node:test';

import {FILES, launch, open, profileHtml, run} from './livepage.mjs';

const code = FILES.map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n;\n');
const RAVI = 'https://www.linkedin.com/in/ravi-kumar-example';

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

/** A mock page served at a LinkedIn address (never the network), the connect files loaded. */
async function openAt(url, html) {
  const page = await browser.newPage({viewport: {width: 1200, height: 800}});
  page.errors = [];
  page.on('pageerror', e => { page.errors.push(e.message); });
  await page.route('https://www.linkedin.com/**', route => route.fulfill({contentType: 'text/html', body: html}));
  await page.goto(url);
  await page.addScriptTag({content: code});
  return page;
}

test('the tab went to another page before Connect (a people search): nothing is pressed, and it says so', async () => {
  // Connect is drawn late; LinkedIn moves the tab to a search page (no reload) while the run waits for it.
  const html = profileHtml('direct', {extra: `<script>setTimeout(function(){ history.pushState({}, '', '/search/results/people/?keywords=sap'); }, 50);</script>`})
    .replace('<button aria-label="Invite Ravi to connect">Connect</button>', '');
  const page = await openAt(RAVI + '/', html);
  await page.evaluate(() => { setTimeout(() => {
    const b = document.createElement('button'); b.setAttribute('aria-label', 'Invite Ravi to connect'); b.textContent = 'Connect';
    document.getElementById('topcard').append(b);
  }, 400); });
  const out = await run(page, 'Hi {name}', {profile: RAVI}, () => ({connects: window.__connectClicks || 0}));
  assert.equal(out.res.step, 'moved', JSON.stringify(out.res));
  assert.equal(out.res.clicked, undefined, 'nothing pressed: nothing counted');
  assert.equal(out.connects, 0);
  // On the profile it was asked for, the same run goes ahead (any query string and a trailing slash allowed).
  const ok = await openAt(RAVI + '/?miniProfileUrn=x', profileHtml('direct'));
  assert.equal((await run(ok, 'Hi {name}', {profile: RAVI})).res.step, 'filled');
  await page.close(); await ok.close();
});

test('the tab went to another page after Connect: never Send, and Connect is reported as pressed', async () => {
  const page = await openAt(RAVI, profileHtml('direct'));
  await page.evaluate(() => {
    window.__sends = 0;
    document.querySelector('#modal [aria-label="Send invitation"]').addEventListener('click', () => window.__sends++);
    // The note goes in, then the address changes just before Send would be pressed.
    document.getElementById('custom-message').addEventListener('input', () => { history.pushState({}, '', '/in/someone-else-example/'); });
  });
  const out = await run(page, 'Hi {name}', {autoSend: true, profile: RAVI}, () => ({sends: window.__sends}));
  assert.equal(out.res.step, 'moved', JSON.stringify(out.res));
  assert.equal(out.res.clicked, true);
  assert.equal(out.sends, 0);
  await page.close();
});

test('a Stop the worker heard before the run began holds: nothing is pressed; an older Stop is forgotten', async () => {
  const page = await open(browser, profileHtml('direct'));
  // Stop pressed while the worker was still injecting the files: the flag and the run it was for are set first.
  await page.evaluate(() => { globalThis.hyplugLiConnect.stopFor = 'run-2'; globalThis.hyplugLiConnect.stopped = true; });
  let out = await run(page, 'Hi {name}', {autoSend: true, run: 'run-2'}, () => ({connects: window.__connectClicks || 0}));
  assert.deepEqual(out.res, {ok: false, step: 'stopped', reason: 'Stopped before anything was pressed.'});
  assert.equal(out.connects, 0);
  out = await run(page, 'Hi {name}', {stopped: true, run: 'run-3'}, () => ({connects: window.__connectClicks || 0}));
  assert.equal(out.res.step, 'stopped');
  assert.equal(out.connects, 0);
  out = await run(page, 'Hi {name}', {run: 'run-4'}, () => ({connects: window.__connectClicks || 0}));
  assert.equal(out.res.step, 'filled', "run-2's Stop does not stop run-4");
  assert.equal(out.connects, 1);
  await page.close();
});

test('an error after Connect was pressed still reports the press (so the worker counts it)', async () => {
  const page = await open(browser, profileHtml('direct'));
  await page.evaluate(() => {
    document.addEventListener('click', e => {
      if (!/to connect/i.test(e.target.closest('button')?.getAttribute('aria-label') || '')) return;
      Element.prototype.getBoundingClientRect = function broken() { throw new Error('LinkedIn changed something'); };
    });
  });
  const out = await run(page, 'Hi {name}', {autoSend: true});
  assert.equal(out.res.step, 'page-error', JSON.stringify(out.res));
  assert.equal(out.res.clicked, true);
  assert.match(out.res.reason, /LinkedIn changed something/);
  await page.close();
});

test("already connected, with someone else's Invite in the main column: never pressed", async () => {
  const page = await open(browser, `<!doctype html><html><body><main>
    <section id="topcard"><h1>Ravi Kumar</h1><button aria-label="Message Ravi">Message</button></section>
    <section><h2>People you may know</h2>
      <div><button aria-label="Invite Someone Else to connect" id="other">Connect</button></div>
      <div><p>Another Person</p><button id="plain"><span>Connect</span></button></div></section>
    <section class="artdeco-carousel"><button aria-label="Invite Ravi Shah to connect" id="namesake">Connect</button></section></main>
    <script>window.__clicks = []; document.addEventListener('click', function(e){ var t = e.target.closest('button'); if (t && t.id) window.__clicks.push(t.id); });</script></body></html>`);
  const out = await run(page, 'Hi {name}', {autoSend: true}, () => ({clicks: window.__clicks}));
  assert.equal(out.res.step, 'find-connect', JSON.stringify(out.res));
  assert.equal(out.res.clicked, undefined);
  assert.deepEqual(out.clicks, [], 'no other person invited');
  await page.close();
});

test('each control hears one click: Connect once, Next once (no step skipped)', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1>
    <button aria-label="Invite Ravi Kumar to connect" id="connect"><span class="artdeco-button__text">Connect</span></button></section>
    <div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none">
      <div id="step1"><p>How do you know Ravi?</p><button id="next"><span class="artdeco-button__text">Next</span></button></div>
      <div id="step2" style="display:none"><button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>
        <div id="nw" style="display:none"><textarea id="custom-message" name="message"></textarea></div>
        <button aria-label="Send invitation">Send</button></div></div>
    <script>(function(){
      window.__counts = {connect: 0, next: 0, steps: 1};
      document.getElementById('connect').addEventListener('click', function(){ window.__counts.connect++; document.getElementById('modal').style.display = 'block'; });
      document.getElementById('next').addEventListener('click', function(){ window.__counts.next++; window.__counts.steps++;
        document.getElementById('step1').style.display = 'none'; document.getElementById('step2').style.display = 'block'; });
      document.getElementById('an').addEventListener('click', function(){ document.getElementById('nw').style.display = 'block'; this.style.display = 'none'; });
    })();</script></body></html>`);
  const out = await run(page, 'Hi {name}', {}, () => ({counts: window.__counts, filled: document.getElementById('custom-message').value}));
  assert.equal(out.res.step, 'filled', JSON.stringify(out.res));
  assert.deepEqual(out.counts, {connect: 1, next: 1, steps: 2});
  assert.equal(out.filled, 'Hi Ravi');
  await page.close();
});

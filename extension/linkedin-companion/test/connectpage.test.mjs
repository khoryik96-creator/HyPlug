// Connect + note in a real browser against mock LinkedIn pages (1.16.0), a
// port of Kano's li_automation_browser_tests.js: the 2×3×2 matrix (Connect in
// the top card or under More; a plain note, a {name} note or none; review or
// Auto-send) and LinkedIn's other layouts (shadow DOM, a div Connect by its
// componentkey, French, the server-driven "More", Connect drawn late, a Send
// that hears only pointer events). The safety cases are connectsafety.test.mjs.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';

import {launch, open, profileHtml, run} from './livepage.mjs';

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

const marks = () => ({
  filled: document.querySelector('#custom-message')?.value ?? null,
  sendClicked: !!window.__sendClicked, sentWithoutNote: !!window.__sentWithoutNote,
  navMoreClicked: !!window.__navMoreClicked, profMoreClicked: !!window.__profMoreClicked,
  noteOpened: getComputedStyle(document.getElementById('note-wrap')).display !== 'none',
});

for (const mode of ['direct', 'more']) {
  for (const note of ['Hi Ravi, keen to connect about SAP roles.', 'Hi {name}, keen to connect.', '']) {
    for (const autoSend of [false, true]) {
      const kind = note ? (note.includes('{') ? 'placeholder' : 'note') : 'no-note';
      test(`${mode} / ${kind} / ${autoSend ? 'auto-send' : 'review'}`, async () => {
        const page = await open(browser, profileHtml(mode));
        const out = await run(page, note, {autoSend}, marks);
        assert.equal(out.res.ok, true, JSON.stringify(out.res));
        assert.equal(out.res.clicked, true);
        assert.equal(out.navMoreClicked, false, 'never the global nav More');
        if (mode === 'more') assert.equal(out.profMoreClicked, true, "the profile's own More actions");
        if (note) {
          // The real Add a note button opened the box, not the modal container that also says "add a note".
          assert.equal(out.filled, note.replace(/\{\s*name\s*\}/gi, 'Ravi'));
          if (autoSend) assert.ok(out.sendClicked && out.res.step === 'sent', JSON.stringify(out.res));
          else assert.ok(!out.sendClicked && out.res.step === 'filled', JSON.stringify(out.res));
        } else {
          assert.equal(out.noteOpened, false, 'no note: the box is never opened');
          if (autoSend) assert.ok(out.sentWithoutNote && out.res.step === 'sent-no-note', JSON.stringify(out.res));
          else assert.ok(!out.sendClicked && !out.sentWithoutNote && out.res.step === 'connect-no-note', JSON.stringify(out.res));
        }
        assert.deepEqual(page.errors, []);
        await page.close();
      });
    }
  }
}

test('{fullname} and {last} come from the profile name; the note is cut at the cap', async () => {
  const page = await open(browser, profileHtml('direct', {name: 'Siti Nur Aisyah'}));
  const out = await run(page, 'Dear {fullname} ({last}), {first}', {cap: 300}, marks);
  assert.equal(out.filled, 'Dear Siti Nur Aisyah (Aisyah), Siti');
  const capped = await open(browser, profileHtml('direct'));
  assert.equal((await run(capped, 'x'.repeat(40), {cap: 12}, marks)).filled, 'x'.repeat(12));
  await page.close(); await capped.close();
});

test('a note box in a shadow root, a contenteditable, is filled', async () => {
  const page = await open(browser, `<!doctype html><html><body>
    <section id="topcard"><h1>Aishwarya Gupta</h1><button aria-label="Invite Aishwarya to connect">Connect</button></section>
    <div id="host"></div>
    <script>
      var root = document.getElementById('host').attachShadow({mode:'open'});
      root.innerHTML = '<div role="dialog" class="artdeco-modal send-invite" tabindex="-1" style="display:none"><h2>Add a note to your invitation?</h2>'
        + '<button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>'
        + '<div id="nw" style="display:none"><div id="ce" role="textbox" contenteditable="true" style="min-height:40px;border:1px solid #ccc"></div></div>'
        + '<button aria-label="Send invitation">Send</button></div>';
      document.querySelector('[aria-label="Invite Aishwarya to connect"]').addEventListener('click', function(){ root.querySelector('[role=dialog]').style.display='block'; });
      root.addEventListener('click', function(e){ var t=e.target.closest('button'); if(t && t.id==='an'){ root.getElementById('nw').style.display='block'; t.style.display='none'; } });
    </script></body></html>`);
  const out = await run(page, 'Hi {name}, keen to connect.', {}, () => ({filled: document.getElementById('host').shadowRoot.getElementById('ce').textContent}));
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.filled, 'Hi Aishwarya, keen to connect.');
  await page.close();
});

const divModal = `<div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none">
  <button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>
  <div id="nw" style="display:none"><textarea id="custom-message" name="message"></textarea></div>
  <button aria-label="Send invitation">Send</button></div>`;
const divScript = `<script>(function(){
  document.addEventListener('click', function(e){
    var t=e.target.closest('[componentkey], button, [role="button"]'); if(!t) return;
    var al=(t.getAttribute('aria-label')||'').toLowerCase();
    if (t.id==='profmore'){ document.getElementById('menu').style.display='block'; return; }
    if (al.indexOf('to connect')>=0){ document.getElementById('modal').style.display='block'; var m=document.getElementById('menu'); if(m) m.style.display='none'; return; }
    if (t.id==='an'){ document.getElementById('nw').style.display='block'; t.style.display='none'; }
  });
})();</script>`;
const filled = () => ({filled: document.querySelector('#custom-message')?.value ?? null});

test('a bare <div> Connect, found by its componentkey', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Mathieu Breault</h1>
    <div componentkey="ConnectButtonstate:invitation:urn:li:member:89142582_connect" aria-label="Invite Mathieu Breault to connect" style="width:90px;height:32px"><svg width="16" height="16"></svg><div><p>Connect</p></div></div></section>
    ${divModal}${divScript}</body></html>`);
  const out = await run(page, 'Hi Mathieu, connecting re finance roles.', {}, filled);
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.filled, 'Hi Mathieu, connecting re finance roles.');
  await page.close();
});

test('French LinkedIn: a div Connect "à se connecter" in a shadow root', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Mathieu Breault</h1></section><div id="host"></div>
    <script>
      var root = document.getElementById('host').attachShadow({mode:'open'});
      root.innerHTML = '<div componentkey="ConnectButtonstate:invitation:urn:li:member:1_connect" aria-label="Inviter Mathieu Breault à se connecter" style="width:90px;height:32px"><svg width="16" height="16"></svg><div><p>Se connecter</p></div></div>'
        + '<div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none"><button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>'
        + '<div id="nw" style="display:none"><textarea id="custom-message" name="message"></textarea></div><button aria-label="Send invitation">Send</button></div>';
      root.addEventListener('click', function(e){
        var t=e.target.closest('[componentkey], button, [role=button]'); if(!t) return;
        if ((t.getAttribute('aria-label')||'').toLowerCase().indexOf('se connecter')>=0){ root.getElementById('modal').style.display='block'; return; }
        if (t.id==='an'){ root.getElementById('nw').style.display='block'; t.style.display='none'; }
      });
    </script></body></html>`);
  const out = await run(page, 'Bonjour Mathieu, ravi de vous connecter.', {}, () => ({filled: document.getElementById('host').shadowRoot.getElementById('custom-message').value}));
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.filled, 'Bonjour Mathieu, ravi de vous connecter.');
  await page.close();
});

test('the server-driven "More": tries past a decoy More and finds Connect in the menu', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Mathieu Breault</h1>
    <a aria-label="Message Mathieu">Message</a><button aria-label="More" id="decoymore">More</button><button aria-label="More" id="profmore">More</button></section>
    <div id="menu" role="menu" style="display:none">
      <div componentkey="6a85787c-d0c9-4d89" role="button"><svg width="10" height="10"></svg><span>Save to PDF</span></div>
      <div componentkey="abcf90ce-fade-4116" role="button" aria-label="Invite Mathieu Breault to connect"><svg width="10" height="10"></svg><div><p>Connect</p></div></div></div>
    ${divModal}${divScript}</body></html>`);
  const out = await run(page, 'Hi Mathieu, keen to connect re finance.', {}, filled);
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.filled, 'Hi Mathieu, keen to connect re finance.');
  await page.close();
});

test('waits for a Connect LinkedIn draws late', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1></section>${divModal}
    <script>setTimeout(function(){ var d=document.createElement('div'); d.setAttribute('componentkey','ConnectButtonstate:invitation:urn:li:member:7_connect');
      d.setAttribute('aria-label','Invite Ravi Kumar to connect'); d.innerHTML='<div><p>Connect</p></div>'; document.getElementById('topcard').appendChild(d); }, 450);</script>${divScript}</body></html>`);
  const out = await run(page, 'Hi {name}, keen to connect.', {}, filled);
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.filled, 'Hi Ravi, keen to connect.');
  await page.close();
});

test('a Send that hears only pointer events is sent, once', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1><button aria-label="Invite Ravi Kumar to connect">Connect</button></section>
    <div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none">
      <button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>
      <div id="nw" style="display:none"><textarea id="custom-message" name="message"></textarea></div>
      <div role="button" aria-label="Send invitation" id="sendbtn">Send</div></div>
    <script>(function(){
      var modal=document.getElementById('modal');
      window.__pointerSends=0;
      document.getElementById('sendbtn').addEventListener('pointerdown', function(){ window.__pointerSends++; modal.style.display='none'; });
      document.addEventListener('click', function(e){
        var t=e.target.closest('button, [role="button"]'); if(!t) return;
        if ((t.getAttribute('aria-label')||'').toLowerCase().indexOf('to connect')>=0){ modal.style.display='block'; return; }
        if (t.id==='an'){ document.getElementById('nw').style.display='block'; t.style.display='none'; }
      });
    })();</script></body></html>`);
  const out = await run(page, 'Hi Ravi, connecting re SAP roles.', {autoSend: true}, () => ({sends: window.__pointerSends}));
  assert.equal(out.res.step, 'sent', JSON.stringify(out.res));
  assert.equal(out.sends, 1);
  await page.close();
});

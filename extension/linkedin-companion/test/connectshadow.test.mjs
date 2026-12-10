// Connect + note when LinkedIn draws its invitation where plain events do not
// reach (1.17.3): in a shadow root whose page hears clicks and typing only above
// it (as a document-level React root does), and in a same-origin frame. Before,
// "Add a note" was found but its press never arrived: an uncomposed event stops
// at the shadow root, and the frame was never looked in.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';

import {launch, open, run} from './livepage.mjs';

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

const invitation = `<div role="dialog" class="artdeco-modal send-invite" tabindex="-1" style="display:none"><h2>Add a note to your invitation?</h2>`
  + `<button aria-label="Add a note" id="an"><span class="artdeco-button__text">Add a note</span></button>`
  + `<button aria-label="Send without a note">Send without a note</button>`
  + `<div id="nw" style="display:none"><textarea id="custom-message" name="message"></textarea></div>`
  + `<button aria-label="Send invitation" id="send">Send</button></div>`;

test('an invitation in a shadow root, heard only above it, is filled and sent', async () => {
  const page = await open(browser, `<!doctype html><html><body>
    <section id="topcard"><h1>Ravi Kumar</h1><button aria-label="Invite Ravi to connect">Connect</button></section>
    <div id="interop-outlet"></div>
    <script>
      var root = document.getElementById('interop-outlet').attachShadow({mode:'open'});
      root.innerHTML = ${JSON.stringify(invitation)};
      // As LinkedIn's root does: one listener on the document; what happens in the shadow root is known
      // only from events that leave it (composed), retargeted to the host, so the path is read.
      document.addEventListener('click', function(e){
        var path = e.composedPath(), t = path.find(function(n){ return n.closest && n.closest('button'); });
        t = t && t.closest('button'); if (!t) return;
        var al = (t.getAttribute('aria-label') || '').toLowerCase();
        if (al.indexOf('to connect') >= 0) root.querySelector('[role=dialog]').style.display = 'block';
        if (t.id === 'an') { root.getElementById('nw').style.display = 'block'; t.style.display = 'none'; }
        if (t.id === 'send') { window.__sent = window.__typed; root.querySelector('[role=dialog]').style.display = 'none'; }
      });
      document.addEventListener('input', function(e){ var t = e.composedPath()[0]; if (t && t.id === 'custom-message') window.__typed = t.value; });
    </script></body></html>`);
  const out = await run(page, 'Hi {name}, keen to connect.', {autoSend: true}, () => ({sent: window.__sent ?? null}));
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.res.step, 'sent');
  assert.equal(out.sent, 'Hi Ravi, keen to connect.', 'the page heard the note typed, and Send');
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('an invitation in a frame of the page is found, filled and left to review', async () => {
  const page = await open(browser, `<!doctype html><html><body>
    <section id="topcard"><h1>Ravi Kumar</h1><button aria-label="Invite Ravi to connect">Connect</button></section>
    <iframe id="invite" style="width:700px;height:400px;border:0" srcdoc="${(`<!doctype html><html><body>${invitation}`
      + `<script>document.addEventListener('click', function(e){ var t = e.target.closest('button'); if (t && t.id === 'an') { document.getElementById('nw').style.display = 'block'; t.style.display = 'none'; } });</` + `script></body></html>`).replace(/"/g, '&quot;')}"></iframe>
    <script>
      document.querySelector('[aria-label="Invite Ravi to connect"]').addEventListener('click', function(){
        document.getElementById('invite').contentDocument.querySelector('[role=dialog]').style.display = 'block';
      });
    </script></body></html>`);
  await page.waitForFunction(() => document.getElementById('invite').contentDocument?.getElementById('an'));
  const out = await run(page, 'Hi {name}, keen to connect.', {}, () => ({filled: document.getElementById('invite').contentDocument.getElementById('custom-message').value}));
  assert.equal(out.res.ok, true, JSON.stringify(out.res));
  assert.equal(out.res.step, 'filled');
  assert.equal(out.filled, 'Hi Ravi, keen to connect.');
  await page.close();
});

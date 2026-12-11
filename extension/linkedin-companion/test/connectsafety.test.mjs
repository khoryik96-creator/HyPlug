// Connect + note's safety in a real browser (1.16.0): Kano's cases (an
// already-connected profile whose rail offers "Invite", never clicked; a
// note box hidden by clipping or off screen, never 'filled'; a messaging
// composer open, never touched, Send pressed once at most, no false success)
// and HyPlug's rails: LinkedIn's stop signs end the run with its own words
// and nothing in them is clicked; "Pending" is said; Stop ends a run before
// Send.
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';

import {MODAL, launch, open, profileHtml, run} from './livepage.mjs';

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

test("already connected: the rail's Invite is never clicked, and it says so", async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1>
    <button aria-label="Message Ravi">Message</button><button aria-label="More actions" id="profmore">More</button></section>
    <div id="menu" style="display:none" role="menu">
      <div class="artdeco-dropdown__item" role="button" aria-label="Remove your connection to Ravi"><span>Remove connection</span></div>
      <div class="artdeco-dropdown__item" role="button"><span>Report / Block</span></div></div>
    <aside class="scaffold-layout__aside"><section><h2>More profiles for you</h2><button aria-label="Invite Someone Else to connect" id="sidebarConnect">Connect</button></section></aside>
    <script>document.addEventListener('click', function(e){ var t=e.target.closest('button, [role="button"]'); if(!t) return;
      if ((t.getAttribute('aria-label')||'').toLowerCase()==='more actions'){ document.getElementById('menu').style.display='block'; return; }
      if (t.id==='sidebarConnect') window.__sidebarConnectClicked=true; });</script></body></html>`);
  const out = await run(page, 'Hi {name}, keen to connect.', {}, () => ({rail: !!window.__sidebarConnectClicked}));
  assert.equal(out.rail, false, 'never the suggestion in the rail (another person)');
  assert.equal(out.res.ok, false);
  assert.equal(out.res.step, 'find-connect');
  assert.equal(out.res.clicked, undefined, 'nothing pressed: nothing counted');
  assert.match(out.res.reason, /already connected/i); // Kano's words
  assert.match(out.res.debug, /^Controls seen: /);
  await page.close();
});

test('Pending on the profile is said', async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1>
    <button aria-label="Pending, click to withdraw invitation sent to Ravi Kumar">Pending</button></section></body></html>`);
  const out = await run(page, 'Hi', {});
  assert.equal(out.res.step, 'find-connect');
  assert.equal(out.res.pending, true);
  assert.match(out.res.reason, /Pending/);
  await page.close();
});

const choice = wrap => `<!doctype html><html><body><section id="topcard"><h1>Aakash Barhate</h1><button aria-label="Invite Aakash Barhate to connect">Connect</button></section>
  <div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none"><h2>Add a note to your invitation?</h2>${wrap}
    <button aria-label="Send without a note"><span class="artdeco-button__text">Send without a note</span></button>
    <button aria-label="Send invitation">Send</button></div>
  <script>document.addEventListener('click', function(e){
    var t=e.target.closest('button, [role="button"], #an'); if(!t) return;
    var al=(t.getAttribute('aria-label')||'').toLowerCase();
    if (al.indexOf('to connect')>=0){ document.getElementById('modal').style.display='block'; return; }
    if (t.id==='an'){ window.__addNoteClicked=true; var nw=document.getElementById('nw'); nw.style.height='auto'; nw.style.overflow='visible'; nw.style.left='0'; t.style.display='none'; return; }
    if (al==='send invitation') window.__sendClicked=true; });</script></body></html>`;

test('a box kept ready but clipped: "Add a note" is pressed first, then the real box filled', async () => {
  const page = await open(browser, choice(`<button class="artdeco-button" id="an"><span class="artdeco-button__text">Add a note</span></button>
    <div id="nw" style="height:0;overflow:hidden"><textarea id="custom-message" name="message" style="height:40px;width:200px"></textarea></div>`));
  const out = await run(page, 'Hi {name}, keen to connect.', {}, () => ({add: !!window.__addNoteClicked, filled: document.querySelector('#custom-message').value}));
  assert.equal(out.add, true);
  assert.equal(out.filled, 'Hi Aakash, keen to connect.');
  assert.equal(out.res.step, 'filled');
  await page.close();
});

test('a box kept ready off screen behind an unlabelled "Add a note": pressed (1.18.3), then the box it shows filled', async () => {
  const page = await open(browser, choice(`<div id="an" style="cursor:pointer"><span>Add a note</span></div>
    <div id="nw" style="position:absolute;left:-9999px;top:0"><textarea id="custom-message" name="message" style="height:40px;width:200px"></textarea></div>`));
  const out = await run(page, 'Hi {name}, keen to connect.', {}, () => ({pressed: !!window.__addNoteClicked}));
  assert.equal(out.res.step, 'filled', JSON.stringify(out.res));
  assert.equal(out.pressed, true, 'only once "Add a note" was pressed and the box came on screen');
  await page.close();
});

test('an unlabelled "Add a note" that shows nothing when pressed: the box kept off screen is never a false "filled"', async () => {
  const page = await open(browser, choice(`<div id="dead" style="cursor:pointer"><span>Add a note</span></div>
    <div id="nw" style="position:absolute;left:-9999px;top:0"><textarea id="custom-message" name="message" style="height:40px;width:200px"></textarea></div>`));
  const out = await run(page, 'Hi {name}, keen to connect.', {});
  assert.equal(out.res.ok, false, JSON.stringify(out.res));
  assert.notEqual(out.res.step, 'filled');
  assert.equal(out.res.clicked, true);
  await page.close();
});

for (const note of ['Hi {name}, keen to connect.', '']) {
  for (const scenario of ['normal', 'ambiguous', 'unconfirmed', 'altered-note']) {
    if (!note && scenario === 'altered-note') continue;
    test(`a chat open beside it: ${scenario}, ${note ? 'note' : 'no note'}`, async () => {
      const page = await open(browser, profileHtml('direct'));
      await page.evaluate(s => {
        const composer = document.createElement('div');
        composer.setAttribute('role', 'dialog');
        composer.innerHTML = '<textarea name="message">Existing draft</textarea><button id="unrelated-send">Send</button>';
        document.body.prepend(composer);
        window.__unrelatedSends = 0; window.__invitationClicks = 0;
        composer.querySelector('button').addEventListener('click', () => window.__unrelatedSends++);
        document.getElementById('modal').addEventListener('click', event => {
          const button = event.target.closest('button');
          if (!button || !/^Send/.test(button.textContent)) return;
          window.__invitationClicks++;
          if (s === 'unconfirmed') event.stopPropagation();
        });
        if (s === 'ambiguous') {
          const extra = document.createElement('button');
          extra.textContent = 'Send'; extra.setAttribute('aria-label', 'Send invitation');
          document.getElementById('modal').append(extra);
          const without = document.querySelector('[aria-label="Send without a note"]');
          without.after(without.cloneNode(true));
        }
        if (s === 'altered-note') document.getElementById('custom-message').addEventListener('input', e => { e.target.value = 'Wrong text'; });
      }, scenario);
      const out = await run(page, note, {autoSend: true}, () => ({unrelated: window.__unrelatedSends, sent: window.__invitationClicks,
        draft: document.querySelector('[role="dialog"] textarea[name="message"]').value}));
      assert.equal(out.unrelated, 0, 'the chat Send untouched');
      assert.equal(out.draft, 'Existing draft');
      if (scenario === 'normal') assert.ok(out.sent === 1 && /^sent/.test(out.res.step), JSON.stringify(out));
      if (scenario === 'ambiguous' || scenario === 'altered-note') assert.ok(out.sent === 0 && !/^sent/.test(out.res.step), JSON.stringify(out));
      if (scenario === 'unconfirmed') assert.ok(out.sent === 1 && out.res.step === 'send-unconfirmed', JSON.stringify(out));
      await page.close();
    });
  }
}

// LinkedIn's own stop signs, in the dialog it opens instead of (or after) the invitation.
const sign = (text, inner = '') => `<div id="modal" role="dialog" class="artdeco-modal" style="display:none"><h2>${text}</h2>${inner}<button id="sign-ok">Got it</button></div>`;
for (const [step, text, inner] of [
  ['weekly-limit', "You've reached the weekly invitation limit"],
  ['email-required', 'To verify this member knows you, please enter their email to connect.', '<input type="email" style="width:200px;height:20px">'],
  ['unable', 'Unable to send invitation. Please try again later.'],
  ['verification', "Let's do a quick security check"],
]) {
  test(`LinkedIn's "${text}" ends the run with its own words, nothing in it clicked (${step})`, async () => {
    const page = await open(browser, profileHtml('direct', {modal: sign(text, inner)}));
    await page.evaluate(() => { window.__ok = 0; document.getElementById('sign-ok').addEventListener('click', () => window.__ok++); });
    for (const note of ['Hi {name}', '']) {
      await page.evaluate(() => { document.getElementById('modal').style.display = 'none'; });
      const out = await run(page, note, {autoSend: true}, () => ({ok: window.__ok}));
      assert.equal(out.res.step, step, JSON.stringify(out.res));
      assert.equal(out.res.ok, false);
      assert.equal(out.res.clicked, true);
      assert.ok(out.res.linkedin.includes(text.slice(0, 20)), out.res.linkedin);
      assert.equal(out.ok, 0, "LinkedIn's dialog is left alone");
    }
    await page.close();
  });
}

test('the weekly limit shown after Send is caught, and Send was pressed only once', async () => {
  const page = await open(browser, profileHtml('direct', {extra: sign("You've reached the weekly invitation limit").replace('id="modal"', 'id="limit"')}));
  await page.evaluate(() => {
    window.__sends = 0;
    document.querySelector('#modal [aria-label="Send invitation"]').addEventListener('click', () => { window.__sends++; document.getElementById('limit').style.display = 'block'; });
  });
  const out = await run(page, 'Hi {name}', {autoSend: true}, () => ({sends: window.__sends}));
  assert.equal(out.res.step, 'weekly-limit', JSON.stringify(out.res));
  assert.equal(out.res.sendPressed, true);
  assert.equal(out.sends, 1);
  await page.close();
});

test('"no free personalised notes left" ends only this run, and a chat already open is never read as a sign', async () => {
  const upsell = `<div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none"><h2>You're out of free personalized invitations</h2>
    <button aria-label="Send without a note"><span>Send without a note</span></button></div>`;
  const page = await open(browser, profileHtml('direct', {modal: upsell}));
  const out = await run(page, 'Hi {name}', {});
  assert.equal(out.res.step, 'note-limit', JSON.stringify(out.res));
  const chat = await open(browser, profileHtml('direct', {extra: `<div role="dialog"><p>Sorry, I've reached the weekly invitation limit</p></div>`}));
  assert.equal((await run(chat, 'Hi {name}', {})).res.step, 'filled', 'the chat was open before the run');
  await page.close(); await chat.close();
});

test('Stop ends a run at its next step: before Connect nothing is pressed; after it, never Send', async () => {
  const slow = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1></section></body></html>`);
  const early = slow.evaluate(() => globalThis.hyplugLiConnect.connectWithNote('Hi', {autoSend: true}));
  await slow.evaluate(() => new Promise(r => { setTimeout(() => { globalThis.hyplugLiConnect.stopped = true; r(); }, 300); }));
  assert.deepEqual(await early, {ok: false, step: 'stopped', reason: 'Stopped before anything was pressed.'});
  // An invitation whose note step never comes: Stop while it waits.
  const page = await open(browser, profileHtml('direct', {modal: '<div id="modal" class="send-invite" role="dialog" style="display:none"><p>Loading…</p><button aria-label="Send invitation" id="s">Send</button></div>'}));
  await page.evaluate(() => { window.__sends = 0; document.getElementById('s').addEventListener('click', () => window.__sends++); });
  const late = page.evaluate(() => globalThis.hyplugLiConnect.connectWithNote('Hi {name}', {autoSend: true}));
  await page.evaluate(() => new Promise(r => { setTimeout(() => { globalThis.hyplugLiConnect.stopped = true; r(); }, 1200); }));
  const res = await late;
  assert.equal(res.step, 'stopped');
  assert.equal(res.clicked, true);
  assert.equal(await page.evaluate(() => window.__sends), 0);
  await slow.close(); await page.close();
});

test('a warning inside a working invitation ("close to the weekly limit", "3 personalized invitations left") is no stop sign', async () => {
  for (const words of ["You're close to the weekly invitation limit.", "You're approaching the weekly invitation limit.", 'You have 3 personalized invitations left this month.']) {
    const modal = MODAL.replace('<h2>Add a note to your invitation?</h2>', `<h2>Add a note to your invitation?</h2><p>${words}</p>`);
    const page = await open(browser, profileHtml('direct', {modal}));
    const out = await run(page, 'Hi {name}', {}, () => ({filled: document.querySelector('#custom-message').value}));
    assert.equal(out.res.step, 'filled', words + ' ' + JSON.stringify(out.res));
    assert.equal(out.filled, 'Hi Ravi');
    await page.close();
  }
});

test("a More menu drawn as a dialog, still open after Connect, is never read as LinkedIn's answer", async () => {
  const page = await open(browser, `<!doctype html><html><body><section id="topcard"><h1>Ravi Kumar</h1><button aria-label="More" id="profmore">More</button></section>
    <div id="menu" role="dialog" style="display:none;position:fixed;top:60px;left:400px">
      <div role="button" tabindex="0" aria-label="Invite Ravi Kumar to connect"><span>Connect</span></div>
      <a href="#help">Can't send invitation? Learn why</a></div>
    ${MODAL}
    <script>document.addEventListener('click', function(e){ var t=e.target.closest('button, [role="button"]'); if(!t) return;
      if (t.id==='profmore'){ document.getElementById('menu').style.display='block'; return; }
      if ((t.getAttribute('aria-label')||'').indexOf('to connect')>=0){ document.getElementById('modal').style.display='block'; return; }
      if ((t.textContent||'').trim()==='Add a note'){ document.getElementById('note-wrap').style.display='block'; t.style.display='none'; } });</script></body></html>`);
  const out = await run(page, 'Hi {name}', {}, () => ({filled: document.querySelector('#custom-message').value}));
  assert.equal(out.res.step, 'filled', JSON.stringify(out.res));
  assert.equal(out.filled, 'Hi Ravi');
  await page.close();
});

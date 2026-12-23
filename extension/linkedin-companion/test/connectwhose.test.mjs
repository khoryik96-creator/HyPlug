// Whose profile the page shows, for Connect + note (companion 1.25.4), in a real browser: LinkedIn changes the address,
// the title and the page in any order, so the top card's own links decide; with none, the title, the address's words
// and the time do, and the last person is never invited for the next. The page is made like the one a recruiter
// reported: a hidden h1, the name in an h2, one section round the page, the strip "Connect if you know each other" at
// the foot of the card, and other people's Connect in a rail that is no side column.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {after, before, test} from 'node:test';

import {FILES, launch, run} from './livepage.mjs';

const code = FILES.map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n;\n');
const HOST = 'https://www.linkedin.com';
const DANA = HOST + '/in/dana-lim';
const slugOf = name => name.toLowerCase().replace(' ', '-');
let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

/** The reported page: links (the card's Contact info), label (Connect named, "Invite X to connect"), head (what heads it). */
const profile = (name, {links = true, label = true, head = 'h2', slug = slugOf(name)} = {}) => {
  const connect = who => `<button data-who="${who}"${label ? ` aria-label="Invite ${who} to connect"` : ''}><span>Connect</span></button>`;
  return `<section><div id="card"><div><${head}>${name}</${head}><p>Finance Manager</p>
    ${links ? `<a href="/in/${slug}/overlay/contact-info/">Contact info</a>` : ''}
    <p><a href="/in/mei-tan/">Mei Tan</a> is a mutual connection</p>
    <button>Follow</button><button>View in Recruiter</button><button aria-label="More">...</button></div>
    <div><p>Connect if you know each other</p>${connect(name)}</div></div>
    <div><h2>More profiles for you</h2><ul>${['Mei Tan', 'Ravi Kumar'].map(n => `<li><a href="/in/${slugOf(n)}/">${n}</a>${connect(n)}</li>`).join('')}</ul>
    <h2>Explore Premium profiles</h2><ul><li><a href="/in/ravi-kumar-9/">Ravi Kumar</a><button aria-label="Message Ravi Kumar">Message</button></li></ul></div></section>`;
};
const document_ = (name, opts) => `<!doctype html><title>${name} | LinkedIn</title><h1 style="position:absolute;width:1px;height:1px;overflow:hidden">LinkedIn</h1>
  <main>${profile(name, opts)}</main><div><h2>Messaging</h2><a href="/messaging/thread/1/">Mei Tan</a></div>
  <div id="modal" role="dialog" class="artdeco-modal send-invite" style="display:none"><button id="an"><span class="artdeco-button__text">Add a note</span></button>
    <div id="nw" style="display:none"><textarea id="custom-message"></textarea></div><button aria-label="Send invitation">Send</button></div>
  <script>window.pressed = []; document.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.who) { pressed.push(b.dataset.who); modal.style.display = 'block'; } else if (b.id === 'an') { nw.style.display = 'block'; b.style.display = 'none'; } });</script>`;

/** Loaded at one address; then, a second later, LinkedIn moves on to another without reloading (to), as change() does in the page. */
async function shown(from, name, opts, to, redraw) {
  const page = await browser.newPage({viewport: {width: 1200, height: 900}});
  await page.route(HOST + '/**', route => route.fulfill({contentType: 'text/html', body: document_(name, opts)}));
  await page.goto(from);
  if (to) {
    await page.waitForTimeout(1000);
    await page.evaluate(([url, next, html]) => {
      history.pushState({}, '', url);
      if (next) { document.title = next + ' | LinkedIn'; document.querySelector('main').innerHTML = html; }
    }, [to, redraw?.name, redraw && profile(redraw.name, redraw)]);
  }
  await page.addScriptTag({content: code});
  return page;
}
const marks = () => ({pressed: window.pressed, note: document.getElementById('custom-message').value});
const same = {staleTitle: 'Dana Lim | LinkedIn'}; // the title is as it was when the address changed: the four ways it goes wrong

test("the page's own links prove it, whatever the title did: the strip's Connect is pressed, never the rail's", async () => {
  for (const label of [true, false]) {
    const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {}, '/in/dana-lim/', {name: 'Dana Lim', label});
    const out = await run(page, 'Hi {name}', {profile: DANA, ...same, since: 100}, marks);
    assert.equal(out.res.step, 'filled', JSON.stringify(out.res));
    assert.deepEqual([out.pressed, out.note], [['Dana Lim'], 'Hi Dana'], 'the name is the heading on screen, not the hidden h1');
    await page.close();
  }
});

test('the name as plain text, and an address that says nothing of it: the contact info still proves it', async () => {
  const page = await shown(HOST + '/in/ACoAAB123/', 'Dana Lim', {head: 'p', slug: 'xk29-qz', label: false}, '/in/xk29-qz/');
  const out = await run(page, 'Hi {name}', {profile: HOST + '/in/xk29-qz', ...same, since: 100, lastName: 'Dana Lim', lastSlug: 'acoaab123'}, marks);
  assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], JSON.stringify(out.res));
  await page.close();
});

test('with no link of its own in the card, the name in the address, or a page loaded at it, is enough', async () => {
  const moved = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {}, '/in/dana-lim/', {name: 'Dana Lim', links: false});
  const started = Date.now();
  const out = await run(moved, 'Hi {name}', {profile: DANA, ...same, since: 100, lastName: 'Arif Rahman'}, marks);
  assert.deepEqual([out.res.step, out.pressed], ['filled', ['Dana Lim']], JSON.stringify(out.res));
  assert.ok(Date.now() - started > 1800, 'given a moment first: LinkedIn may still be redrawing');
  const fresh = await shown(HOST + '/in/xk29-qz/', 'Dana Lim', {links: false});
  const loaded = await run(fresh, 'Hi {name}', {profile: HOST + '/in/xk29-qz', ...same, since: 5000}, marks);
  assert.deepEqual([loaded.res.step, loaded.pressed], ['filled', ['Dana Lim']], JSON.stringify(loaded.res));
  await moved.close(); await fresh.close();
});

test("the last person's page at the next one's address is refused, however long it stays; the answer helps", async () => {
  const last = {lastName: 'Arif Rahman', lastSlug: 'arif-rahman', since: 60000};
  for (const [to, opts, more, why] of [
    ['/in/dana-lim/', {}, {}, /the card links to another profile/],
    ['/in/dana-lim/', {links: false}, {}, /may still be the last person's/],
    ['/in/dana-lim/', {links: false}, {lastName: ''}, /may still be the last person's/], // who came before is not known
    ['/in/mei-tan/', {links: false, label: false}, {}, /may still be the last person's/], // a mutual connection of theirs: linked in their card
    ['/in/ACoAAB999/', {}, {}, /the card links to another profile/], // a member number: the page's links never use it
  ]) {
    const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', opts, to);
    await page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 120000; }); // loaded two minutes ago
    const out = await run(page, 'Hi {name}', {profile: HOST + to, staleTitle: 'Arif Rahman | LinkedIn', ...last, ...more}, marks);
    assert.deepEqual([out.res.step, out.res.clicked, out.pressed], ['profile-mismatch', undefined, []], to + JSON.stringify(out.res));
    assert.match(out.res.reason, /nothing was pressed\. Open the profile in a new tab/);
    assert.match(out.res.debug, why);
    assert.doesNotMatch(out.res.debug, /Arif|Dana|Mei|rahman|lim\b/i, 'no names in the details');
    await page.close();
  }
});

test("the title already the next person's while the card is still the last one's: waited for, then theirs", async () => {
  const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {}, '/in/dana-lim/');
  await page.evaluate(html => { document.title = 'Dana Lim | LinkedIn'; setTimeout(() => { document.querySelector('main').innerHTML = html; }, 900); }, profile('Dana Lim'));
  const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 100, lastName: 'Arif Rahman'}, marks);
  assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], JSON.stringify(out.res));
  await page.close();
});

test("already connected: nobody else's Connect on the page is pressed, named or not", async () => {
  for (const label of [true, false]) {
    const page = await shown(DANA + '/', 'Dana Lim', {label});
    await page.evaluate(() => { document.querySelector('[data-who="Dana Lim"]').remove(); });
    const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim'}, marks);
    assert.deepEqual([out.res.step, out.pressed], ['find-connect', []], JSON.stringify(out.res));
    await page.close();
  }
});

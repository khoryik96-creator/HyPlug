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

const AWAY = page => page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 120000; }); // loaded two minutes ago
const ARIF = {lastName: 'Arif Rahman', lastSlug: 'arif-rahman'};
const pressedNothing = (out, why) => {
  assert.deepEqual([out.res.step, out.res.clicked, out.pressed], ['profile-mismatch', undefined, []], JSON.stringify(out.res));
  assert.match(out.res.debug, why);
};

test("a card half redrawn: its contact info is the next person's, the name and Connect still the last one's: nobody is invited", async () => {
  for (const [head, title, why] of [
    ['h1', 'Dana Lim', /heading and title disagree/],
    ['h2', 'Dana Lim', /no name on the page yet/], // the title's name is nowhere, the last person's is
    ['h1', '', /may still be the last person's/], // the title not changed yet either
    ['h2', '', /may still be the last person's/],
  ]) {
    for (const label of [true, false]) {
      const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {head, label}, '/in/dana-lim/');
      await page.evaluate(t => { if (t) document.title = t + ' | LinkedIn'; document.querySelector('#card a').href = '/in/dana-lim/overlay/contact-info/'; }, title);
      await AWAY(page);
      const out = await run(page, 'Hi {name}', {profile: DANA, ...(title ? {expectName: title} : {staleTitle: 'Arif Rahman | LinkedIn'}), since: 60000, ...ARIF}, marks);
      pressedNothing(out, why);
      await page.close();
    }
  }
});

test("the same half redrawn card, a link to a person before the last one's name (their photo, a colleague): still nobody is invited", async () => {
  for (const head of ['h2', 'p']) {
    for (const link of ['/in/arif-rahman/', '/in/ACoAAB999/', '/in/mei-tan/']) {
      const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {head, label: false}, '/in/dana-lim/');
      await page.evaluate(to => {
        document.title = 'Dana Lim | LinkedIn'; document.querySelector('#card a').href = '/in/dana-lim/overlay/contact-info/';
        document.querySelector('#card').insertAdjacentHTML('afterbegin', `<a href="${to}"><img width="80" height="80"></a>`);
      }, link);
      await AWAY(page);
      pressedNothing(await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 60000, ...ARIF}, marks), /no name on the page yet/);
      await page.close();
    }
  }
});

test("the card is the next person's but the name is drawn late: waited for, and the note has the right name", async () => {
  for (const head of ['h1', 'h2']) {
    const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {}, '/in/dana-lim/', {name: 'Dana Lim', head, label: false});
    await page.evaluate(h => { const el = document.querySelector('#card ' + h); el.textContent = 'Arif Rahman'; setTimeout(() => { el.textContent = 'Dana Lim'; }, 1200); }, head);
    const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 300, ...ARIF}, marks);
    assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], head + JSON.stringify(out.res));
    await page.close();
  }
});

test('a member number turned into their own address, the name followed by more: the right person, and only the name in the note', async () => {
  for (const [name, title = name] of [['Dana Lim | PMP'], ['Dana Lim - CFA'], ['Dana Lim, PhD', 'Dana Lim']]) {
    const page = await shown(HOST + '/in/ACoAAB123/', name, {slug: 'dana-lim'}, '/in/dana-lim/');
    await page.evaluate(t => { document.title = t + ' | LinkedIn'; }, title); await AWAY(page);
    const out = await run(page, 'Hi {name} ({fullname})', {profile: DANA, staleTitle: title + ' | LinkedIn', since: 3000, lastName: 'Dana Lim', lastSlug: 'acoaab123'}, marks);
    assert.deepEqual([out.res.step, out.pressed, out.note.slice(0, 17)], ['filled', [name], 'Hi Dana (Dana Lim'], JSON.stringify(out.res));
    assert.doesNotMatch(out.note, /PMP|CFA/);
    await page.close();
  }
});

test("no name of theirs on the page, only in the tab's title: the card may be the last person's, so nothing is pressed", async () => {
  const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {links: false, label: false}, '/in/dana-lim/');
  await page.evaluate(() => { document.title = 'Dana Lim | LinkedIn'; }); await AWAY(page);
  pressedNothing(await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 60000, ...ARIF}, marks), /no name on the page yet/);
  await page.close();
});

test("the next person has the last one's name: time never decides, their own contact info or a page loaded there does", async () => {
  const next = HOST + '/in/dana-lim-77', opts = {profile: next, ...same, since: 60000, lastName: 'Dana Lim', lastSlug: 'dana-lim'};
  const old = await shown(DANA + '/', 'Dana Lim', {links: false}, '/in/dana-lim-77/'); await AWAY(old);
  pressedNothing(await run(old, 'Hi {name}', opts, marks), /the last person has the same name/);
  const drawn = await shown(DANA + '/', 'Dana Lim', {}, '/in/dana-lim-77/', {name: 'Dana Lim', slug: 'dana-lim-77'}); await AWAY(drawn);
  const loaded = await shown(next + '/', 'Dana Lim', {links: false});
  for (const page of [drawn, loaded]) {
    const out = await run(page, 'Hi {name}', opts, marks);
    assert.deepEqual([out.res.step, out.pressed], ['filled', ['Dana Lim']], JSON.stringify(out.res));
  }
  for (const page of [old, drawn, loaded]) await page.close();
});

/** Another title over the suggestions than HyPlug knows, and maybe a Follow beside each Connect; own: where this person's Connect is. */
const rail = (page, {title = '<p>More for you</p>', follow = false, own = 'none'} = {}) => page.evaluate(([html, more, where]) => {
  document.querySelectorAll('section h2').forEach(h => { if (!h.closest('#card')) h.outerHTML = html; });
  if (more) document.querySelectorAll('section li').forEach(li => li.insertAdjacentHTML('beforeend', '<button>Follow</button>'));
  const mine = document.querySelector('#card [data-who]'); mine.parentElement.remove();
  if (where !== 'more') return;
  document.body.insertAdjacentHTML('beforeend', '<div id="pop" style="display:none;position:fixed;top:300px;left:300px"></div>');
  pop.append(mine);
  document.querySelector('[aria-label="More"]').addEventListener('click', () => { pop.style.display = 'block'; });
}, [title, follow, own]);

test("suggestions under a title HyPlug does not know, in one section with the card: never pressed, at a member number or with a Follow beside", async () => {
  for (const [at, opts, how, want] of [
    ['/in/ACoAAB123', {}, {}, []],
    ['/in/ACoAAB123', {head: 'h1'}, {title: '<h2>Plus de profils pour vous</h2>'}, []],
    ['/in/ACoAAB123', {links: false}, {}, []], // her own address is not known
    ['/in/ACoAAB123', {}, {own: 'more'}, ['Dana Lim']],
    ['/in/dana-lim', {}, {follow: true}, []],
    ['/in/dana-lim', {}, {follow: true, own: 'more'}, ['Dana Lim']],
  ]) {
    const page = await shown(HOST + at + '/', 'Dana Lim', {label: false, ...opts});
    await rail(page, how);
    const out = await run(page, 'Hi {name}', {profile: HOST + at, expectName: 'Dana Lim'}, marks);
    assert.deepEqual([out.res.step, out.pressed], [want.length ? 'filled' : 'find-connect', want], at + JSON.stringify([opts, how, out.res]));
    await page.close();
  }
});

test("a suggestion of the same name, its Connect labelled so: never pressed, this person's own is", async () => {
  for (const [name, other, own] of [['Ravi Kumar', 'Ravi Kumar', 'more'], ['Ravi Kumar Singh', 'Ravi Singh', 'none']]) {
    const slug = name.toLowerCase().replaceAll(' ', '-');
    const page = await shown(HOST + `/in/${slug}/`, name, {slug});
    await rail(page, {own});
    await page.evaluate(n => { const li = document.querySelector('section li'); li.innerHTML = `<a href="/in/ravi-77/">${n}</a><button data-who="the other" aria-label="Invite ${n} to connect">Connect</button>`; }, other);
    const out = await run(page, 'Hi {name}', {profile: HOST + '/in/' + slug, expectName: name}, marks);
    assert.deepEqual([out.res.step, out.pressed], own === 'more' ? ['filled', [name]] : ['find-connect', []], JSON.stringify(out.res));
    await page.close();
  }
});

test('an h1 set far off the screen is not the name', async () => {
  const page = await shown(DANA + '/', 'Dana Lim', {});
  await page.evaluate(() => { document.querySelector('h1').style = 'position:absolute;left:-9999px'; });
  const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 5000}, marks);
  assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], JSON.stringify(out.res));
  await page.close();
});

const suggested = '<li><a href="/in/dana-lim/" aria-label="View profile"><img width="40" height="40"></a><p>Dana Lim</p><button>Message</button></li>';
test("the next person's name as plain text in a suggestion, under the last person's own card: it heads nothing, and nobody is invited", async () => {
  for (const [contact, more] of [
    ['', ARIF], ['', {}], // who came before known, and not
    ['dana-lim', ARIF], // a card half redrawn: its contact info is hers already
  ]) {
    const page = await shown(HOST + '/in/arif-rahman/', 'Arif Rahman', {links: !!contact, label: false}, '/in/dana-lim/');
    await page.evaluate(([li, slug]) => {
      document.title = 'Dana Lim | LinkedIn';
      document.querySelector('section ul').innerHTML = li;
      document.querySelector('#card p a').remove(); // the mutual connection's
      if (slug) document.querySelector('#card a').href = `/in/${slug}/overlay/contact-info/`;
    }, [suggested, contact]);
    await AWAY(page);
    const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim', since: 60000, ...more}, marks);
    pressedNothing(out, contact ? /the last person's name still heads the page/ : /no name on the page yet/);
    await page.close();
  }
});

test("a suggestion or a search result of the same name is no heading, where the name stands beside the photo's link", async () => {
  const page = await shown(DANA + '/', 'Dana Lim, PhD', {head: 'p', label: false, slug: 'dana-lim'}); // the title says less than the card
  await page.evaluate(() => {
    document.title = 'Dana Lim | LinkedIn';
    document.querySelector('#card [data-who]').remove(); // already connected
    document.querySelector('section li').innerHTML = '<a href="/in/dana-lim-77/"><img width="40" height="40"></a><p>Dana Lim</p><button data-who="the other Dana Lim">Connect</button><button>Follow</button>';
  });
  const out = await run(page, 'Hi {name}', {profile: DANA, expectName: 'Dana Lim'}, marks);
  assert.deepEqual([out.res.step, out.pressed], ['find-connect', []], JSON.stringify(out.res));
  await page.close();
});

test("her own photo linked to her own profile, before her name: still her heading", async () => {
  for (const at of ['/in/dana-lim', '/in/ACoAAB123']) {
    const page = await shown(HOST + at + '/', 'Dana Lim', {slug: 'dana-lim'});
    await page.evaluate(() => { document.querySelector('#card').insertAdjacentHTML('afterbegin', '<a href="/in/dana-lim/"><img width="80" height="80"></a>'); });
    const out = await run(page, 'Hi {name}', {profile: HOST + at, expectName: 'Dana Lim', since: 5000, ...ARIF}, marks);
    assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], at + JSON.stringify(out.res));
    await page.close();
  }
});

test("the last person's page still being received when the next one is clicked was not loaded at the next one's address", async () => {
  const page = await browser.newPage({viewport: {width: 1200, height: 900}});
  await page.route(HOST + '/**', async route => {
    const slow = route.request().url().endsWith('/slow.js');
    if (slow) await new Promise(resolve => { setTimeout(resolve, 2500); });
    await route.fulfill(slow ? {contentType: 'text/javascript', body: ''} : {contentType: 'text/html', body: document_('Arif Rahman', {links: false}) + '<script src="/slow.js"></script>'});
  });
  await page.goto(HOST + '/in/arif-rahman/', {waitUntil: 'commit'});
  await page.waitForSelector('#modal', {state: 'attached'});
  await page.waitForTimeout(300);
  await page.evaluate(() => { history.pushState({}, '', '/in/dana-lim/'); window.changed = performance.now(); });
  await page.waitForLoadState('load');
  await page.addScriptTag({content: code});
  const since = await page.evaluate(() => performance.now() - window.changed);
  pressedNothing(await run(page, 'Hi {name}', {profile: DANA, staleTitle: 'Arif Rahman | LinkedIn', since, ...ARIF}, marks), /may still be the last person's.*loaded here=no/);
  await page.close();
});

test("found by a search: a title still the search's is nobody's name, so its words in the page are not greeted", async () => {
  const page = await shown(HOST + '/search/results/people/', 'Mei Tan', {}, '/in/xk29-qz/', {name: 'Dana Lim', slug: 'xk29-qz'});
  await page.evaluate(() => { document.title = 'finance manager | Search | LinkedIn'; }); await AWAY(page);
  const opts = {profile: HOST + '/in/xk29-qz', since: 60000, lastName: ''};
  pressedNothing(await run(page, 'Hi {name}', {...opts, staleTitle: 'finance manager | Search | LinkedIn'}, marks), /may still be the last person's/); // "Finance Manager" is on her card
  await page.evaluate(() => { document.title = 'Dana Lim | LinkedIn'; });
  const out = await run(page, 'Hi {name}', {...opts, expectName: 'Dana Lim', since: 100}, marks);
  assert.deepEqual([out.res.step, out.pressed, out.note], ['filled', ['Dana Lim'], 'Hi Dana'], JSON.stringify(out.res));
  await page.close();
});

test("the title still the last person's, who stood at a member number, on the next one's card: nobody is greeted by it", async () => {
  const page = await shown(HOST + '/in/ACoAAB123/', 'Arif Rahman', {}, '/in/dana-lim/', {name: 'Dana Lim'});
  await page.evaluate(() => { document.title = 'Arif Rahman | LinkedIn'; }); await AWAY(page);
  const out = await run(page, 'Hi {name}', {profile: DANA, staleTitle: 'Arif Rahman | LinkedIn', since: 60000, lastName: 'Arif Rahman', lastSlug: 'acoaab123'}, marks);
  pressedNothing(out, /no name on the page yet/);
  await page.close();
});

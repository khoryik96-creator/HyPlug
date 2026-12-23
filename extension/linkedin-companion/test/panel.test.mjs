// The side panel (1.14.0): the worker points Chrome's panel at panel.html,
// answers only that page, and says what it shows; the popup opens the panel
// inside the click; Undock closes it, on Chrome before 141 by itself.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';

import {app, browser, plain, profile} from './browser.mjs';
import {page, settle} from './page.mjs';

const PANEL = {id: 'companion', url: 'chrome-extension://companion/panel.html'};
const state = (b, sender = PANEL) => b.sendFrom({action: 'panelState', args: {windowId: 7}}, sender).then(plain);
const signedIn = (tabId, ask) => (ask.step === 'importReady' ? {ready: true} : undefined);

/** A LinkedIn tab in front in window 7 (the HyPlug tab behind it). */
function front(b, url, title) {
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url, title, status: 'complete', active: true, windowId: 7, groupId: -1});
}

test('points Chrome side panel at panel.html each time the worker starts', () => {
  assert.deepEqual(browser().panel.options, [{path: 'panel.html', enabled: true}]);
  assert.doesNotThrow(() => browser({sidePanel: false}), 'a Chrome without the side panel still runs the rest');
});

test("after an update, 1.16.0's remembered panel tab (hyplugPanelTab) is dropped: nothing reads it since 1.16.1", async () => {
  const b = browser({stored: {hyplugPanelTab: 'connect'}});
  await b.installed('update');
  assert.equal('hyplugPanelTab' in b.store.local, false);
  assert.ok(b.store.local.hiringplugOrigins, 'the rest is kept');
});

test('tells its panel the connected HyPlug and the LinkedIn profile in front', async () => {
  const b = browser({hyplug: signedIn});
  assert.deepEqual((await state(b)).result, {
    version: '1.0.0', hyplug: {origin: app, connected: true, open: true, signedIn: true, off: []}, tab: {kind: 'other'},
  });
  front(b, profile + '/?miniProfileUrn=x', '(3) Mary-Jane Tan - Talent Lead - Maju Logistik | LinkedIn');
  assert.deepEqual((await state(b)).result.tab, {kind: 'profile', url: profile, name: 'Mary-Jane Tan'});
  b.tabs.get(20).url = 'https://www.linkedin.com/feed/';
  assert.deepEqual((await state(b)).result.tab, {kind: 'linkedin'});
  b.tabs.get(20).url = profile + '/details/experience/';
  assert.deepEqual((await state(b)).result.tab, {kind: 'linkedin'}, "only the profile's own page is the profile");
});

test("a profile's name comes from its tab title; LinkedIn alone (still loading) is none", async () => {
  const {nameOf, profileOf} = browser().context.hyplugSidePanel;
  assert.equal(nameOf('Ana Lim | LinkedIn'), 'Ana Lim');
  assert.equal(nameOf('(12) Siti Nur Aisyah – HR Manager | LinkedIn'), 'Siti Nur Aisyah');
  assert.equal(nameOf('LinkedIn'), '');
  assert.equal(profileOf('https://www.linkedin.com/in/ana-lim-example/'), profile);
  assert.equal(profileOf('https://evil.test/in/ana-lim-example'), '');
});

test('a HyPlug that is open but signed out (no answer) or not open is said so, without waiting long', async () => {
  const silent = browser({hyplug: () => new Promise(() => {})}); // a bridge whose page never answers
  const started = Date.now();
  assert.deepEqual((await state(silent)).result.hyplug, {origin: app, connected: true, open: true, signedIn: false, off: []});
  assert.ok(Date.now() - started < 3000, 'answered within the short wait');
  const none = browser({origins: []});
  assert.deepEqual((await state(none)).result.hyplug, {origin: '', connected: false, open: false, signedIn: false, off: []});
});

test('signed in as soon as one HyPlug tab says so, though another HyPlug tab never answers', async () => {
  const b = browser({hyplug: (tabId, ask) => (tabId === 1 && ask.step === 'importReady' ? {ready: true} : new Promise(() => {}))});
  b.tabs.set(2, {id: 2, url: app + '/#/login', status: 'complete', active: true, windowId: 9, groupId: -1, lastAccessed: 99});
  const started = Date.now();
  assert.equal((await state(b)).result.hyplug.signedIn, true);
  assert.ok(Date.now() - started < 1000, 'not held up by the silent tab');
});

test("a panel that could not learn its window is told so, never shown another window's tab", async () => {
  const b = browser({hyplug: signedIn});
  b.tabs.get(1).active = false;
  b.tabs.set(20, {id: 20, url: profile, title: 'Ana Lim | LinkedIn', status: 'complete', active: true, windowId: 9, groupId: -1});
  const reply = plain(await b.sendFrom({action: 'panelState', args: {}}, PANEL));
  assert.deepEqual(reply.result.tab, {kind: 'unknown'});
  assert.equal(reply.result.hyplug.signedIn, true, 'HyPlug is still shown');
});

test("after LinkedIn's address moves to another profile, the old title is no name until the title changes", async () => {
  const b = browser();
  front(b, profile, 'Ana Lim | LinkedIn');
  assert.equal((await state(b)).result.tab.name, 'Ana Lim');
  const next = 'https://www.linkedin.com/in/ben-ong-example';
  b.navigate(20, next + '/'); // the address first, the title still Ana's
  assert.deepEqual((await state(b)).result.tab, {kind: 'profile', url: next, name: ''});
  const retitle = title => { const t = b.tabs.get(20); t.title = title; b.listeners.updated.forEach(f => f(20, {title}, {...t})); };
  retitle('Ben Ong | LinkedIn');
  assert.equal((await state(b)).result.tab.name, 'Ben Ong');
  b.navigate(20, next + '/?miniProfileUrn=x'); // the same profile: its name stays
  assert.equal((await state(b)).result.tab.name, 'Ben Ong');
  const t = b.tabs.get(20);
  Object.assign(t, {url: profile, title: 'Ana Lim | LinkedIn'}); // address and title in one event
  b.listeners.updated.forEach(f => f(20, {url: profile, title: t.title}, {...t}));
  assert.equal((await state(b)).result.tab.name, 'Ana Lim');
});

// The four ways a tab's title was already the right person's and never changed again (companion 1.25.4): the panel said
// "LinkedIn profile", and Connect + note took the page for the last person's, for ever.
const dana = 'https://www.linkedin.com/in/dana-lim', arif = 'https://www.linkedin.com/in/arif-rahman';
/** A LinkedIn tab whose events come as Chrome's do, on a clock of the test's own; next(): the worker stopped and started again. */
function tabOf(url, title) {
  let b = browser(), now = Date.now();
  const clock = () => { vm.runInContext('Date', b.context).now = () => now; }; // the worker's own clock
  clock();
  front(b, 'https://www.linkedin.com/feed/', 'Feed | LinkedIn');
  const tell = change => { Object.assign(b.tabs.get(20), change); b.listeners.updated.forEach(f => f(20, change, {...b.tabs.get(20)})); };
  const t = {
    wait: ms => { now += ms; },
    moves: to => { tell({url: to}); },
    titled: name => { tell({title: name + ' | LinkedIn'}); },
    reloads: () => { tell({status: 'loading'}); tell({status: 'complete'}); }, // F5: the same address and title
    shown: async () => (await state(b)).result.tab.name,
    next: async () => {
      const session = await b.context.chrome.storage.session.get('hyplugTabTitles'), tab = b.tabs.get(20);
      b = browser({session}); clock(); front(b, tab.url, tab.title);
    },
  };
  return {...t, open: async () => { await t.shown(); t.moves(url); t.titled(title); t.wait(20000); assert.equal(await t.shown(), title); }};
}

test('a title that came just before the address is the next person', async () => {
  for (const restart of [false, true]) {
    const t = tabOf(arif + '/', 'Arif Rahman');
    await t.open();
    if (restart) await t.next(); // the worker had stopped, as Chrome stops it after half a minute
    t.titled('Dana Lim'); t.wait(200); t.moves('https://www.linkedin.com/in/xk29-qz/');
    assert.equal(await t.shown(), 'Dana Lim');
    t.wait(20000); t.moves(arif + '/'); // back: the address first
    assert.equal(await t.shown(), '', "never the last person's name between two people");
    t.wait(60000);
    assert.equal(await t.shown(), '', 'however long LinkedIn takes');
    t.titled('(2) Dana Lim'); // only the unread count changed
    assert.equal(await t.shown(), '');
    t.titled('Arif Rahman');
    assert.equal(await t.shown(), 'Arif Rahman');
  }
});

test('Contact info or a section of a profile, opened and closed, is the same person', async () => {
  for (const section of ['/overlay/contact-info/', '/details/experience/', '/recent-activity/all/']) {
    const t = tabOf(dana + '/', 'Dana Lim');
    await t.open();
    t.moves('https://www.linkedin.com/in/Dana-Lim' + section); t.wait(500); t.moves(dana + '/');
    assert.equal(await t.shown(), 'Dana Lim', section);
  }
});

test("a member number turned into the person's own address keeps their name", async () => {
  const t = tabOf('https://www.linkedin.com/in/ACoAAB123/', 'Dana Lim');
  await t.open();
  t.moves(dana + '/');
  assert.equal(await t.shown(), 'Dana Lim', "the address has the name's words");
  const odd = tabOf('https://www.linkedin.com/in/ACoAAB123/', 'Dana Lim');
  await odd.open();
  odd.moves('https://www.linkedin.com/in/xk29-qz/');
  assert.equal(await odd.shown(), '', 'it may be another person LinkedIn is still loading');
  odd.wait(6000);
  assert.equal(await odd.shown(), 'Dana Lim', 'the page has settled');
});

test("another page opened and left before it had a title of its own is no last person: back, the name is there at once", async () => {
  for (const between of ['https://www.linkedin.com/feed/', 'https://www.linkedin.com/preload/custom-invite/?vanityName=xk29-qz', arif + '/']) {
    const t = tabOf('https://www.linkedin.com/in/xk29-qz/', 'Dana Lim');
    await t.open();
    t.moves(between); t.wait(1200);
    t.moves('https://www.linkedin.com/in/xk29-qz/');
    assert.equal(await t.shown(), 'Dana Lim', between);
    t.moves(arif + '/'); t.wait(60000);
    assert.equal(await t.shown(), '', 'and still never the next person');
  }
});

test('a reload keeps the name: nothing is left of the last person', async () => {
  const t = tabOf(arif + '/', 'Arif Rahman');
  await t.open();
  t.titled('Dana Lim'); t.moves(dana + '/'); // both at once, the title first
  t.reloads(); t.wait(1000);
  assert.equal(await t.shown(), 'Dana Lim');
});

test('answers only its own panel: never a tab, a framed copy, the popup or another extension', async () => {
  const b = browser({hyplug: signedIn});
  const refused = [
    {id: 'companion', tab: {id: 1, windowId: 7, index: 0}, frameId: 0, origin: app, url: app + '/'}, // the connected HyPlug's page
    {...PANEL, tab: {id: 1, windowId: 7, index: 0}, frameId: 3}, // panel.html framed inside a page
    {id: 'companion', url: 'chrome-extension://companion/popup.html'},
    {id: 'companion', url: 'chrome-extension://companion/panel.html.evil'},
    {id: 'other', url: 'chrome-extension://other/panel.html'},
    {id: 'companion'},
  ];
  for (const sender of refused) {
    for (const action of ['panelState', 'openHyPlug']) {
      const reply = plain(await b.sendFrom({action, args: {windowId: 7}}, sender));
      assert.ok(reply.error, `${action} from ${JSON.stringify(sender)}`);
      assert.equal(reply.result, undefined);
    }
  }
  assert.equal(b.tabs.size, 1, 'no tab opened for them');
  assert.ok((await state(b, {...PANEL, url: PANEL.url + '?from=popup'})).result, 'its own page with a query is still it');
});

test('Open HyPlug shows its tab, or opens the connected HyPlug in the panel window', async () => {
  const b = browser();
  b.tabs.get(1).active = false;
  assert.deepEqual(plain(await b.sendFrom({action: 'openHyPlug', args: {windowId: 7}}, PANEL)).result, {shown: true});
  assert.equal(b.tabs.get(1).active, true);
  b.tabs.delete(1);
  assert.deepEqual(plain(await b.sendFrom({action: 'openHyPlug', args: {windowId: 9}}, PANEL)).result, {opened: true});
  const opened = [...b.tabs.values()].find(t => t.url === app + '/');
  assert.equal(opened.windowId, 9);
  assert.match((await browser({origins: []}).sendFrom({action: 'openHyPlug', args: {}}, PANEL)).error, /Connect a HyPlug first/);
  assert.match((await b.sendFrom({action: 'readProfile'}, PANEL)).error, /does not know this action/);
});

/** Chrome's side panel API as a page sees it: open() only during a click (user activation). */
function sidePanel({close = true, fail = false} = {}) {
  const gesture = {active: false};
  const calls = {opened: [], closed: []};
  const api = {
    open: ({windowId}) => {
      if (!gesture.active) throw Error('`sidePanel.open()` may only be called in response to a user gesture.');
      calls.opened.push(windowId);
      return fail ? Promise.reject(Error('No active side panel for windowId: 7')) : Promise.resolve();
    },
    ...(close ? {close: async ({windowId}) => { calls.closed.push(windowId); }} : {}),
  };
  // A click as Chrome gives it: activation only while its handlers run synchronously.
  const click = el => { gesture.active = true; const done = el.click(); gesture.active = false; return done; };
  return {api, calls, click};
}

function popup(panelApi, windowId = 7) {
  const chrome = {
    sidePanel: panelApi, windows: {getCurrent: async () => ({id: windowId})},
    runtime: {getManifest: () => ({version: '1.14.0'}), getURL: p => 'chrome-extension://companion/' + p},
    storage: {local: {get: async () => ({})}}, tabs: {create: async () => ({})},
  };
  const globals = {hiringplugCheck: {isHyPlug: async () => true}, hiringplugWhatsApp: {isOn: async () => false}};
  return page(chrome, ['dock.js', 'popup.js'], globals);
}

test('the popup\'s button is named Dock (1.16.1: "Open beside the page" before)', () => {
  const html = readFileSync(new URL('../popup.html', import.meta.url), 'utf8');
  assert.match(html, /<button id="dock" type="button" class="quiet"[^>]*>Dock<\/button>/, 'its visible name, which is also its accessible name (no aria-label)');
  assert.match(html, /<button id="dock"[^>]* title="Dock: open the companion in Chrome's side panel"/, 'a tooltip says what Dock does');
  assert.doesNotMatch(html, /<button id="dock"[^>]*aria-label/);
  assert.doesNotMatch(html, /beside the page/);
});

test('the popup opens the panel inside the click (no wait before it), then closes itself', async () => {
  const s = sidePanel();
  const p = popup(s.api);
  await p.context.hyplugDock.ready; // the window looked up when the popup opened
  await s.click(p.el('dock'));
  assert.deepEqual(s.calls.opened, [7]);
  await settle();
  assert.equal(p.closed.count, 1, 'the popup closes once the panel is open');
  assert.equal(p.el('dock-status').textContent, '');
});

test("the popup says why the panel did not open: an old Chrome, an unknown window, Chrome's refusal", async () => {
  const old = popup(undefined);
  await old.context.hyplugDock.ready;
  await old.el('dock').click();
  assert.equal(old.el('dock-status').textContent, 'Docking needs Chrome 116 or newer.');
  const s = sidePanel();
  const lost = popup(s.api, null);
  await lost.context.hyplugDock.ready;
  await s.click(lost.el('dock'));
  assert.match(lost.el('dock-status').textContent, /could not tell which window/);
  const refused = sidePanel({fail: true});
  const r = popup(refused.api);
  await r.context.hyplugDock.ready;
  await refused.click(r.el('dock'));
  await settle();
  assert.equal(r.el('dock-status').textContent, 'Could not dock: No active side panel for windowId: 7');
  assert.equal(r.closed.count, 0);
});

/** panel.html, talking to a real worker (browser.mjs) as its own page. */
function panel(b, panelApi, getCurrent = async () => ({id: 7})) {
  const events = {activated: [], updated: [], removed: [], changed: []};
  const chrome = {
    sidePanel: panelApi, windows: {getCurrent},
    runtime: {getManifest: () => ({version: '1.14.0'}), sendMessage: message => b.sendFrom(message, PANEL)},
    tabs: {
      onActivated: {addListener: f => events.activated.push(f)},
      onUpdated: {addListener: f => events.updated.push(f)},
      onRemoved: {addListener: f => events.removed.push(f)},
    },
    storage: {onChanged: {addListener: f => events.changed.push(f)}},
  };
  return {...page(chrome, ['dock.js', 'panel.js']), events};
}

test('the panel shows HyPlug signed in and the profile in front, and follows the tab chosen', async () => {
  const b = browser({hyplug: signedIn});
  const p = panel(b, sidePanel().api);
  await settle(20);
  assert.equal(p.el('version').textContent, 'v1.14.0');
  assert.equal(p.el('hyplug-state').textContent, 'Connected');
  assert.equal(p.el('hyplug-origin').textContent, ', ats.agency.test');
  assert.equal(p.el('hyplug-badge').title, 'Connected · ats.agency.test');
  assert.equal(p.el('profile').hidden, true);
  assert.match(p.el('tab-state').textContent, /Not LinkedIn/);
  front(b, profile, 'Ana Lim | LinkedIn');
  p.events.activated.forEach(f => f({tabId: 20, windowId: 7}));
  await settle(250);
  assert.equal(p.el('profile').hidden, false);
  assert.equal(p.el('profile-name').textContent, 'Ana Lim');
  assert.equal(p.el('initials').textContent, 'AL');
  assert.equal(p.el('profile-url').textContent, 'linkedin.com/in/ana-lim-example');
  assert.equal(p.el('tab-state').textContent, '');
});

test('the panel offers to open HyPlug when no tab has it, and opens it', async () => {
  const b = browser();
  b.tabs.delete(1);
  const p = panel(b, sidePanel().api);
  await settle(20);
  assert.equal(p.el('hyplug-state').textContent, 'HyPlug not open');
  assert.equal(p.el('open-hyplug').hidden, false);
  assert.equal(p.el('open-hyplug').getAttribute('aria-label'), 'Open HyPlug in a tab');
  assert.equal(p.el('open-hyplug').title, 'Open HyPlug in a tab');
  assert.equal(p.el('open-hyplug').textContent, '', 'the icon is never written over with words');
  assert.equal(p.el('hyplug-hint').textContent, 'Open it in a tab, signed in, with the button at the top right.');
  await p.el('open-hyplug').click();
  assert.ok([...b.tabs.values()].some(t => t.url === app + '/' && t.windowId === 7));
});

test('Undock closes the panel with Chrome 141+, and on older Chrome the panel closes itself', async () => {
  const s = sidePanel();
  const p = panel(browser(), s.api);
  await settle(20);
  await p.el('undock').click();
  await settle();
  assert.deepEqual(s.calls.closed, [7]);
  assert.equal(p.closed.count, 0);
  const old = panel(browser(), sidePanel({close: false}).api);
  await settle(20);
  await old.el('undock').click();
  assert.equal(old.closed.count, 1, 'window.close() from inside the panel');
});

test('the panel asks Chrome for its window again before it shows a tab, and says so if Chrome never tells', async () => {
  const b = browser({hyplug: signedIn});
  front(b, profile, 'Ana Lim | LinkedIn');
  let calls = 0;
  const p = panel(b, sidePanel().api, async () => (++calls < 2 ? Promise.reject(Error('No current window')) : {id: 7}));
  await settle(400);
  assert.equal(p.el('profile-name').textContent, 'Ana Lim');
  const lost = panel(b, sidePanel().api, async () => ({}));
  await settle(1100);
  assert.equal(lost.el('profile').hidden, true);
  assert.match(lost.el('tab-state').textContent, /could not tell which window/);
  assert.equal(lost.el('hyplug-state').textContent, 'Connected');
});

test('the panel follows HyPlug signed into in another window, and re-checks now and then while seen', async () => {
  let ready = false;
  const b = browser({hyplug: (tabId, ask) => (ask.step === 'importReady' && ready ? {ready: true} : undefined)});
  b.tabs.get(1).windowId = 9;
  const p = panel(b, sidePanel().api);
  await settle(20);
  assert.equal(p.el('hyplug-state').textContent, 'Signed out');
  ready = true;
  b.tabs.get(1).url = app + '/#/dashboard';
  p.events.updated.forEach(f => f(1, {url: app + '/#/dashboard'}, {...b.tabs.get(1)}));
  await settle(250);
  assert.equal(p.el('hyplug-state').textContent, 'Connected');
  ready = false; // signed out by a timeout: no tab event at all
  assert.deepEqual(p.intervals.map(i => i.ms), [30000]);
  p.document.hidden = true;
  p.tick();
  await settle(250);
  assert.equal(p.el('hyplug-state').textContent, 'Connected', 'not while the panel is hidden');
  p.document.hidden = false;
  p.tick();
  await settle(250);
  assert.equal(p.el('hyplug-state').textContent, 'Signed out');
});

test('the header: a dot and a short word under HyPlug ("Connected" in green), the address only in the tooltip and for screen readers', () => {
  const p = panel(browser(), sidePanel().api);
  const header = app => {
    p.context.hyplugPanel.showHyPlug(app);
    return {dot: p.el('hyplug-dot').className, state: p.el('hyplug-state').textContent, title: p.el('hyplug-badge').title,
      sr: p.el('hyplug-origin').textContent, hint: p.el('hyplug-hint').textContent, open: p.el('open-hyplug').hidden ? '' : p.el('open-hyplug').getAttribute('aria-label')};
  };
  const origin = 'https://ats.agency.test';
  assert.deepEqual(header({origin, connected: true, open: true, signedIn: true}),
    {dot: 'dot on', state: 'Connected', title: 'Connected · ats.agency.test', sr: ', ats.agency.test', hint: '', open: 'Show HyPlug'});
  assert.deepEqual(header({origin, connected: true, open: true, signedIn: false}),
    {dot: 'dot half', state: 'Signed out', title: 'Signed out · ats.agency.test', sr: ', ats.agency.test', hint: 'Sign in to HyPlug in its tab, or refresh it if it was open before the companion.', open: 'Show HyPlug'});
  assert.deepEqual(header({origin, connected: true, open: false, signedIn: false}),
    {dot: 'dot', state: 'HyPlug not open', title: 'HyPlug not open · ats.agency.test', sr: ', ats.agency.test', hint: 'Open it in a tab, signed in, with the button at the top right.', open: 'Open HyPlug in a tab'});
  assert.deepEqual(header({origin: '', connected: false, open: false, signedIn: false}),
    {dot: 'dot', state: 'Not connected', title: 'Not connected', sr: '', hint: "Open your agency's HyPlug in a tab, click the companion icon there, then Connect this HyPlug.", open: ''});
  assert.equal(p.el('open-hyplug').textContent, '', 'Open HyPlug stays an icon');
  // The page: the logo tile with its H, HyPlug and the version over the state line, the address for screen readers only, two icon buttons.
  const html = readFileSync(new URL('../panel.html', import.meta.url), 'utf8');
  assert.match(html, /<span class="logo" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 5v14M17 5v14M7 12h10"\/><\/svg><\/span>\s*<div class="brand">\s*<h1>HyPlug /);
  assert.match(html, /<p id="hyplug-badge" class="state"><span id="hyplug-dot" class="dot"><\/span><span id="hyplug-state">Checking…<\/span><span id="hyplug-origin" class="sr"><\/span><\/p>\s*<\/section>\s*<\/div>/);
  assert.match(html, /<button id="open-hyplug" type="button" class="icon" title="Open HyPlug" aria-label="Open HyPlug" hidden><svg /);
  assert.match(html, /<button id="undock" type="button" class="icon" title="Undock: close the side panel" aria-label="Undock: close the side panel"><svg /, 'its name is what its tooltip says');
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8');
  assert.match(css, /\.logo \{ width: 30px; height: 30px; border-radius: 9px; background: var\(--brand\);[^}]*box-shadow: /);
  assert.match(css, /\.state \{[^}]*color: var\(--muted\); \}/);
  assert.ok(!/\.state[^{]*\{[^}]*(background|border|border-radius|padding):/.test(css), 'the state is a line, not a chip');
  assert.ok(!/#hyplug-state \{[^}]*position: absolute/.test(css), 'the word is shown beside the green dot too');
  assert.ok(!/\.origin\b/.test(css), 'no style shows the address');
  assert.ok(!/#open-hyplug/.test(css), 'no trick turns words into the icon');
  assert.ok(!/\.version \{[^}]*display: none/.test(css), 'the version shows at every width (320 px has room)');
});

test('panel colours: faint text and the Auto-send switch when off can be seen (WCAG AA 4.5:1 text, 3:1 controls)', () => {
  const css = readFileSync(new URL('../panel.css', import.meta.url), 'utf8');
  const li = readFileSync(new URL('../connect/panel.css', import.meta.url), 'utf8');
  const lum = short => {
    const hex = short.length === 4 ? '#' + [...short.slice(1)].map(x => x + x).join('') : short;
    const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [d, l] = [lum(a), lum(b)].sort((x, y) => x - y); return (l + 0.05) / (d + 0.05); };
  const [light, dark] = css.split('@media (prefers-color-scheme: dark)');
  const token = (part, name) => new RegExp('--' + name + ': (#[0-9a-f]{6}|#[0-9a-f]{3});').exec(part)[1];
  for (const part of [light, dark]) {
    const surface = token(part, 'surface');
    assert.ok(ratio(token(part, 'faint'), surface) >= 4.5, 'faint text (the version, the note count, placeholders)');
    assert.ok(ratio(token(part, 'muted'), surface) >= 3, "the off switch's outline");
  }
  assert.match(li, /#li-autosend:not\(:checked\) \{ box-shadow: inset 0 0 0 1px var\(--muted\); \}/, 'the off track has an outline');
});

test('the panel says only what is needed: no standing descriptions or placeholders, the token hint kept', () => {
  const html = readFileSync(new URL('../panel.html', import.meta.url), 'utf8');
  for (const gone of ["As a candidate: LinkedIn's own PDF", 'in the tab in front', 'LinkedIn may still restrict', 'Chrome chooses its side', '<footer', 'placeholder="Write a note', 'placeholder="Template name"']) {
    assert.ok(!html.includes(gone), gone);
  }
  // No placeholder but the saved note name's "Name", the field's only visible cue (the {name} hint is written out once).
  assert.deepEqual(html.match(/placeholder="[^"]*"/g), ['placeholder="Name"']);
  // A visible label is its field's name (no aria-label saying something else over it).
  assert.match(html, /<label>Note length <input id="li-note-cap" [^>]*value="300">/);
  assert.ok(!/<label>[^<]*<input[^>]*aria-label=/.test(html), 'no aria-label over a visible label');
  assert.match(html, /id="li-defaults"[^>]*title="20 a day, 80 in 7 days, 60 seconds apart/, 'the defaults are in the tooltip');
  assert.match(html, /<textarea id="li-note-text"[^>]*aria-label="Connection note"/);
  assert.match(html, /<details id="li-limits"/, 'Limits stays collapsible');
});

test('every companion file is one its self-update takes (text of a known kind), the panel\'s Add and Connect files included', () => {
  const dir = new URL('../', import.meta.url);
  const files = {};
  const walk = rel => {
    for (const e of readdirSync(new URL(rel, dir), {withFileTypes: true})) {
      if (e.name.startsWith('.') || (e.isDirectory() && e.name === 'test')) continue; // as the download (web/companionZip.ts)
      if (e.isDirectory()) walk(rel + e.name + '/');
      else files[rel + e.name] = readFileSync(new URL(rel + e.name, dir), 'utf8');
    }
  };
  walk('');
  assert.ok('panelimport.js' in files && 'connect/panel.css' in files);
  assert.ok(!('paneltabs.js' in files), 'no Add | Connect tabs since 1.16.1');
  const context = vm.createContext({});
  context.globalThis = context;
  vm.runInContext(readFileSync(new URL('../updater.js', import.meta.url), 'utf8'), context);
  const version = JSON.parse(files['manifest.json']).version;
  assert.doesNotThrow(() => context.hiringplugUpdater.check({version, files}));
});

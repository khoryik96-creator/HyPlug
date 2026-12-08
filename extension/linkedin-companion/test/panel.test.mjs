// The side panel (1.14.0): the worker points Chrome's panel at panel.html,
// answers only that page, and says what it shows; the popup opens the panel
// inside the click; Undock closes it, on Chrome before 141 by itself.
import assert from 'node:assert/strict';
import {test} from 'node:test';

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

test('tells its panel the connected HyPlug and the LinkedIn profile in front', async () => {
  const b = browser({hyplug: signedIn});
  assert.deepEqual((await state(b)).result, {
    version: '1.0.0', hyplug: {origin: app, connected: true, open: true, signedIn: true}, tab: {kind: 'other'},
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
  assert.deepEqual((await state(silent)).result.hyplug, {origin: app, connected: true, open: true, signedIn: false});
  assert.ok(Date.now() - started < 3000, 'answered within the short wait');
  const none = browser({origins: []});
  assert.deepEqual((await state(none)).result.hyplug, {origin: '', connected: false, open: false, signedIn: false});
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
  assert.equal(old.el('dock-status').textContent, 'Opening beside the page needs Chrome 116 or newer.');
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
  assert.equal(r.el('dock-status').textContent, 'Could not open beside the page: No active side panel for windowId: 7');
  assert.equal(r.closed.count, 0);
});

/** panel.html, talking to a real worker (browser.mjs) as its own page. */
function panel(b, panelApi) {
  const events = {activated: [], updated: [], removed: [], changed: []};
  const chrome = {
    sidePanel: panelApi, windows: {getCurrent: async () => ({id: 7})},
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
  assert.equal(p.el('hyplug-state').textContent, 'Connected and signed in');
  assert.equal(p.el('hyplug-origin').textContent, 'ats.agency.test');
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
  assert.equal(p.el('hyplug-state').textContent, 'HyPlug is not open');
  assert.equal(p.el('open-hyplug').hidden, false);
  assert.equal(p.el('open-hyplug').textContent, 'Open HyPlug in a tab');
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

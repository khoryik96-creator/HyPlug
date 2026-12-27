// A fake browser for the companion's service worker (worker.js and the
// scripts it loads): its tabs, scripting, storage, downloads, network,
// keyboard shortcuts, tab and screen capture, and the HyPlug pages' answers.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
// The manifest's page scripts, as Chrome gives them to the worker (getManifest).
const {content_scripts: pageScripts} = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
export const app = 'https://ats.agency.test';
export const profile = 'https://www.linkedin.com/in/ana-lim-example';
export const company = 'https://www.linkedin.com/company/maju-logistik/';
export const op = 'clc_01jbz6w0m0k8q9x2r3s4t5v6w7';

/** Whether a match pattern ("https://host/*", "*://*.licdn.com/*") takes an address, as Chrome's: a host with no port takes any port. */
export function matches(pattern, address) {
  const p = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  let u;
  try { u = new URL(address); } catch { return false; }
  if (!p || (p[1] === '*' ? !['http:', 'https:'].includes(u.protocol) : u.protocol !== p[1] + ':')) return false;
  const host = p[2].includes(':') ? u.host : u.hostname;
  const hostOk = p[2] === '*' || (p[2].startsWith('*.') ? host === p[2].slice(2) || host.endsWith(p[2].slice(1)) : host === p[2]);
  const path = new RegExp('^' + p[3].split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
  return hostOk && path.test(u.pathname + u.search + u.hash);
}

/** A copy made in this realm: what the worker returns is made in the sandbox's. */
export const plain = value => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

export function browser({page = () => ({joined: '2019-04', left: '2025-08', current: false}), origins = [app], grouping = true, fast = false, fetch = undefined, downloads = true,
  hyplug = () => undefined, screen = {streamId: 'screen-stream', audio: true}, fromStore = false, allowed = [], registered = [], sidePanel = true, stored = {}, session = {},
  open = [], justLoaded = false, sample = null, home = '', took = undefined, second = undefined} = {}) {
  const listeners = {message: [], activated: [], removed: [], updated: [], download: [], command: [], installed: []};
  // open: other tabs already open when the worker starts (after an install, update or reload).
  const tabs = new Map([[1, {id: 1, url: app + '/#/companies/comp_1', status: 'complete', active: true, windowId: 7, groupId: -1}],
    ...open.map(t => [t.id, {status: 'complete', active: false, windowId: 7, groupId: -1, ...t}])]);
  const groups = new Map();
  let nextGroup = 100;
  // session: what a stopped worker left (a restart). A companion already running has put its page scripts into the open
  // tabs (opentabs.js); justLoaded: just installed, updated or reloaded, so Chrome emptied it and they are put in now.
  const store = {local: {hiringplugOrigins: origins, ...stored}, session: plain({...(justLoaded ? {} : {hyplugOpenTabsDone: true}), ...session})};
  let nextId = 10;
  const area = name => ({
    get: async key => ({[key]: store[name][key]}),
    set: async values => { Object.assign(store[name], values); },
    remove: async keys => { for (const key of [keys].flat()) delete store[name][key]; },
  });
  const chrome = {
    runtime: {id: 'companion', getManifest: () => ({version: '1.0.0', content_scripts: plain(pageScripts), ...(fromStore ? {update_url: 'https://clients2.google.com/service/update2/crx'} : {})}), getURL: path => 'chrome-extension://companion/' + path, onMessage: {addListener: f => listeners.message.push(f)}, onInstalled: {addListener: f => listeners.installed.push(f)}},
    // Optional sites allowed (allowed) and the scripts registered for them (registered), as Chrome keeps them.
    permissions: {contains: async ({origins}) => origins.every(o => allowed.includes(o))},
    storage: {local: area('local'), session: area('session')},
    tabs: {
      create: async ({url, active, windowId, openerTabId}) => {
        const t = {id: nextId++, url, status: 'complete', active, windowId: windowId ?? 7, openerTabId, groupId: -1};
        tabs.set(t.id, t); return t;
      },
      group: async ({tabIds, groupId}) => {
        if (!grouping) throw Error('Tabs cannot be edited right now');
        const id = groupId ?? nextGroup++;
        if (!groups.has(id)) groups.set(id, {});
        for (const t of tabIds) tabs.get(t).groupId = id;
        return id;
      },
      get: async id => { const t = tabs.get(id); if (!t) throw Error('No tab with id'); return {...t}; },
      remove: async id => { tabs.delete(id); listeners.removed.forEach(f => f(id)); },
      onActivated: {addListener: f => listeners.activated.push(f)},
      onRemoved: {addListener: f => listeners.removed.push(f)},
      onUpdated: {addListener: f => listeners.updated.push(f), removeListener: f => { listeners.updated.splice(listeners.updated.indexOf(f), 1); }},
    },
    scripting: {
      executeScript: async ({target, files, func, args, world}) => {
        const tab = tabs.get(target.tabId);
        if (files) {
          if (!tab || tab.discarded) throw Error(`No tab with id: ${target.tabId}.`);
          calls.injected.push({tabId: target.tabId, files: [...files], world: world || 'ISOLATED'}); // files put into a tab, in order
          if (files[0] === 'lasting.js') { tab.lasting = true; return [{}]; } // the second way's own files
          tab.reader = (tab.reader || 0) + 1; return [{}];
        }
        if (world === 'MAIN') return [{result: args === undefined && func.length === 0 && tab.noted ? tab.noted : undefined}]; // the page's own world: what it noted
        // HyPlug's page locations given to a LinkedIn tab, and a failed page's sample (pagelocations.js).
        // 1.26.0: HyPlug's fixes given with them (served), a read told to use the companion's own only (builtin), and how
        // a read found its places (took: a value, or a function of the tab and how many were taken before).
        if (func?.name === 'useFind') {
          calls.given.push({tabId: target.tabId, find: plain(args[0])});
          if (args[1]?.served && Object.keys(args[1].served).length) calls.served.push({tabId: target.tabId, served: plain(args[1].served)});
          return [{result: true}];
        }
        if (func?.name === 'useBuiltin') { calls.builtin.push({tabId: target.tabId}); return [{result: true}]; }
        if (func?.name === 'takeFind') {
          calls.taken.push({tabId: target.tabId});
          return [{result: took === undefined ? !!tab.reader : typeof took === 'function' ? plain(took(tab, calls.taken.length - 1)) : plain(took)}];
        }
        // 1.27.0: the second way of reading (secondway.js): what it says of the page, a value or a function of the tab, what
        // it is asked, and how many times it was asked before ({value, lines}, {refused} or {loading}; undefined: refused).
        if (func?.name === 'lastingThere') return [{result: !!tab.lasting}];
        if (func?.name === 'readLasting') {
          calls.second.push({tabId: target.tabId, read: args[0], args: plain(args[1])});
          const says = typeof second === 'function' ? second(tab, {read: args[0], args: plain(args[1])}, calls.second.length - 1) : second;
          return [{result: plain(says) ?? {refused: 'not in this test'}}];
        }
        if (func?.name === 'pageSample') {
          calls.sampled.push({tabId: target.tabId, asked: plain(args[0]), ...(args[1]?.words2 || args[1]?.found ? {how: plain(args[1])} : {})});
          return [{result: typeof sample === 'function' ? plain(sample(tab, args)) : sample}];
        }
        if (!args) return [{result: !!tab.reader}]; // is the reader there?
        return [{result: page(tab, args, func)}]; // func: the script itself, for a test that runs it against a fake reader
      },
      getRegisteredContentScripts: async ({ids} = {}) => registered.filter(r => !ids || ids.includes(r.id)).map(r => ({...r})),
      registerContentScripts: async scripts => {
        for (const sc of scripts) if (registered.some(r => r.id === sc.id)) throw Error(`Duplicate script ID '${sc.id}'`);
        registered.push(...scripts.map(sc => ({...sc})));
      },
      unregisterContentScripts: async ({ids}) => { registered.splice(0, registered.length, ...registered.filter(r => !ids.includes(r.id))); },
    },
  };
  // Chrome's side panel (116+): what the worker set it to (sidepanel.js).
  const panel = {options: []};
  if (sidePanel) chrome.sidePanel = {setOptions: async options => { panel.options.push({...options}); }};
  chrome.tabGroups = {update: async (id, props) => { Object.assign(groups.get(id), props); }};
  // Downloads: what was stopped, deleted, taken off the list, and downloaded again by the companion (given).
  const done = {cancelled: [], removed: [], erased: [], given: [], states: new Map()};
  let nextDownload = 900;
  if (downloads) {
    chrome.downloads = {
      onCreated: {addListener: f => listeners.download.push(f), removeListener: f => { listeners.download.splice(listeners.download.indexOf(f), 1); }},
      cancel: async id => { done.cancelled.push(id); },
      search: async ({id}) => [{id, state: done.states.get(id) || 'interrupted'}],
      removeFile: async id => { done.removed.push(id); },
      erase: async ({id}) => { done.erased.push(id); return [id]; },
      download: async ({url}) => {
        const id = nextDownload++;
        done.given.push(url);
        listeners.download.forEach(f => f({id, url, finalUrl: url, mime: '', filename: ''})); // Chrome tells every listener
        return id;
      },
    };
  }
  // Shortcuts, capture and the toolbar icon. hyplug(tabId, ask) is the HyPlug
  // page's answer through bridge.js (undefined: no bridge in that tab).
  const calls = {asked: [], captured: [], chosen: [], focused: [], injected: [], given: [], sampled: [], served: [], builtin: [], taken: [], second: []};
  const icon = {text: '', title: '', color: ''};
  chrome.action = {
    setBadgeText: async ({text}) => { icon.text = text; },
    setBadgeBackgroundColor: async ({color}) => { icon.color = color; },
    setTitle: async ({title}) => { icon.title = title; },
  };
  chrome.commands = {
    onCommand: {addListener: f => listeners.command.push(f)},
    getAll: async () => [{name: '_execute_action', shortcut: ''}, {name: 'record-call-tab', shortcut: 'Ctrl+Shift+8'}, {name: 'record-call-screen', shortcut: 'Ctrl+Shift+9'}],
  };
  chrome.tabs.query = async ({url, active, windowId}) => [...tabs.values()]
    .filter(t => (!url || [url].flat().some(u => matches(u, t.url))) && (active === undefined || t.active === active) && (windowId === undefined || t.windowId === windowId))
    .map(t => ({...t}));
  chrome.tabs.sendMessage = async (id, message, options) => {
    calls.asked.push({tabId: id, frameId: options?.frameId, ...message.ask});
    const answer = hyplug(id, message.ask);
    if (answer === undefined) throw Error('Could not establish connection. Receiving end does not exist.');
    return answer;
  };
  chrome.tabs.update = async (id, props) => { Object.assign(tabs.get(id), props); calls.focused.push({tabId: id}); return {...tabs.get(id)}; };
  chrome.windows = {update: async id => { calls.focused.push({windowId: id}); }};
  // Chrome lets the companion hear only a tab it was invoked on (the shortcut pressed there).
  chrome.tabCapture = {
    getMediaStreamId: async ({targetTabId, consumerTabId}) => {
      calls.captured.push({targetTabId, consumerTabId});
      if (!tabs.get(targetTabId)?.invoked) throw Error('Extension has not been invoked for the current page (see activeTab permission).');
      return 'tab-stream';
    },
  };
  chrome.desktopCapture = {
    chooseDesktopMedia: (sources, tab, done) => {
      calls.chosen.push({sources: [...sources], tabId: tab.id});
      setTimeout(() => done(screen.streamId, {canRequestAudioTrack: screen.audio}), 0);
      return 1;
    },
  };
  const context = vm.createContext({chrome, setTimeout: fast ? f => setTimeout(f, 0) : setTimeout, clearTimeout, setInterval, clearInterval, URL, globalThis: {}, btoa, atob, fetch, crypto, TextEncoder, AbortController});
  context.globalThis = context;
  // Like a classic service worker's importScripts: the other scripts share its globals.
  // home: the HyPlug address the store's package writes into home.js (web/companionStore.ts).
  const load = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace("const HOME = '';", f === 'home.js' && home ? `const HOME = ${JSON.stringify(home)};` : "const HOME = '';");
  context.importScripts = (...files) => { for (const f of files) vm.runInContext(load(f), context); };
  vm.runInContext(source, context);
  const send = (message, origin = app) => new Promise(resolve => {
    listeners.message[0](message, {id: 'companion', tab: {id: 1, windowId: 7, index: 0}, frameId: 0, origin}, resolve);
  });
  // A message from any other part of the browser (the side panel, the popup, a frame, another extension).
  const sendFrom = (message, sender) => new Promise(resolve => { listeners.message[0](message, sender, resolve); });
  const look = id => { tabs.get(id).active = true; listeners.activated.forEach(f => f({tabId: id})); };
  // The browser starting a download (LinkedIn handing over a file) or a tab going to an address.
  const download = item => { listeners.download.forEach(f => f(item)); };
  const navigate = (id, url) => { const t = tabs.get(id); t.url = url; listeners.updated.forEach(f => f(id, {url}, {...t})); };
  // A shortcut pressed with tab in front (invoking the companion on it, as Chrome does).
  const press = (command, tab) => {
    if (tab) tabs.get(tab.id).invoked = true;
    return context.hiringplugCompanion.callShortcut(command, tab && {...tabs.get(tab.id)}).then(plain);
  };
  // The companion installed or updated (Chrome's onInstalled): what its listeners did, once done.
  const installed = reason => Promise.all(listeners.installed.map(f => f({reason})));
  return {send, sendFrom, panel, tabs, groups, look, context, done, download, navigate, press, calls, icon, listeners, installed, registered, store};
}


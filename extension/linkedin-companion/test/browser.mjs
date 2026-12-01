// A fake browser for the companion's service worker (worker.js and the
// scripts it loads): its tabs, scripting, storage, downloads and network.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
export const app = 'https://ats.agency.test';
export const profile = 'https://www.linkedin.com/in/ana-lim-example';
export const company = 'https://www.linkedin.com/company/maju-logistik/';
export const op = 'clc_01jbz6w0m0k8q9x2r3s4t5v6w7';

export function browser({page = () => ({joined: '2019-04', left: '2025-08', current: false}), origins = [app], grouping = true, fast = false, fetch = undefined, downloads = true} = {}) {
  const listeners = {message: [], activated: [], removed: [], updated: [], download: []};
  const tabs = new Map([[1, {id: 1, url: app + '/#/companies/comp_1', status: 'complete', active: true, windowId: 7, groupId: -1}]]);
  const groups = new Map();
  let nextGroup = 100;
  const store = {local: {hiringplugOrigins: origins}, session: {}};
  let nextId = 10;
  const area = name => ({
    get: async key => ({[key]: store[name][key]}),
    set: async values => { Object.assign(store[name], values); },
  });
  const chrome = {
    runtime: {id: 'companion', getManifest: () => ({version: '1.0.0'}), getURL: path => 'chrome-extension://companion/' + path, onMessage: {addListener: f => listeners.message.push(f)}},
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
      executeScript: async ({target, files, func, args}) => {
        const tab = tabs.get(target.tabId);
        if (files) { tab.reader = (tab.reader || 0) + 1; return [{}]; }
        if (!args) return [{result: !!tab.reader}]; // is the reader there?
        return [{result: page(tab, args)}];
      },
    },
  };
  chrome.tabGroups = {update: async (id, props) => { Object.assign(groups.get(id), props); }};
  // Downloads: what was stopped, deleted and taken off the list.
  const done = {cancelled: [], removed: [], erased: [], states: new Map()};
  if (downloads) {
    chrome.downloads = {
      onCreated: {addListener: f => listeners.download.push(f), removeListener: f => { listeners.download.splice(listeners.download.indexOf(f), 1); }},
      cancel: async id => { done.cancelled.push(id); },
      search: async ({id}) => [{id, state: done.states.get(id) || 'interrupted'}],
      removeFile: async id => { done.removed.push(id); },
      erase: async ({id}) => { done.erased.push(id); return [id]; },
    };
  }
  const context = vm.createContext({chrome, setTimeout: fast ? f => setTimeout(f, 0) : setTimeout, URL, globalThis: {}, btoa, atob, fetch});
  context.globalThis = context;
  // Like a classic service worker's importScripts: the other scripts share its globals.
  context.importScripts = (...files) => { for (const f of files) vm.runInContext(readFileSync(new URL('../' + f, import.meta.url), 'utf8'), context); };
  vm.runInContext(source, context);
  const send = (message, origin = app) => new Promise(resolve => {
    listeners.message[0](message, {id: 'companion', tab: {id: 1, windowId: 7, index: 0}, frameId: 0, origin}, resolve);
  });
  const look = id => { tabs.get(id).active = true; listeners.activated.forEach(f => f({tabId: id})); };
  // The browser starting a download (LinkedIn handing over a file) or a tab going to an address.
  const download = item => { listeners.download.forEach(f => f(item)); };
  const navigate = (id, url) => { const t = tabs.get(id); t.url = url; listeners.updated.forEach(f => f(id, {url}, {...t})); };
  return {send, tabs, groups, look, context, done, download, navigate};
}


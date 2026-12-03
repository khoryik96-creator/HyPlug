/*
 * The popup's WhatsApp Web part (1.11.0): turning Import CV and Create job on
 * (Chrome asks once for web.whatsapp.com) or off, and a page report for
 * fixing them when WhatsApp changes its page: the shape of the open chat
 * (which kinds of element, icons and attributes are there, how many), never
 * a name, a number or a word of a message.
 */
(() => {
  const WA = 'https://web.whatsapp.com/*';
  const SCRIPTS = [
    {id: 'whatsapp-keep', matches: [WA], js: ['whatsappkeep.js'], world: 'MAIN', runAt: 'document_start'},
    {id: 'whatsapp', matches: [WA], js: ['photospdf.js', 'whatsapp.js'], runAt: 'document_idle'},
  ];

  const isOn = async () => (await chrome.permissions.contains({origins: [WA]}))
    && (await chrome.scripting.getRegisteredContentScripts({ids: ['whatsapp']})).length > 0;

  async function turnOn() {
    if (!await chrome.permissions.request({origins: [WA]})) return 'Not turned on: access to WhatsApp Web was not allowed.';
    await chrome.scripting.unregisterContentScripts({ids: SCRIPTS.map(s => s.id)}).catch(() => {});
    await chrome.scripting.registerContentScripts(SCRIPTS);
    const tabs = await chrome.tabs.query({url: WA});
    for (const tab of tabs) await chrome.tabs.reload(tab.id).catch(() => {});
    return tabs.length ? 'On. WhatsApp Web was reloaded: the buttons are under each file.' : 'On. Open web.whatsapp.com: the buttons are under each file.';
  }

  async function turnOff() {
    await chrome.scripting.unregisterContentScripts({ids: SCRIPTS.map(s => s.id)}).catch(() => {});
    await chrome.permissions.remove({origins: [WA]}).catch(() => {});
    return 'Off.';
  }

  // Runs in WhatsApp's tab: counts only, no text, names or numbers.
  function shape() {
    const main = document.querySelector('#main');
    const count = (sel, root = main || document) => root.querySelectorAll(sel).length;
    const icons = {};
    for (const el of document.querySelectorAll('[data-icon]')) {
      const k = String(el.getAttribute('data-icon')).replace(/[^a-z0-9_-]/gi, '').slice(0, 40);
      icons[k] = (icons[k] || 0) + 1;
    }
    const rows = main ? [...main.querySelectorAll('[data-id]')].slice(-15) : [];
    return {
      at: new Date().toISOString().slice(0, 16), companion: 'whatsapp.js', chatOpen: !!main,
      rows: rows.length, hyplugButtons: count('.hyplug-btn'),
      blobImages: count('img[src^="blob:"]'), titled: count('span[title]'), roleButtons: count('[role="button"]'),
      ids: rows.map(r => String(r.getAttribute('data-id')).replace(/\d/g, '9').replace(/[A-F0-9]{8,}/g, 'X').slice(0, 40)),
      icons,
    };
  }

  async function report() {
    const [tab] = await chrome.tabs.query({active: true, currentWindow: true, url: WA});
    if (!tab) return 'Open a chat in WhatsApp Web in this tab, then copy the report.';
    const [got] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: shape});
    await navigator.clipboard.writeText(JSON.stringify(got?.result ?? {}, null, 1));
    return 'Copied: paste it to whoever looks after HyPlug. It has no names, numbers or messages.';
  }

  globalThis.hiringplugWhatsApp = {isOn, turnOn, turnOff, report, shape};
})();

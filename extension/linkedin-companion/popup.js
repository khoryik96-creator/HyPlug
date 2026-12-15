// Connects the HyPlug in the current tab: asks the browser for access to
// that one address, checks it is a HyPlug (hyplugcheck.js: 1.10.3; a page that
// is not one loses the access again), and runs bridge.js there (now and on
// every visit). Addresses connected before are checked when this opens.
const ORIGINS_KEY = 'hiringplugOrigins';
const status = document.getElementById('status');
const scriptId = origin => 'bridge-' + Array.from(new TextEncoder().encode(origin), b => b.toString(16).padStart(2, '0')).join('').slice(0, 120);

// Match patterns cannot hold a port: the pattern covers the host, and the
// companion still answers only the exact origin (with its port) connected.
const pattern = origin => { const u = new URL(origin); return u.protocol + '//' + u.hostname + '/*'; };

async function origins() {
  const saved = (await chrome.storage.local.get(ORIGINS_KEY))[ORIGINS_KEY];
  return Array.isArray(saved) ? saved : [];
}

async function disconnect(origin) {
  await chrome.scripting.unregisterContentScripts({ids: [scriptId(origin)]}).catch(() => {});
  await chrome.permissions.remove({origins: [pattern(origin)]}).catch(() => {});
  await chrome.storage.local.set({[ORIGINS_KEY]: (await origins()).filter(o => o !== origin)});
  await globalThis.hyplugHome?.homeChosen(origin, false); // the store's own HyPlug stays off (home.js)
}

async function show() {
  const list = document.getElementById('origins');
  list.replaceChildren();
  for (const origin of await origins()) {
    const item = document.createElement('li');
    item.textContent = origin;
    // One connected before this check, or a HyPlug moved away: said, to disconnect.
    void globalThis.hiringplugCheck.isHyPlug(origin).then(ok => {
      if (ok) return;
      const warn = document.createElement('strong');
      warn.className = 'warn';
      warn.textContent = ' Not a HyPlug (or not answering): disconnect it unless it is yours.';
      item.insertBefore(warn, item.lastChild);
    });
    const remove = document.createElement('button');
    remove.type = 'button'; remove.className = 'link'; remove.textContent = 'Disconnect';
    remove.addEventListener('click', async () => { await disconnect(origin); await show(); });
    item.append(remove);
    list.append(item);
  }
}

document.getElementById('connect').addEventListener('click', async () => {
  status.textContent = '';
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  let origin = '';
  try {
    const url = new URL(tab?.url || '');
    if (url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname)) origin = url.origin;
  } catch { /* not a web page */ }
  if (!origin || origin === 'https://www.linkedin.com') { status.textContent = 'Open HyPlug in this tab first.'; return; }
  if (!await chrome.permissions.request({origins: [pattern(origin)]})) { status.textContent = 'Not connected: access was not allowed.'; return; }
  status.textContent = 'Checking it is a HyPlug…';
  if (!await globalThis.hiringplugCheck.isHyPlug(origin)) {
    // Taken back unless another connected HyPlug on this host still needs it.
    if (!(await origins()).some(o => pattern(o) === pattern(origin))) await chrome.permissions.remove({origins: [pattern(origin)]}).catch(() => {});
    status.textContent = `Not connected: ${origin} is not a HyPlug. Open your agency's HyPlug in this tab, then connect.`;
    return;
  }
  await chrome.scripting.unregisterContentScripts({ids: [scriptId(origin)]}).catch(() => {});
  await chrome.scripting.registerContentScripts([{id: scriptId(origin), matches: [pattern(origin)], js: ['bridge.js'], runAt: 'document_idle'}]);
  await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ['bridge.js']});
  const all = await origins();
  if (!all.includes(origin)) await chrome.storage.local.set({[ORIGINS_KEY]: [...all, origin]});
  await globalThis.hyplugHome?.homeChosen(origin, true);
  status.textContent = 'Connected. Go back to HyPlug.';
  await show();
});

// From the Chrome Web Store, Chrome keeps the companion up to date: no update of its own.
const update = document.getElementById('update'); // none in the store's package
if (update && chrome.runtime.getManifest().update_url) update.parentElement.hidden = true;
else update?.addEventListener('click', () => { void chrome.tabs.create({url: chrome.runtime.getURL('update.html')}); });

// WhatsApp Web (1.11.0): Import CV and Create job turned on or off; a page report to fix them.
const wa = document.getElementById('wa');
const waStatus = document.getElementById('wa-status');
async function showWhatsApp() {
  const on = await globalThis.hiringplugWhatsApp.isOn();
  wa.textContent = on ? 'Turn off in WhatsApp Web' : 'Use in WhatsApp Web';
  document.getElementById('wa-report').hidden = !on;
  document.getElementById('wa-state').textContent = on ? 'On: Import CV and Create job are under each file in a chat.' : 'Import CV and Create job on each file in a chat.';
}
wa.addEventListener('click', async () => {
  waStatus.textContent = await (await globalThis.hiringplugWhatsApp.isOn() ? globalThis.hiringplugWhatsApp.turnOff() : globalThis.hiringplugWhatsApp.turnOn());
  await showWhatsApp();
});
document.getElementById('wa-report').addEventListener('click', async () => {
  waStatus.textContent = await globalThis.hiringplugWhatsApp.report().catch(() => 'The report could not be made. Reload WhatsApp Web, then try again.');
});
void showWhatsApp();

// Dock (1.14.0; "Open beside the page" until 1.16.1): Chrome's side panel, opened inside the click itself (dock.js).
const dockStatus = document.getElementById('dock-status');
document.getElementById('dock').addEventListener('click', () => {
  dockStatus.textContent = '';
  globalThis.hyplugDock.open(message => { dockStatus.textContent = message; }, () => { globalThis.close(); });
});

// Its own version beside its name (1.10.3), so it can be checked without opening HyPlug.
document.getElementById('version').textContent = 'v' + chrome.runtime.getManifest().version;

void show();

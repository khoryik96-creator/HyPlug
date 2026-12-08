// The side panel (1.14.0): whether HyPlug is connected, open and signed in,
// and the LinkedIn profile in this window's active tab, kept up to date as
// the recruiter changes tabs. It asks the companion's worker (sidepanel.js),
// which answers only this page; Undock closes the panel (dock.js).
const $ = id => document.getElementById(id);
const dock = globalThis.hyplugDock;
let windowId = null;
let asked = 0; // only the newest answer is shown

async function ask(action, args = {}) {
  const reply = await chrome.runtime.sendMessage({action, args: {...args, ...(windowId == null ? {} : {windowId})}});
  if (!reply || reply.error) throw new Error(reply?.error || 'The companion did not answer. Reload it on the Extensions page.');
  return reply.result;
}

const host = origin => { try { return new URL(origin).host; } catch { return origin; } };
const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'in';

function showHyPlug(app) {
  const button = $('open-hyplug');
  const say = (dot, state, hint, label) => {
    $('hyplug-dot').className = 'dot' + (dot ? ' ' + dot : '');
    $('hyplug-state').textContent = state;
    $('hyplug-hint').textContent = hint;
    button.hidden = !label;
    button.textContent = label || '';
    button.className = app.signedIn ? 'quiet' : '';
  };
  $('hyplug-origin').textContent = app.origin ? host(app.origin) : '';
  if (!app.connected) {
    say('', 'Not connected yet', "Open your agency's HyPlug in a tab, click the companion icon there, then Connect this HyPlug.", '');
  } else if (!app.open) {
    say('', 'HyPlug is not open', 'Open it in a tab (signed in) to use the companion.', 'Open HyPlug in a tab');
  } else if (!app.signedIn) {
    say('half', 'Open, not signed in', 'Sign in to HyPlug in its tab, or refresh it if it was open before the companion.', 'Show HyPlug');
  } else {
    say('on', 'Connected and signed in', '', 'Show HyPlug');
  }
}

function showTab(tab) {
  const profile = tab.kind === 'profile';
  $('profile').hidden = !profile;
  if (profile) {
    const name = tab.name || 'LinkedIn profile';
    $('initials').textContent = initials(tab.name || '');
    $('profile-name').textContent = name;
    $('profile-url').textContent = tab.url.replace(/^https:\/\/www\./, '');
  }
  $('tab-state').textContent = profile ? '' : tab.kind === 'linkedin'
    ? "A LinkedIn page, not a person's profile. Open someone's profile to see them here."
    : "Not LinkedIn. Open a person's LinkedIn profile to see them here.";
}

async function refresh() {
  const mine = ++asked;
  try {
    const state = await ask('panelState');
    if (mine !== asked) return;
    $('hyplug-status').textContent = '';
    showHyPlug(state.hyplug);
    showTab(state.tab);
  } catch (e) {
    if (mine === asked) $('hyplug-status').textContent = e.message;
  }
}

let timer = null;
const soon = () => { clearTimeout(timer); timer = setTimeout(() => { void refresh(); }, 150); };

$('open-hyplug').addEventListener('click', async () => {
  $('hyplug-status').textContent = '';
  try { await ask('openHyPlug'); } catch (e) { $('hyplug-status').textContent = e.message; }
  soon();
});
$('undock').addEventListener('click', () => { dock.close(); });
$('version').textContent = 'v' + chrome.runtime.getManifest().version;

// Kept to this window's active tab: a tab chosen, loaded or renamed, closed; a HyPlug connected.
chrome.tabs.onActivated.addListener(info => { if (info.windowId === windowId) soon(); });
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab?.windowId === windowId && (change.url || change.title || change.status === 'complete')) soon();
});
chrome.tabs.onRemoved.addListener(soon);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.hiringplugOrigins) soon(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });

void dock.ready.then(id => { windowId = id; return refresh(); });

globalThis.hyplugPanel = {refresh, showHyPlug, showTab}; // for tests

// The side panel (1.14.0): whether HyPlug is connected, open and signed in,
// and the LinkedIn profile in this window's active tab, kept up to date as
// the recruiter changes tabs (and as HyPlug is signed into or out of, in any
// window). It asks the companion's worker (sidepanel.js), which answers only
// this page; Undock closes the panel (dock.js); Add to HyPlug is panelimport.js,
// and Save this job ad, on a LinkedIn job ad, paneljob.js (1.17.0).
const $ = id => document.getElementById(id);
const dock = globalThis.hyplugDock;
const RECHECK_MS = 30000; // HyPlug signed into or out of where no tab event tells
let windowId = null;
let hyplugOrigin = '';
let asked = 0; // only the newest answer is shown
let shown = null; // the state shown last (panelimport.js may load after it came)

async function ask(action, args = {}) {
  const reply = await chrome.runtime.sendMessage({action, args: {...args, ...(windowId == null ? {} : {windowId})}});
  if (!reply || reply.error) throw new Error(reply?.error || 'The companion did not answer. Reload it on the Extensions page.');
  return reply.result;
}

const host = origin => { try { return new URL(origin).host; } catch { return origin; } };
const initials = name => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'in';

// The header's state line: a dot and a short word ("Connected" in green; otherwise what is wrong,
// with what to do in the hint below it). The address only in its tooltip and for screen readers.
// Open HyPlug stays an icon: what it does goes in its tooltip and its label, never over the icon.
function showHyPlug(app) {
  const button = $('open-hyplug');
  const where = app.origin ? host(app.origin) : '';
  const say = (dot, state, hint, label) => {
    $('hyplug-dot').className = 'dot' + (dot ? ' ' + dot : '');
    $('hyplug-state').textContent = state;
    $('hyplug-badge').title = where ? state + ' · ' + where : state;
    $('hyplug-hint').textContent = hint;
    button.hidden = !label;
    button.title = label || 'Open HyPlug';
    button.setAttribute('aria-label', label || 'Open HyPlug');
  };
  $('hyplug-origin').textContent = where ? ', ' + where : '';
  if (!app.connected) {
    say('', 'Not connected', "Open your agency's HyPlug in a tab, click the companion icon there, then Connect this HyPlug.", '');
  } else if (!app.open) {
    say('', 'HyPlug not open', 'Open it in a tab, signed in, with the button at the top right.', 'Open HyPlug in a tab');
  } else if (!app.signedIn) {
    say('half', 'Signed out', 'Sign in to HyPlug in its tab, or refresh it if it was open before the companion.', 'Show HyPlug');
  } else {
    say('on', 'Connected', '', 'Show HyPlug');
  }
}

function showTab(tab) {
  globalThis.hyplugPanelConnect?.update(tab); // Connect + note (connect/panel.js, 1.16.0) acts on this tab
  const profile = tab.kind === 'profile';
  if (tab.kind === 'unknown') {
    $('profile').hidden = true;
    globalThis.hyplugPanelTabs?.person('', '');
    $('tab-state').textContent = 'The companion could not tell which window this is. Undock, then Dock again.';
    return;
  }
  $('profile').hidden = !profile;
  if (profile) {
    const name = tab.name || 'LinkedIn profile';
    $('initials').textContent = initials(tab.name || '');
    $('profile-name').textContent = name;
    $('profile-url').textContent = tab.url.replace(/^https:\/\/www\./, '');
  }
  globalThis.hyplugPanelTabs?.person(profile ? tab.name || 'LinkedIn profile' : '', profile ? initials(tab.name || '') : ''); // Connect's person (1.20.0)
  $('tab-state').textContent = profile || tab.kind === 'job' ? '' : tab.kind === 'linkedin'
    ? "A LinkedIn page, not a person's profile. Open someone's profile to see them here."
    : "Not LinkedIn. Open a person's LinkedIn profile to see them here.";
}

async function refresh() {
  const mine = ++asked;
  try {
    const state = await ask('panelState');
    if (mine !== asked) return;
    $('hyplug-status').textContent = '';
    hyplugOrigin = state.hyplug.origin || '';
    showHyPlug(state.hyplug);
    showTab(state.tab);
    shown = state;
    lookAgain(state.tab);
    globalThis.hyplugPanelImport?.update(state.tab, state.hyplug);
    globalThis.hyplugPanelJob?.update(state.tab, state.hyplug); // Save this job ad (paneljob.js, 1.17.0)
    globalThis.hyplugOwlPanel?.update(state.hyplug); // Owl (panelowl.js, 1.18.0)
  } catch (e) {
    if (mine === asked) $('hyplug-status').textContent = e.message;
  }
}

let timer = null;
const soon = () => { clearTimeout(timer); timer = setTimeout(() => { void refresh(); }, 150); };

// A person or ad not named yet (LinkedIn is between two pages): looked at again a few times, as no event may tell.
let unnamed = {url: '', tries: 0};
function lookAgain(tab) {
  if (tab.name || tab.title || !(tab.kind === 'profile' || tab.kind === 'job')) return;
  if (unnamed.url !== tab.url) unnamed = {url: tab.url, tries: 0};
  if (unnamed.tries++ < 5) setTimeout(soon, 2000);
}

$('open-hyplug').addEventListener('click', async () => {
  $('hyplug-status').textContent = '';
  try { await ask('openHyPlug'); } catch (e) { $('hyplug-status').textContent = e.message; }
  soon();
});
$('undock').addEventListener('click', () => { dock.close(); });
$('version').textContent = 'v' + chrome.runtime.getManifest().version;

const originOf = url => { try { return new URL(url).origin; } catch { return ''; } };

// Kept to this window's active tab: a tab chosen, loaded or renamed, closed; a HyPlug connected.
// HyPlug itself may be in another window: its tab going somewhere (signing in or out) counts too,
// and a slow re-check catches what no event tells (a sign-out by timeout) while the panel is seen.
chrome.tabs.onActivated.addListener(info => { if (info.windowId === windowId) soon(); });
chrome.tabs.onUpdated.addListener((id, change, tab) => {
  if (tab?.windowId === windowId && (change.url || change.title || change.status === 'complete')) soon();
  else if (hyplugOrigin && originOf(tab?.url) === hyplugOrigin && (change.url || change.status === 'complete')) soon();
});
chrome.tabs.onRemoved.addListener(soon);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.hiringplugOrigins) soon(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(); });
setInterval(() => { if (!document.hidden) soon(); }, RECHECK_MS);

// The window is needed first (the tab shown is this window's only); Chrome is asked again if it did not say.
async function start() {
  let id = await dock.ready;
  for (let tries = 0; id == null && tries < 3; tries++) {
    await new Promise(resolve => { setTimeout(resolve, 300); });
    id = await dock.lookup();
  }
  windowId = id;
  return refresh();
}
void start();

globalThis.hyplugPanel = {ask, refresh, showHyPlug, showTab, shown: () => shown}; // ask: for panelimport.js; the rest for tests

/*
 * Recording a call into HyPlug with a keyboard shortcut (loaded by worker.js).
 *
 * - "record-call-tab" (Ctrl+Shift+8), pressed on the call's tab (WhatsApp Web,
 *   or any call in a tab): the companion hears that tab, with no share
 *   window. Chrome lets it hear only the tab the shortcut was pressed on
 *   (activeTab), and only for the HyPlug page it hands the sound to.
 * - "record-call-screen" (Ctrl+Shift+9, anywhere, even with the WhatsApp app
 *   in front): Chrome's share window opens on the HyPlug tab with the screen
 *   and its sound; the recruiter clicks Share (Chrome always asks).
 * - Either one again, while a call is being recorded, ends it (as End does).
 *
 * The HyPlug page does the recording (with the recruiter's microphone), as
 * when Record call is clicked: it is asked through bridge.js which page has
 * a call open to record into. Nothing is recorded or sent by the companion.
 */
const CALL_SHORTCUTS = {'record-call-tab': 'tab', 'record-call-screen': 'screen'};
const IDLE_TITLE = 'HyPlug LinkedIn Companion';
let warnTimer = null;

/** The toolbar icon says how it went: REC while recording, ! with the reason. */
function badge(text, title, color = '#b42318') {
  if (warnTimer) { clearTimeout(warnTimer); warnTimer = null; }
  void chrome.action.setBadgeText({text}).catch(() => {});
  if (text) void chrome.action.setBadgeBackgroundColor({color}).catch(() => {});
  void chrome.action.setTitle({title}).catch(() => {});
}
function warn(reason) {
  badge('!', reason, '#b54708');
  warnTimer = setTimeout(() => { warnTimer = null; badge('', IDLE_TITLE); }, 15000);
  return {warned: reason};
}
// The HyPlug tab recording a call a shortcut started (kept while the worker
// sleeps): closing it ends the call, and the icon stops saying REC.
const CALL_TAB = 'hyplugCallTab';
function callEnded() {
  badge('', IDLE_TITLE);
  void chrome.storage.session.set({[CALL_TAB]: null}).catch(() => {});
}
/** HyPlug started recording a call a shortcut asked for (it says so itself: the wait for its answer may outlast this worker). */
async function callStarted(tabId) {
  badge('REC', 'Recording the call into HyPlug: press the shortcut again to end it.');
  await chrome.storage.session.set({[CALL_TAB]: tabId}).catch(() => {});
}
chrome.tabs.onRemoved.addListener(tabId => {
  void chrome.storage.session.get(CALL_TAB).then(s => { if (s?.[CALL_TAB] === tabId) callEnded(); }).catch(() => {});
});

/** The connected HyPlug tabs, the one used last first. */
async function hyplugTabs() {
  const origins = await connectedOrigins();
  if (!origins.length) return [];
  const tabs = await chrome.tabs.query({url: origins.map(o => o + '/*')});
  return tabs.filter(t => { try { return origins.includes(new URL(t.url).origin); } catch { return false; } })
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
}

/** Asks the HyPlug page in a tab (through bridge.js); null when it does not answer. */
async function askPage(tabId, ask) {
  try {
    const answer = await chrome.tabs.sendMessage(tabId, {to: 'hyplug-page', ask}, {frameId: 0});
    return answer && typeof answer === 'object' ? answer : null;
  } catch {
    return null; // no bridge there (a tab opened before the companion was loaded)
  }
}

const isWeb = url => { try { return ['https:', 'http:'].includes(new URL(url).protocol); } catch { return false; } };

function chooseScreen(target) {
  return new Promise(resolve => {
    chrome.desktopCapture.chooseDesktopMedia(['screen', 'audio'], target, (streamId, options) => {
      resolve({streamId: streamId || '', audio: !!options?.canRequestAudioTrack});
    });
  });
}

async function callShortcut(command, tab) {
  const kind = CALL_SHORTCUTS[command];
  if (!kind) return null;
  const pages = await hyplugTabs();
  if (!pages.length) return warn('Open HyPlug, and the candidate\'s notes or call, first.');
  // Every HyPlug tab at once (one that does not answer takes a few seconds).
  const answers = await Promise.all(pages.map(async page => ({page, answer: await askPage(page.id, {step: 'ask', kind})})));
  // A call being recorded anywhere: the shortcut ends it.
  const recording = answers.filter(a => a.answer?.recording);
  if (recording.length) {
    for (const a of recording) await askPage(a.page.id, {step: 'stop'});
    callEnded();
    return {stopped: true};
  }
  // REC still on, but no HyPlug tab records it (its tab was reloaded or left HyPlug): that call
  // ended. This press ends it here too; it does not start a new one.
  const stale = await chrome.storage.session.get(CALL_TAB).then(st => st?.[CALL_TAB] != null, () => false);
  if (stale) {
    callEnded();
    return warn('The call recorded in HyPlug had already ended (its tab was reloaded or closed). Press the shortcut again to record a new one.');
  }
  if (answers.every(a => !a.answer)) return warn('Refresh your HyPlug tab (the companion was updated), then try again.');
  const ready = answers.find(a => a.answer?.ready);
  if (!ready) return warn(answers.find(a => a.answer?.why)?.answer.why || 'Open the candidate\'s notes or call in HyPlug first.');
  const target = ready.page;
  let source;
  if (kind === 'tab') {
    // An address Chrome does not show is let through: Chrome itself refuses a tab it will not hand over.
    const url = tab?.url || tab?.pendingUrl || '';
    if (!tab || (url && !isWeb(url)) || pages.some(p => p.id === tab.id)) {
      return warn('Press it on the call\'s tab (WhatsApp Web), not on HyPlug.');
    }
    try {
      source = {streamId: await chrome.tabCapture.getMediaStreamId({targetTabId: tab.id, consumerTabId: target.id}), audio: true};
    } catch {
      return warn('Chrome did not let the companion hear this tab. Click the tab, then press the shortcut again.');
    }
  } else {
    // The share window opens on the HyPlug tab: brought to the front.
    await chrome.windows.update(target.windowId, {focused: true}).catch(() => {});
    await chrome.tabs.update(target.id, {active: true}).catch(() => {});
    source = await chooseScreen(target);
    if (!source.streamId) return {cancelled: true}; // closed without sharing
  }
  const started = await askPage(target.id, {step: 'record', kind, streamId: source.streamId, audio: source.audio});
  if (started?.cancelled) return {cancelled: true}; // ended by the shortcut while it started: as asked
  if (!started?.started) return warn(started?.error || 'HyPlug did not start recording. Try Record call in HyPlug.');
  await callStarted(target.id);
  return {started: true};
}

chrome.commands.onCommand.addListener((command, tab) => {
  void callShortcut(command, tab).catch(() => warn('The companion could not start recording. Try Record call in HyPlug.'));
});

/** The shortcuts as set on this browser (chrome://extensions/shortcuts), for HyPlug to show. */
async function callShortcutKeys() {
  const all = await chrome.commands.getAll();
  return Object.fromEntries(all.filter(c => CALL_SHORTCUTS[c.name]).map(c => [CALL_SHORTCUTS[c.name], c.shortcut || '']));
}

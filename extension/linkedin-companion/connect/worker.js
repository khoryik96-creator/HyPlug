/*
 * Connect + note, the worker's side (1.16.0): the side panel's actions,
 * answered only for the companion's own panel.html (worker.js sends them
 * here only after hyplugSidePanel.from(sender)).
 *
 * - connect: on the recruiter's click, in the panel window's ACTIVE tab, and
 *   only on a person's profile (linkedin.com/in/…): the rails checked (the
 *   day stopped by LinkedIn, the daily and 7-day caps, the gap, this person
 *   never invited before), then connect/*.js injected into that tab and the
 *   run called once (connect/page.js). One run at a time; connectStop ends
 *   it at its next step. No queue, no list of profiles, no alarms: nothing
 *   runs unless the recruiter clicks, and nothing while the panel is closed.
 * - Kept in this browser only (chrome.storage.local), written only here, one
 *   read-modify-write at a time: the settings, the saved notes and the log
 *   of invitations ({url, at, step, counted}; addresses and times only,
 *   never a note). Clear history forgets the addresses and keeps the counts.
 * - LinkedIn's weekly-limit, email, unable-to-send and security dialogs stop
 *   Connect for the rest of the day, with LinkedIn's words; Carry on anyway
 *   is the recruiter's choice.
 */
(() => {
  const L = globalThis.hyplugLiLimits;
  const T = globalThis.hyplugLiTemplates;
  const KEY = {settings: 'hyplugLiConnectSettings', log: 'hyplugLiInvites', stop: 'hyplugLiStopped', templates: 'hyplugLiNoteTemplates', selected: 'hyplugLiSelectedTemplate'};
  const FILES = ['connect/dom.js', 'connect/find.js', 'connect/note.js', 'connect/send.js', 'connect/page.js'];
  const DAY_STOPS = ['weekly-limit', 'email-required', 'unable', 'verification'];
  const KEEP = 5000; // log entries at most (the oldest go first)
  const actions = ['connectState', 'connectSettings', 'connectTemplates', 'connect', 'connectStop', 'connectClearHistory', 'connectCarryOn'];

  let queue = Promise.resolve();
  /** One read-modify-write at a time, across every window's panel; a failure does not hold up the next. */
  const serial = f => { const next = queue.then(f, f); queue = next.catch(() => {}); return next; };
  let running = null; // {tabId}

  const get = async key => (await chrome.storage.local.get(key))[key];
  async function read() {
    const [settings, log, stop, templates, selected] = await Promise.all([get(KEY.settings), get(KEY.log), get(KEY.stop), get(KEY.templates), get(KEY.selected)]);
    return {
      raw: settings && typeof settings === 'object' ? settings : {}, settings: L.settings(settings),
      log: Array.isArray(log) ? log.filter(e => e && Number.isFinite(e.at)) : [],
      stop: stop && typeof stop === 'object' ? stop : null,
      templates: T.normalize(templates), selected: String(selected || ''),
    };
  }

  /** The person's profile in the window's tab in front (lower case, the log's key), or none. */
  async function front(windowId) {
    if (windowId === undefined) throw safeError('The companion could not tell which window this is. Undock, then open it beside the page again.');
    const [tab] = await chrome.tabs.query({active: true, windowId}).catch(() => []);
    const url = globalThis.hyplugSidePanel.profileOf(typeof tab?.url === 'string' ? tab.url : '');
    return {tab, url: url.toLowerCase()};
  }

  async function state(windowId) {
    const [s, {url}] = await Promise.all([read(), front(windowId).catch(() => ({url: ''}))]);
    const now = Date.now();
    const seen = url ? s.log.find(e => e.url === url) : null;
    return {
      settings: s.settings, defaults: L.DEFAULTS, above: L.aboveDefaults(s.settings), counts: L.counts(s.log, now),
      stop: s.stop && s.stop.day === L.dayKey(now) ? {step: s.stop.step, linkedin: s.stop.linkedin} : null,
      refusal: L.refusal(s, now, url), running: !!running, remembered: s.log.filter(e => e.url).length,
      templates: s.templates, selected: s.selected, profile: url ? {invited: seen ? {at: seen.at, step: seen.step} : null} : null,
    };
  }

  /** Saves what the recruiter set: any whole number (caps 1+, gap 0+, no maximum), Kano's note cap, Auto-send. */
  function setSettings(args) {
    return serial(async () => {
      const s = await read();
      const next = {...s.settings};
      if (args.reset) Object.assign(next, L.DEFAULTS);
      for (const [key, min, what] of [['daily', 1, 'a day'], ['weekly', 1, 'in 7 days'], ['gap', 0, 'between invitations']]) {
        if (args[key] === undefined) continue;
        const n = L.whole(args[key], min);
        if (n === null) throw safeError(`Type a whole number ${what}: ${min} or more.`);
        next[key] = n;
      }
      if (args.noteCap !== undefined) next.noteCap = L.noteCap(args.noteCap);
      if (args.autoSend !== undefined) next.autoSend = args.autoSend === true;
      await chrome.storage.local.set({[KEY.settings]: next});
      return next;
    });
  }

  function mutateTemplates(operation) {
    return serial(async () => {
      const s = await read();
      let out;
      try { out = T.apply(s, operation); } catch (e) { throw safeError(e.message); }
      await chrome.storage.local.set({[KEY.templates]: out.templates, [KEY.selected]: out.selected});
      return {ok: true, selected: out.selected};
    });
  }

  /** What a run leaves: the person remembered and counted once Connect was pressed; LinkedIn's stop for the day. */
  function record(url, res) {
    return serial(async () => {
      const s = await read();
      const now = Date.now();
      const sign = DAY_STOPS.includes(res.step);
      const counted = !!res.sendPressed || (!!res.clicked && !sign && res.step !== 'note-limit');
      let log = s.log;
      if (counted) log = log.concat({url, at: now, step: String(res.step), counted: true, jitter: Math.random() * 0.5});
      else if (res.step === 'find-connect' && res.pending && !log.some(e => e.url === url)) log = log.concat({url, at: now, step: 'pending', counted: false});
      log = log.filter(e => e.url || now - e.at < 8 * L.DAY_MS).slice(-KEEP);
      const values = {[KEY.log]: log};
      if (sign) values[KEY.stop] = {day: L.dayKey(now), step: res.step, linkedin: String(res.linkedin || '').slice(0, 400)};
      await chrome.storage.local.set(values);
    });
  }

  async function connect(windowId, args) {
    if (running) throw safeError('Already connecting. Wait for it, or press Stop.');
    const {tab, url} = await front(windowId);
    if (!url) throw safeError("Open a person's LinkedIn profile (linkedin.com/in/…) in this window's tab in front, then try again.");
    const me = {tabId: tab.id};
    running = me;
    try {
      const s = await serial(read);
      const no = L.refusal(s, Date.now(), url);
      if (no) throw safeError(no.message);
      const note = typeof args.note === 'string' ? args.note.slice(0, 20000) : '';
      await chrome.scripting.executeScript({target: {tabId: tab.id}, files: FILES});
      const [first] = await chrome.scripting.executeScript({
        target: {tabId: tab.id}, args: [note, {autoSend: s.settings.autoSend, cap: s.settings.noteCap}],
        func: (n, o) => globalThis.hyplugLiConnect.connectWithNote(n, o),
      });
      const res = first?.result && typeof first.result === 'object' ? first.result : {ok: false, step: 'page-error', reason: 'The LinkedIn page did not answer. Reload it and try again.'};
      await record(url, res);
      const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
      return {ok: !!res.ok, step: String(res.step || ''), reason: text(res.reason, 600), debug: text(res.debug, 2000), linkedin: text(res.linkedin, 400)};
    } catch (e) {
      if (e?.hiringplugSafe) throw e;
      throw safeError('Could not reach the LinkedIn tab (' + String(e?.message || e).slice(0, 120) + '). Reload it and try again.');
    } finally {
      if (running === me) running = null;
    }
  }

  async function stop() {
    if (!running) return {stopping: false};
    await chrome.scripting.executeScript({target: {tabId: running.tabId}, func: () => { if (globalThis.hyplugLiConnect) globalThis.hyplugLiConnect.stopped = true; }}).catch(() => {});
    return {stopping: true};
  }

  async function handle(message) {
    const {action, args = {}} = message || {};
    const windowId = Number.isInteger(args.windowId) && args.windowId >= 0 ? args.windowId : undefined;
    if (action === 'connectState') return state(windowId);
    if (action === 'connectSettings') { await setSettings(args); return state(windowId); }
    if (action === 'connectTemplates') return mutateTemplates(args.operation);
    if (action === 'connect') return connect(windowId, args);
    if (action === 'connectStop') return stop();
    if (action === 'connectClearHistory') {
      await serial(async () => {
        const s = await read();
        await chrome.storage.local.set({[KEY.log]: s.log.filter(e => e.counted).map(({url, ...kept}) => kept)});
      });
      return state(windowId);
    }
    if (action === 'connectCarryOn') { await serial(() => chrome.storage.local.set({[KEY.stop]: null})); return state(windowId); }
    throw safeError('The companion does not know this action. Update it.');
  }

  globalThis.hyplugConnect = {actions, handle, KEY, FILES};
})();

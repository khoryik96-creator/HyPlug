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
 *   runs unless the recruiter clicks, and nothing starts while the panel is
 *   closed (a run already started finishes; the panel shows it and its Stop
 *   when opened again).
 * - Kept in this browser only (chrome.storage.local), written only here, one
 *   read-modify-write at a time: the settings, the saved notes and the log
 *   of invitations ({url, at, step, counted}; addresses and times only,
 *   never a note). Clear history forgets the addresses and keeps the counts.
 * - Each run is entered in the log as counted BEFORE it reaches the page, in
 *   the same read-modify-write as the rails' check, and settled from the
 *   page's answer: dropped only when the answer shows nothing was pressed
 *   (or LinkedIn's own dialog stopped it); with no answer (the tab reloaded
 *   mid-run) it stays counted, so the caps, the gap and "never twice" hold.
 * - The run acts only on the profile that was checked: the worker looks at
 *   the tab again just before the run, and the page checks its address
 *   before every press (LinkedIn changes pages without reloading).
 * - Stop is kept on the run, so a Stop pressed before the page's part began
 *   still holds (nothing is pressed).
 * - LinkedIn's weekly-limit and security dialogs stop Connect for the rest
 *   of the day, with LinkedIn's words; Carry on anyway is the recruiter's
 *   choice. Its email and unable-to-send dialogs are about that one person:
 *   the run ends, the person is remembered (not tried again), and the next
 *   profile may be invited.
 * - A run that pressed Connect but ended before the note was in (or was
 *   stopped, or the page went wrong) may be tried again the same day for
 *   the same person, as the answer says; the retry takes the first run's
 *   place in the log, so it is counted once. A retry that pressed nothing
 *   puts the first run's entry back (still counted).
 * - A 'running' entry no run of this worker owns (the worker restarted
 *   mid-run) is read as 'unknown': Connect may have been pressed.
 * - Clear history keeps the run in flight's entry: its person is remembered.
 * - The profile: www.linkedin.com/in/<them>, any section of the profile
 *   (/details/…, /overlay/…); another LinkedIn host (linkedin.com,
 *   uk.linkedin.com) is said to need www.linkedin.com, the only one the
 *   companion may act on (its host permission); a member-id address
 *   (/in/ACoA…) is given a moment to become the person's own. Recruiter and
 *   Sales Navigator pages are not profiles here (the log keys on /in/).
 */
(() => {
  const L = globalThis.hyplugLiLimits;
  const T = globalThis.hyplugLiTemplates;
  const KEY = {settings: 'hyplugLiConnectSettings', log: 'hyplugLiInvites', stop: 'hyplugLiStopped', templates: 'hyplugLiNoteTemplates', selected: 'hyplugLiSelectedTemplate'};
  const FILES = ['connect/dom.js', 'connect/find.js', 'connect/note.js', 'connect/send.js', 'connect/page.js'];
  const DAY_STOPS = ['weekly-limit', 'verification'];
  const PERSON_STOPS = ['email-required', 'unable'];
  const KEEP = 5000; // log entries at most (the oldest go first)
  const actions = ['connectState', 'connectSettings', 'connectTemplates', 'connect', 'connectStop', 'connectClearHistory', 'connectCarryOn'];

  let queue = Promise.resolve();
  /** One read-modify-write at a time, across every window's panel; a failure does not hold up the next. */
  const serial = f => { const next = queue.then(f, f); queue = next.catch(() => {}); return next; };
  let running = null; // {tabId, stopped, run}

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

  /**
   * A profile's key in the log: https://www.linkedin.com/in/<them> in lower case, from any LinkedIn host and any
   * section of the profile (/in/<them>/details/…, /overlay/…); '' for any other page.
   */
  function profileKey(value) {
    try {
      const u = new URL(String(value || ''));
      if (u.protocol !== 'https:' || !/(^|\.)linkedin\.com$/i.test(u.hostname)) return '';
      const m = /^\/in\/([A-Za-z0-9_%~-]+)(\/|$)/.exec(u.pathname);
      return m ? 'https://www.linkedin.com/in/' + m[1].toLowerCase() : '';
    } catch { return ''; }
  }
  /** Recruiter and Sales Navigator: LinkedIn pages about a person that Connect does not act on. */
  const elsewhere = value => { try { const u = new URL(String(value || '')); return /(^|\.)linkedin\.com$/i.test(u.hostname) && /^\/(talent|sales)\//i.test(u.pathname); } catch { return false; } };
  const memberId = url => /\/in\/acoa/.test(url);

  /** The person's profile in the window's tab in front (lower case, the log's key), or none. */
  async function front(windowId) {
    if (windowId === undefined) throw safeError('The companion could not tell which window this is. Undock, then Dock again.');
    const [tab] = await chrome.tabs.query({active: true, windowId}).catch(() => []);
    const raw = typeof tab?.url === 'string' ? tab.url : '';
    const url = profileKey(raw);
    return {tab, url, where: elsewhere(raw) ? 'recruiter' : url && !www(raw) ? 'host' : ''};
  }
  /** The only LinkedIn host the companion may run on (manifest host_permissions). */
  const www = value => { try { return new URL(value).hostname.toLowerCase() === 'www.linkedin.com'; } catch { return false; } };
  const HOST = 'The companion acts only on www.linkedin.com: open this profile there (www.linkedin.com/in/…), then try again.';

  /** The log as it stands: a 'running' entry no run of this worker owns (it restarted mid-run) is read as 'unknown'. */
  const live = log => log.map(e => (e.step === 'running' && e.run !== running?.run ? {...e, step: 'unknown'} : e));

  /** A member-id address (/in/ACoA…) LinkedIn is about to change to the person's own: waited for, up to 3 s. */
  async function settled(tab, url) {
    for (let i = 0; i < 12 && memberId(url); i++) {
      await new Promise(resolve => { setTimeout(resolve, 250); });
      const now = await chrome.tabs.get(tab.id).catch(() => null);
      const key = profileKey(now?.url);
      if (!key || !now.active) break; // gone elsewhere: the check before the run says so
      if (!memberId(key)) return {tab: now, url: key};
    }
    return {tab, url};
  }

  /**
   * What the tab's changes say of whose page it is (sidepanel.js): the name its title gives (expectName), or the title
   * it still has from before its address changed (staleTitle); how long ago the address changed (since); and the last
   * person whose page the tab showed (lastName, lastSlug), which the page must not still be showing: a person's name
   * only, never the title of a search or a post ('' after one; none when not known). connect/page.js decides.
   */
  async function expected(tab, url) {
    const seen = await globalThis.hyplugSidePanel.titleOf(tab).catch(() => null);
    if (!seen || profileKey(seen.url) !== url) return {};
    const own = globalThis.hyplugSidePanel.profileOf(tab.url); // a section's title may name the section
    return {...(seen.stale ? {staleTitle: String(tab.title ?? '')} : own && seen.name ? {expectName: seen.name} : {}),
      ...(seen.at ? {since: Math.max(0, Date.now() - seen.at)} : {}), ...(seen.person === undefined ? {} : {lastName: seen.person}),
      // A member number whose own name was never seen there says nothing of whether the last name is this person's.
      ...(profileKey(seen.from) && (seen.via || !memberId(profileKey(seen.from))) ? {lastSlug: decodeURIComponent(profileKey(seen.from).split('/in/')[1])} : {})};
  }

  async function state(windowId) {
    const [stored, {url, where}, turnedOff] = await Promise.all([read(), front(windowId).catch(() => ({url: ''})),
      globalThis.hyplugPageLocations?.offNow().then(off => off.includes('connect'), () => false)]);
    const s = {...stored, log: live(stored.log)};
    const now = Date.now();
    const seen = url ? s.log.find(e => e.url === url) : null;
    const host = where === 'host' ? {code: 'host', message: HOST} : null;
    return {
      settings: s.settings, defaults: L.DEFAULTS, above: L.aboveDefaults(s.settings), counts: L.counts(s.log, now),
      stop: s.stop && s.stop.day === L.dayKey(now) ? {step: s.stop.step, linkedin: s.stop.linkedin} : null,
      // Turned off for the agency by a HyPlug owner or admin (pagelocations.js, 1.187.0): said where a refusal is.
      refusal: (turnedOff ? {code: 'off', message: globalThis.hyplugPageLocations.OFF} : null) || host || L.refusal(s, now, url), running: !!running, remembered: s.log.filter(e => e.url).length,
      templates: s.templates, selected: s.selected, profile: url ? {invited: seen ? {at: seen.at, step: seen.step} : null} : null,
      ...(where === 'recruiter' ? {where} : {}),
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
      if (args.noteCap !== undefined) {
        const n = L.noteCap(args.noteCap);
        if (n === null) throw safeError('Type a note limit: a whole number of 1 or more (up to 3000).');
        next.noteCap = n;
      }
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

  /**
   * Before the run, in the same read-modify-write as the rails' check (so two clicks at once cannot both
   * pass them): the person entered as invited and counted, marked with the run. record() settles it.
   */
  function claim(url, run) {
    return serial(async () => {
      const stored = await read();
      const s = {...stored, log: live(stored.log)};
      const now = Date.now();
      const no = L.refusal(s, now, url);
      if (no) throw safeError(no.message);
      // A retry the first run's answer asked for takes that run's place: one person, one invitation counted.
      // The first run's entry rides on the retry's, so record() can put it back if the retry pressed nothing.
      const again = s.log.find(e => e.url === url && L.retryable(e, now));
      const entry = {url, at: now, step: 'running', counted: true, jitter: Math.random() * 0.5, run, ...(again ? {replaced: again} : {})};
      await chrome.storage.local.set({[KEY.log]: s.log.filter(e => e !== again).concat(entry).slice(-KEEP)});
      return s.settings;
    });
  }

  /**
   * What a run leaves: the run's entry settled from the page's answer, or, with none (the tab reloaded or went
   * away mid-run), kept counted as 'unknown' (Connect or even Send may have been pressed). Dropped only when the
   * answer shows nothing was pressed, or LinkedIn's own dialog stopped it (then the day stops too). A retry that
   * pressed nothing puts back the first run's entry it replaced (still counted; LinkedIn's Pending or a dialog
   * about this person said on it). The person is the run's url, even if Clear history ran meanwhile.
   */
  function record(url, run, res) {
    return serial(async () => {
      const s = await read();
      const now = Date.now();
      const sign = !!res && DAY_STOPS.includes(res.step);
      const person = !!res && PERSON_STOPS.includes(res.step);
      const counted = !res || !!res.sendPressed || (!!res.clicked && !sign && !person && res.step !== 'note-limit');
      const mine = s.log.find(e => e.run === run);
      let log = s.log.filter(e => e !== mine);
      const pending = res?.step === 'find-connect' && !!res.pending;
      if (counted && mine) log.push({url, at: now, step: res ? String(res.step) : 'unknown', counted: true, jitter: mine.jitter});
      else if (mine?.replaced) log.push({...mine.replaced, url, ...(person ? {step: res.step} : pending ? {step: 'pending'} : {})});
      else if (person && !log.some(e => e.url === url)) log.push({url, at: now, step: res.step, counted: false});
      else if (pending && !log.some(e => e.url === url)) log.push({url, at: now, step: 'pending', counted: false});
      log = log.filter(e => e.url || now - e.at < 8 * L.DAY_MS).slice(-KEEP);
      const values = {[KEY.log]: log};
      if (sign) values[KEY.stop] = {day: L.dayKey(now), step: res.step, linkedin: String(res.linkedin || '').slice(0, 400)};
      await chrome.storage.local.set(values);
    });
  }

  let runs = 0;
  async function connect(windowId, args) {
    await globalThis.hyplugPageLocations?.refuseIfOff('connect'); // turned off by a HyPlug owner or admin (1.187.0)
    // The slot is taken with nothing awaited from here: two clicks at once (two windows' panels) never both run.
    if (running) throw safeError('Already connecting. Wait for it, or press Stop.');
    const me = {tabId: null, stopped: false, run: Date.now() + '-' + ++runs};
    running = me;
    const stopped = {ok: false, step: 'stopped', reason: 'Stopped before anything was pressed.'};
    try {
      let tab, url, where;
      try { ({tab, url, where} = await front(windowId)); } catch (e) {
        if (e?.hiringplugSafe) throw e;
        throw safeError('Could not reach the LinkedIn tab (' + String(e?.message || e).slice(0, 120) + '). Reload it and try again.');
      }
      if (where === 'host') throw safeError(HOST);
      if (where) throw safeError("Recruiter and Sales Navigator pages are not supported: open the person's own LinkedIn profile (linkedin.com/in/…), then try again.");
      if (!url) throw safeError("Open a person's LinkedIn profile (linkedin.com/in/…) in this window's tab in front, then try again.");
      me.tabId = tab.id;
      ({tab, url} = await settled(tab, url));
      if (me.stopped) return stopped;
      const who = await expected(tab, url);
      const settings = await claim(url, me.run);
      const note = typeof args.note === 'string' ? args.note.slice(0, 20000) : '';
      let res = null, started = false, failure = null;
      try {
        if (me.stopped) res = stopped;
        else {
          await chrome.scripting.executeScript({target: {tabId: tab.id}, files: FILES});
          // Still the profile that was checked, still in front: LinkedIn's pages change address without reloading.
          const now = await chrome.tabs.get(tab.id);
          if (profileKey(now?.url) !== url || !now.active || now.windowId !== tab.windowId) {
            res = {ok: false, step: 'moved', reason: 'The tab went to another page before Connect, so nothing was pressed. Open the profile again and try again.'};
          } else if (me.stopped) res = stopped;
          else {
            started = true;
            const [first] = await chrome.scripting.executeScript({
              target: {tabId: tab.id}, args: [note, {autoSend: settings.autoSend, cap: settings.noteCap, profile: url, run: me.run, stopped: me.stopped, ...who}],
              func: (n, o) => globalThis.hyplugLiConnect.connectWithNote(n, o),
            });
            res = first?.result && typeof first.result === 'object' ? first.result : null;
          }
        }
      } catch (e) {
        failure = e;
        // Before the run was called nothing was pressed; after, Connect or Send may have been (counted).
        res = started ? null : {ok: false, step: 'not-run'};
      }
      try { await record(url, me.run, res); } catch (e) {
        if (!failure) throw safeError('Connect ran, but the companion could not keep a note of it (' + String(e?.message || e).slice(0, 120) + '). Check the profile on LinkedIn before trying again.');
      }
      if (failure) {
        throw safeError('Could not reach the LinkedIn tab (' + String(failure?.message || failure).slice(0, 120) + ').'
          + (started ? ' Connect may have been pressed, so it is counted: check the profile on LinkedIn.' : ' Reload it and try again.'));
      }
      if (!res) throw safeError('The LinkedIn page did not answer. Connect may have been pressed, so it is counted: check the profile on LinkedIn.');
      const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : undefined);
      return {ok: !!res.ok, step: String(res.step || ''), reason: text(res.reason, 600), debug: text(res.debug, 2000), linkedin: text(res.linkedin, 400)};
    } finally {
      if (running === me) running = null;
    }
  }

  /** Stop: kept on the run (so a Stop pressed before the page's part began holds) and told to its tab. */
  async function stop() {
    const me = running;
    if (!me) return {stopping: false};
    me.stopped = true;
    if (me.tabId != null) {
      await chrome.scripting.executeScript({target: {tabId: me.tabId}, args: [me.run], func: run => {
        const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};
        ns.stopFor = run;
        ns.stopped = true;
      }}).catch(() => {});
    }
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
        // The run in flight keeps its entry (its person is being invited now); the rest forget their address.
        await chrome.storage.local.set({[KEY.log]: s.log.filter(e => e.counted).map(e => (e.step === 'running' && e.run === running?.run ? e : (({url, replaced, ...kept}) => kept)(e)))});
      });
      return state(windowId);
    }
    if (action === 'connectCarryOn') { await serial(() => chrome.storage.local.set({[KEY.stop]: null})); return state(windowId); }
    throw safeError('The companion does not know this action. Update it.');
  }

  globalThis.hyplugConnect = {actions, handle, KEY, FILES, profileKey};
})();

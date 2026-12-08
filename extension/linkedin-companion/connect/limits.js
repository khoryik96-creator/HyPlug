/*
 * Connect + note's rails (1.16.0), set by the recruiter in the panel: how
 * many invitations a day and in the last 7 days, and the gap between two
 * (plus a random extra of up to half the gap). Kano has none of these.
 *
 * - Any whole number the recruiter types is used: a cap of 1 or more, a gap
 *   of 0 or more, with NO upper limit (the owner's call: "let me have the
 *   option to change the number"). A number is never clamped or refused for
 *   being high; above the defaults the panel only says LinkedIn may restrict
 *   the account.
 * - The note's length cap stays Kano's: 1 to 3000, 300 by default. A whole
 *   number of 1 or more is used (above 3000, 3000); an emptied field, 0, a
 *   negative or words are refused, never turned into a 1-character note.
 * - Counted: every run that pressed Connect (the invitation opened, sent by
 *   the companion or by the recruiter), and any run that pressed Send.
 * - A run that pressed Connect but ended before the note was in (or was
 *   stopped, moved or went wrong) may be tried again for the same person
 *   the same day, as its answer says: that entry is not counted again and
 *   holds no gap for that person (the retry takes its place, and gives it
 *   back if it pressed nothing).
 * - Pure: the worker (connect/worker.js) keeps the numbers and the log.
 */
(() => {
  const DEFAULTS = Object.freeze({daily: 20, weekly: 80, gap: 60});
  const NOTE_CAP = 300;
  const DAY_MS = 86400000;
  const MINIMUM = {daily: 1, weekly: 1, gap: 0};

  /** A whole number of at least min, as typed ("35") or given (35); null for anything else (never clamped). */
  function whole(value, min) {
    let n = NaN;
    if (typeof value === 'number') n = value;
    else if (typeof value === 'string' && /^\s*\d+\s*$/.test(value)) n = Number(value.trim());
    return Number.isFinite(n) && Number.isInteger(n) && n >= min ? n : null;
  }

  /** Kano's note cap: a whole number of 1 or more, at most 3000; null for anything else (empty, 0, negative, words). */
  function noteCap(value) {
    const n = whole(value, 1);
    return n === null ? null : Math.min(3000, n);
  }

  /** The saved settings, each one unreadable going back to its default. Auto-send is off unless turned on. */
  function settings(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const key of Object.keys(DEFAULTS)) out[key] = whole(s[key], MINIMUM[key]) ?? DEFAULTS[key];
    out.noteCap = noteCap(s.noteCap) ?? NOTE_CAP;
    out.autoSend = s.autoSend === true;
    return out;
  }

  /** Which rails are looser than the defaults (the panel's note; never a block). */
  function aboveDefaults(s) {
    return ['daily', 'weekly'].filter(k => s[k] > DEFAULTS[k]).concat(s.gap < DEFAULTS.gap ? ['gap'] : []);
  }

  /** The browser's own day (local midnight), as a key ("2026-12-08") and its start. */
  function dayStart(now) { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayKey(now) {
    const d = new Date(now);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /** Invitations counted today and in the last 7 days. */
  function counts(log, now) {
    const today = dayStart(now), week = now - 7 * DAY_MS;
    let t = 0, w = 0;
    for (const e of log) {
      if (!e.counted) continue;
      if (e.at >= today) t++;
      if (e.at > week) w++;
    }
    return {today: t, week: w};
  }

  /** How long until the gap after the last counted invitation has passed (0: now). */
  function waitMs(log, s, now) {
    let last = null;
    for (const e of log) if (e.counted && (!last || e.at > last.at)) last = e;
    if (!last) return 0;
    const jitter = Number.isFinite(last.jitter) ? Math.min(Math.max(last.jitter, 0), 0.5) : 0;
    return Math.max(0, Math.ceil(last.at + s.gap * 1000 * (1 + jitter) - now));
  }

  const seconds = ms => {
    const s = Math.ceil(ms / 1000);
    return s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.ceil((s % 3600) / 60) + ' min' : s >= 120 ? Math.ceil(s / 60) + ' min' : s + ' s';
  };
  const when = at => new Date(at).toLocaleDateString(undefined, {day: 'numeric', month: 'short'});

  // Ended where the answer says "try again" (note-field, note-fill: "Press 'Add a note' on LinkedIn, then try again").
  const RETRY = ['connect-dialog', 'note-field', 'note-fill', 'send-check', 'stopped', 'moved', 'page-error'];
  /** A log entry the same person may be tried again over: one of RETRY, today. */
  const retryable = (e, now) => !!e && RETRY.includes(e.step) && dayKey(e.at) === dayKey(now);

  /**
   * Why a Connect may not run now (null: it may): LinkedIn stopped the day, a cap reached, the gap not
   * passed, or this person already invited (url: their profile, lower case).
   */
  function refusal({log: all, stop, settings: s}, now, url) {
    if (stop && stop.day === dayKey(now)) {
      return {code: 'stopped-day', message: 'Stopped for today: LinkedIn said "' + (stop.linkedin || 'stop') + '". Connect again tomorrow.'};
    }
    // A retry for this person replaces its first run: that run neither counts again nor holds a gap for them.
    const again = url ? all.find(e => e.url === url && retryable(e, now)) : null;
    const log = again ? all.filter(e => e !== again) : all;
    const c = counts(log, now);
    if (c.today >= s.daily) return {code: 'daily', message: `Today's limit is reached: ${c.today} of ${s.daily}. Raise it under Limits, or connect again tomorrow.`};
    if (c.week >= s.weekly) return {code: 'weekly', message: `The limit for the last 7 days is reached: ${c.week} of ${s.weekly}. Raise it under Limits, or wait a day or two.`};
    const wait = waitMs(log, s, now);
    if (wait > 0) return {code: 'gap', waitMs: wait, message: `Wait ${seconds(wait)} more: the gap between invitations is ${s.gap} s.`};
    const seen = url ? log.find(e => e.url === url) : null;
    if (seen) {
      return {code: 'invited', message: seen.step === 'pending'
        ? 'LinkedIn showed Pending for this person: an invitation was already sent.'
        : seen.step === 'email-required' || seen.step === 'unable'
          ? `LinkedIn said on ${when(seen.at)} that it ${seen.step === 'unable' ? 'could not send an invitation to this person' : 'wants their email to invite this person'}, so the companion does not try again. Clear history allows it again.`
        : seen.step === 'running' ? 'Connect is running for this person now.'
          : seen.step === 'unknown' ? `Connect may have been pressed for this person on ${when(seen.at)}, but the page did not say how it ended. It never invites anyone twice; check LinkedIn, then Clear history allows it again.`
            : `The companion already opened an invitation to this person on ${when(seen.at)}. It never invites anyone twice; Clear history allows it again.`};
    }
    return null;
  }

  globalThis.hyplugLiLimits = {DEFAULTS, NOTE_CAP, DAY_MS, RETRY, whole, noteCap, settings, aboveDefaults, dayKey, counts, waitMs, retryable, refusal, seconds};
})();

// The side panel's Connect + note limits (1.16.0), all set by the recruiter:
// invitations a day, in the last 7 days and the seconds between two, any
// whole number they type (no maximum: never cut down or refused for being
// high), with "Back to the defaults", a note while one is looser than its
// default, today's and the week's counts beside them, a countdown while the
// gap runs, LinkedIn's stop for the day in its own words, and Clear history.
(() => {
  const $ = id => document.getElementById(id);
  const c = globalThis.hyplugPanelConnect;
  const FIELDS = [['li-daily', 'daily'], ['li-weekly', 'weekly'], ['li-gap', 'gap']];
  let tick = null;
  // As the worker's refusal says it (connect/limits.js seconds): "45 s", "3 min", "2 h 5 min".
  const seconds = ms => {
    const n = Math.ceil(ms / 1000);
    return n >= 3600 ? Math.floor(n / 3600) + ' h ' + Math.ceil((n % 3600) / 60) + ' min' : n >= 120 ? Math.ceil(n / 60) + ' min' : n + ' s';
  };

  const ABOVE = {
    daily: n => `${n} a day is above the default of 20.`,
    weekly: n => `${n} in 7 days is above the default of 80.`,
    gap: n => `${n} seconds apart is quicker than the default of 60.`,
  };

  function show(s) {
    const set = s.settings;
    for (const [id, key] of FIELDS) {
      const input = $(id);
      if (document.activeElement !== input && !input.classList?.contains('bad')) input.value = String(set[key]);
    }
    $('li-limits-sum').textContent = `${set.daily} a day · ${set.weekly} in 7 days · ${set.gap} s apart`;
    const above = s.above.map(k => ABOVE[k](set[k]));
    $('li-above').hidden = !above.length;
    $('li-above').textContent = above.length
      ? above.join(' ') + ' LinkedIn may restrict accounts that invite many people quickly.'
      : '';
    counts(s);
    const stop = s.stop;
    $('li-stopday').hidden = !stop;
    $('li-stop-words').textContent = stop ? stop.linkedin || (c.WORDS[stop.step] || stop.step) : '';
    // The count beside Clear history (none: no count); what it means is in its tooltip.
    $('li-remembered').textContent = s.remembered ? String(s.remembered) : '';
    $('li-remembered').title = s.remembered === 1 ? '1 profile remembered, so it is never invited twice.'
      : `${s.remembered} profiles remembered, so none is invited twice.`;
    $('li-clear').disabled = s.remembered === 0;
    clearTimeout(tick);
    if (s.refusal?.code === 'gap') tick = setTimeout(() => { void c.refresh(); }, Math.min(1000, s.refusal.waitMs + 50));
  }

  function counts(s) {
    const part = (id, n, of) => { $(id).textContent = `${n} of ${of}`; $(id + '-wrap').className = n >= of ? 'full' : ''; };
    part('li-today', s.counts.today, s.settings.daily);
    part('li-week', s.counts.week, s.settings.weekly);
    $('li-next').textContent = s.refusal?.code === 'gap' ? 'Next in ' + seconds(s.refusal.waitMs) : '';
  }

  async function save(args) {
    $('li-limits-error').textContent = '';
    try {
      await c.apply('connectSettings', args);
      return true;
    } catch (e) {
      $('li-limits-error').textContent = e.message;
      return false;
    }
  }

  for (const [id, key] of FIELDS) {
    const input = $(id);
    input.addEventListener('change', async () => {
      // As typed: a whole number of at least 1 (0 for the gap), however high; anything else is said, not changed.
      const ok = await save({[key]: String(input.value ?? '')});
      input.classList?.toggle('bad', !ok);
    });
  }
  $('li-defaults').addEventListener('click', async () => {
    for (const [id] of FIELDS) $(id).classList?.remove('bad');
    await save({reset: true});
  });
  $('li-clear').addEventListener('click', async () => {
    if (!globalThis.confirm('Forget which profiles were invited? Today\'s and this week\'s counts stay. A profile forgotten can be invited again.')) return;
    try { await c.apply('connectClearHistory'); c.status('History cleared.'); } catch (e) { c.status(e.message, 'error'); }
  });
  $('li-carry-on').addEventListener('click', async () => {
    if (!globalThis.confirm('LinkedIn asked to stop. Connect again today anyway? LinkedIn may restrict the account.')) return;
    try { await c.apply('connectCarryOn'); } catch (e) { c.status(e.message, 'error'); }
  });

  globalThis.hyplugPanelLimits = {show, seconds};
  if (c.state()) show(c.state());
})();

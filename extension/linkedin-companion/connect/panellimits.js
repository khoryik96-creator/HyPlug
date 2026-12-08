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
      ? above.join(' ') + ' LinkedIn may restrict an account that sends many invitations or sends them quickly. This is only a note: the companion uses your numbers.'
      : '';
    counts(s);
    const stop = s.stop;
    $('li-stopday').hidden = !stop;
    $('li-stop-words').textContent = stop ? stop.linkedin || (c.WORDS[stop.step] || stop.step) : '';
    $('li-remembered').textContent = s.remembered === 1 ? '1 profile remembered, so it is never invited twice.'
      : `${s.remembered} profiles remembered, so none is invited twice.`;
    $('li-clear').disabled = s.remembered === 0;
    clearTimeout(tick);
    if (s.refusal?.code === 'gap') tick = setTimeout(() => { void c.refresh(); }, Math.min(1000, s.refusal.waitMs + 50));
  }

  function counts(s) {
    const line = $('li-counts');
    const part = (label, n, of) => {
      const span = document.createElement('span');
      span.className = n >= of ? 'full' : '';
      span.append(label + ' ');
      const b = document.createElement('b');
      b.textContent = `${n} of ${of}`;
      span.append(b);
      return span;
    };
    line.replaceChildren(part('Today', s.counts.today, s.settings.daily), part('Last 7 days', s.counts.week, s.settings.weekly));
    if (s.refusal?.code === 'gap') {
      const next = document.createElement('span');
      next.textContent = 'Next in ' + Math.ceil(s.refusal.waitMs / 1000) + ' s';
      line.append(next);
    }
  }

  async function save(args) {
    $('li-limits-error').textContent = '';
    try {
      c.show(await c.ask('connectSettings', args));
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
    try { c.show(await c.ask('connectClearHistory')); c.status('History cleared.'); } catch (e) { c.status(e.message, 'error'); }
  });
  $('li-carry-on').addEventListener('click', async () => {
    if (!globalThis.confirm('LinkedIn asked to stop. Connect again today anyway? LinkedIn may restrict the account.')) return;
    try { c.show(await c.ask('connectCarryOn')); } catch (e) { c.status(e.message, 'error'); }
  });

  globalThis.hyplugPanelLimits = {show};
  if (c.state()) show(c.state());
})();

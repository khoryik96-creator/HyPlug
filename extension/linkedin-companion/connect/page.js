/*
 * Connect + note, in the LinkedIn page (1.16.0): the run, Kano's
 * kanoLiPageConnectWithNote in HyPlug's files (dom.js, find.js, note.js and
 * send.js come first). The worker calls
 * hyplugLiConnect.connectWithNote(note, {autoSend, cap, profile, run,
 * stopped, expectName, staleTitle}) in the recruiter's active profile tab,
 * once per click: profile is the address the worker checked (the run ends
 * as 'moved', before any press, once the tab shows another page); run and
 * stopped carry a Stop the recruiter pressed before the run began.
 *
 * 0. Whose top card it is: LinkedIn changes the address before it redraws
 *    the page, so the heading must agree with the name the tab's title gave
 *    (expectName), or the title must have changed since the address did
 *    (staleTitle), and no contact-info or invitation link in the top card
 *    may name another profile. Waited for; never agreeing: nothing pressed
 *    ('profile-mismatch'). Checked again just before Connect is pressed.
 * 1. The note's {name}/{first}, {fullname}/{full} and {last} are filled from
 *    the person's name (none found: 'profile-name').
 * 2. This profile's Connect, in its top card or its More menu ('find-connect';
 *    "Pending" is said when LinkedIn shows it).
 * 3. With no note, the invitation is left open ('connect-no-note'); with
 *    Auto-send on, "Send without a note" is pressed once ('sent-no-note').
 * 4. Otherwise "Add a note", the note box filled and checked ('note-field',
 *    'note-fill' or 'filled'); with Auto-send on, Send pressed once ('sent',
 *    'send-check', 'send-unconfirmed').
 * The answer: {ok, step, reason, debug?, clicked (Connect was pressed),
 * sendPressed, linkedin (LinkedIn's own words at a stop sign)}. clicked and
 * sendPressed are kept whatever ends the run, an error included, so the
 * worker always counts a press.
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};
  const PLACEHOLDER = /\{\s*(?:name|first\s*name|first|full\s*name|full|last\s*name|last)\s*\}/i;

  /** The note with the person's name put in. */
  ns.personalise = (rawNote, fullName) => {
    const parts = fullName ? fullName.split(' ').filter(Boolean) : [];
    const first = parts[0] || '';
    const last = parts.length > 1 ? parts[parts.length - 1] : '';
    return String(rawNote || '')
      .replace(/\{\s*(?:first\s*name|first|name)\s*\}/gi, first)
      .replace(/\{\s*(?:full\s*name|full)\s*\}/gi, fullName)
      .replace(/\{\s*(?:last\s*name|last)\s*\}/gi, last);
  };

  const MISMATCH = {ok: false, step: 'profile-mismatch', reason: "LinkedIn is still showing another person's top card, so nothing was pressed. Try again in a moment."};
  const titleName = title => String(title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*\|.*$/, '').replace(/\s+[–-]\s.*$/, '').trim();

  /** Whether the page in front is the person the worker checked (see 0. above); true when nothing can be compared. */
  function whose(d, opts) {
    const expectName = String(opts?.expectName || '');
    const staleTitle = String(opts?.staleTitle || '');
    const heading = d.profileName();
    if (expectName && !ns.sameName(heading, expectName)) return false;
    if (!expectName && staleTitle) {
      if (document.title === staleTitle) return false;
      const now = titleName(document.title);
      if (now && !/^linkedin$/i.test(now) && !ns.sameName(heading, now)) return false;
    }
    if (!d.slug || /^acoa/.test(d.slug)) return true; // a member-id address: the page's links name the person's own
    // Address evidence in the profile's own top card: its contact-info link, and an invitation link naming them.
    const card = ns.finder(d, heading).topCard();
    const links = d.deepAll('a[href*="/overlay/contact-info"]').filter(a => d.visible(a) && !d.inSuggestionRail(a))
      .concat(card ? d.deepAll('a[href*="vanityName="]', card) : []);
    return links.every(a => {
      try {
        const u = new URL(a.getAttribute('href'), location.href);
        const named = u.searchParams.get('vanityName') || (/^\/in\/([^/]+)/.exec(u.pathname) || [])[1];
        return !named || decodeURIComponent(named).toLowerCase() === d.slug;
      } catch { return true; }
    });
  }

  async function run(noteText, opts, mark) {
    const autoSend = !!(opts && opts.autoSend);
    const noteCap = Math.max(1, Math.min(3000, Math.round(Number(opts && opts.cap)) || 300));
    const d = ns.dom(opts && opts.profile);
    d.stopIfAsked();
    if (!await d.waitFor(() => whose(d, opts), 20, 150)) return MISMATCH;
    const rawNote = String(noteText || '');
    const fullName = d.profileName();
    if (PLACEHOLDER.test(rawNote) && !fullName) {
      return {ok: false, step: 'profile-name', reason: "Could not read the person's name for the {name} in the note. Let the profile finish loading, or take the {name} out."};
    }
    const resolvedNote = ns.personalise(rawNote, fullName);
    const find = ns.finder(d, fullName);
    const pending = find.pendingShown();
    // Dialogs already open (a chat, a menu) are never this run's: not the invitation, not a stop sign.
    const before = new Set(d.deepAll(ns.SURFACES + ', [role="alertdialog"], .artdeco-toast-item, [role="alert"]').filter(d.ownVisible));
    let connect = await find.locate();
    if (!connect) {
      return {ok: false, step: 'find-connect', pending, debug: find.controlsSeen(), reason: pending
        ? 'LinkedIn shows Pending: an invitation to this person was already sent.'
        : 'No Connect button found: you may be already connected, the page may still be loading, or LinkedIn changed its page (the details below help fix that).'};
    }
    // LinkedIn redraws the action bar: a node found a moment ago may be gone. Find it again if so.
    if (connect.isConnected === false) connect = find.findConnect(document) || connect;
    // Still the same person: the top card may have been redrawn for another while Connect was looked for.
    const nowName = d.profileName();
    if ((nowName !== fullName && !ns.sameName(nowName, fullName)) || !whose(d, opts)) return MISMATCH;
    // Kano takes the open dialogs just before Connect: a More menu drawn as a dialog is never this run's either.
    for (const el of d.deepAll(ns.SURFACES + ', [role="alertdialog"], .artdeco-toast-item, [role="alert"]').filter(d.ownVisible)) before.add(el);
    const inv = ns.invitation(d, before);
    const send = ns.sender(d, before, inv, fullName, mark);
    d.fireClick(connect); // checks first: not stopped, still this profile
    mark.clicked = true;
    d.pressedConnect();
    const clicked = {clicked: true};
    const signed = sign => ({ok: false, ...clicked, ...sign, reason: 'LinkedIn answered with a message of its own.'});
    try {
      await d.sleep(350);
      const cleanNote = resolvedNote.trim();
      if (!cleanNote) {
        const dialog = await d.waitFor(() => send.blocked(false) || inv.surface(), 22, 150);
        if (dialog && dialog.step) return signed(dialog);
        if (!dialog) return {ok: false, ...clicked, step: 'connect-dialog', reason: 'Connect was pressed, but the invitation did not open.'};
        if (autoSend) {
          const button = await d.waitFor(send.findSendWithoutNote, 20, 150) || await d.waitFor(send.findSend, 12, 150);
          if (button) return {...clicked, ...await send.sendInvitation(button, null, '')};
          return {ok: true, ...clicked, step: 'connect-no-note', reason: 'The invitation is open without a note, but no Send was found: press Send on LinkedIn.'};
        }
        return {ok: true, ...clicked, step: 'connect-no-note', reason: 'The invitation is open, without a note: press Send on LinkedIn.'};
      }
      const trace = {noteLen: cleanNote.length, addSeen: 0, addClicked: 0, fieldSeen: 0, nextClicked: 0, iters: 0};
      const reached = await inv.reachField(trace, () => send.blocked(false));
      if (reached.stop) return signed(reached.stop);
      const field = reached.field;
      if (!field) {
        const sign = send.blocked(true);
        if (sign) return signed(sign);
        return {ok: false, ...clicked, step: 'note-field', debug: inv.fieldDiagnostic(trace), reason: 'The invitation opened, but its note box or "Add a note" was not found.'};
      }
      const val = resolvedNote.slice(0, noteCap);
      const failed = await inv.fill(field, val);
      if (failed) {
        return {ok: false, ...clicked, step: 'note-fill', debug: failed.debug, reason: 'A note box was found, but ' + failed.why + '. Press "Add a note" on LinkedIn, then try again.'};
      }
      if (autoSend) {
        const button = await d.waitFor(send.findSend, 20, 150);
        if (button) return {...clicked, ...await send.sendInvitation(button, field, val)};
        return {ok: true, ...clicked, step: 'filled', reason: 'Note filled, but no Send was found: press Send on LinkedIn.'};
      }
      return {ok: true, ...clicked, step: 'filled', reason: 'Note filled: check it and press Send on LinkedIn.'};
    } catch (e) {
      if (e instanceof ns.Stopped) return {ok: false, ...clicked, step: 'stopped', reason: 'Stopped. Connect was pressed: what LinkedIn shows is left for you.'};
      if (e instanceof ns.Moved) return {ok: false, ...clicked, step: 'moved', reason: 'The tab went to another page after Connect was pressed, so the companion stopped there. Check that profile on LinkedIn.'};
      throw e;
    }
  }

  ns.connectWithNote = async (noteText, opts) => {
    // A Stop the worker heard before this run began holds; any older one is forgotten.
    ns.stopped = !!(opts && opts.stopped) || (opts?.run != null && ns.stopFor === opts.run);
    const mark = {clicked: false, sendPressed: false};
    const pressed = () => ({...(mark.clicked ? {clicked: true} : {}), ...(mark.sendPressed ? {sendPressed: true} : {})});
    try {
      return await run(noteText, opts, mark);
    } catch (e) {
      if (e instanceof ns.Stopped) return {ok: false, ...pressed(), step: 'stopped', reason: mark.clicked ? 'Stopped. Connect was pressed: what LinkedIn shows is left for you.' : 'Stopped before anything was pressed.'};
      if (e instanceof ns.Moved) return {ok: false, ...pressed(), step: 'moved', reason: 'The tab went to another page before Connect, so nothing was pressed. Open the profile again and try again.'};
      return {ok: false, ...pressed(), step: 'page-error', reason: 'The LinkedIn page did not let the companion finish: ' + String(e?.message || e).slice(0, 200)};
    }
  };
})();

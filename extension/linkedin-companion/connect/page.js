/*
 * Connect + note, in the LinkedIn page (1.16.0): the run, Kano's
 * kanoLiPageConnectWithNote in HyPlug's files (dom.js, find.js, note.js and
 * send.js come first). The worker calls
 * hyplugLiConnect.connectWithNote(note, {autoSend, cap, profile, run,
 * stopped, expectName, staleTitle, since, lastName, lastSlug}) in the recruiter's active profile tab,
 * once per click: profile is the address the worker checked (the run ends
 * as 'moved', before any press, once the tab shows another page); run and
 * stopped carry a Stop the recruiter pressed before the run began.
 *
 * 0. Whose top card it is (whose() below): LinkedIn changes the address, the
 *    title and the parts of the page one after the other, in any order. The
 *    card's own links (its contact info, its sections, an invitation, the
 *    link around its heading) to another person are a refusal, always. One
 *    to this address is proof, but only of itself: the name on the page must
 *    not be another than a title that is new, nor the last person's
 *    (lastName) at an address without it (a card half redrawn). With no such
 *    link, the name must be on the page and agree with the title, and the
 *    address's words, a page loaded at this address (and not left since), or
 *    the time since the address changed must bear it out; time alone never
 *    tells two people of one name apart. A name that is no h1 is looked for by
 *    the title's: it must head the page, not stand in a suggestion or a
 *    search result (dom.js places()) nor below the last person's. lastName is
 *    a person's, '' after a search, a post or a job ad, whose title often says
 *    the very person clicked there and is nobody's name. Waited for; never
 *    agreeing: nothing pressed ('profile-mismatch'). Checked again just before
 *    Connect is pressed.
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

  const mismatch = debug => ({ok: false, step: 'profile-mismatch', debug, reason: "HyPlug could not be sure whose profile LinkedIn is showing, so nothing was pressed. Open the profile in a new tab (copy its address into one), then press Connect + fill note there."});

  /**
   * Whether the page in front is the person the worker checked (see 0. above): {why: ''} when it is, else what is
   * missing, with what was seen, for Details (never a name). began: when the run began.
   */
  function whose(d, opts, began) {
    const {expectName = '', staleTitle = '', lastName = '', lastSlug = ''} = opts || {};
    const h = d.heading(), name = d.profileName();
    const links = ns.finder(d, name).linkedTo(lastSlug);
    const changed = Number.isFinite(opts?.since); // the worker saw the address change that long before the run
    const since = changed || staleTitle ? (opts.since || 0) + Date.now() - began : Infinity;
    const same = !!staleTitle && ns.bareTitle(document.title) === ns.bareTitle(staleTitle);
    // Loaded at this address (a new tab, a reload), which has not changed since: nothing in it can be the last person's.
    const nav = performance.getEntriesByType?.('navigation')[0];
    const loaded = changed && !!nav && ns.key(nav.name) === ns.key(opts.profile) && performance.now() - nav.responseStart <= since + 1000;
    const named = ns.addressNames(d.slug, ns.titleName(name) || name);
    const last = !!lastName && ns.sameName(name, lastName);
    const hop = /^acoa/.test(lastSlug); // from a member number: the last name may be this same person's
    // Nothing tells the page from who came before, who is not known (lastName '': a page of nobody's, as a search).
    const unknown = !lastName && (same || (opts?.lastName === undefined && !expectName));
    const head = !!h && h.kind !== 'text'; // plain text that agrees with a title of before may be anything: a search's words, "Finance Manager"
    const why = () => {
      if (links.other) return 'the card links to another profile';
      const title = expectName || (staleTitle ? ns.titleName(document.title) : '');
      // Beside a link of their own, only a title that is new speaks against the name on the page.
      if (title && !(links.own && same && h) && !ns.sameName(name, title)) return 'heading and title disagree';
      if (since === Infinity || loaded) return '';
      // Nobody named: the title only agrees with itself, and the card may still be the last person's. One of before may name
      // somebody else, or be a search's words.
      if (!h && (!links.own || (same && !(named && lastName)) || (lastName && d.saidBefore(lastName, document.querySelector('main a[href*="/overlay/contact-info"]'))))) return 'no name on the page yet';
      // Every name but an h1 is found by the title's: the last person's, further up, still heads the page.
      if (h && h.kind !== 'h1' && lastName && !last && d.saidBefore(lastName, h.el)) return "the last person's name still heads the page";
      if (!named && ((last && !(links.own && hop)) || (unknown && !(links.own && head)))) return "may still be the last person's";
      if (last && !hop && !links.own) return 'the last person has the same name';
      const need = links.own ? ((last && !(named && hop)) || (unknown && !named) ? 5000 : h ? 0 : 2000)
        : !same && !last ? (named ? 0 : 2000) : named && !last ? 2000 : 10000;
      return since < need ? 'too soon' : '';
    };
    const said = why();
    return {why: said, debug: `Whose page: ${said} || heading=${h?.kind || 'none'} card=${links.card ? 'yes' : 'no'} own links=${links.own} other links=${links.other}`
      + ` title=${expectName ? 'new' : same ? 'as before the address changed' : staleTitle ? 'changed' : 'not known'} address says name=${named ? 'yes' : 'no'}`
      + ` last person=${last ? 'same name' : lastName ? 'other name' : 'not known'} address changed=${since === Infinity ? 'not seen' : Math.round(since / 1000) + ' s ago'} loaded here=${loaded ? 'yes' : 'no'}`};
  }
  /** Waits until it is theirs: 3 seconds, or until enough time has passed when time is all that is missing. */
  async function theirs(d, opts, began) {
    let seen = whose(d, opts, began);
    for (let i = 0; seen.why && i < (seen.why === 'too soon' ? 80 : 20); i++) {
      await d.sleep(150);
      seen = whose(d, opts, began);
    }
    return seen;
  }

  async function run(noteText, opts, mark) {
    const autoSend = !!(opts && opts.autoSend);
    const noteCap = Math.max(1, Math.min(3000, Math.round(Number(opts && opts.cap)) || 300));
    const d = ns.dom(opts && opts.profile);
    d.stopIfAsked();
    const began = Date.now();
    const seen = await theirs(d, opts, began);
    if (seen.why) return mismatch(seen.debug);
    const rawNote = String(noteText || '');
    const fullName = d.profileName();
    if (PLACEHOLDER.test(rawNote) && !fullName) {
      return {ok: false, step: 'profile-name', reason: "Could not read the person's name for the {name} in the note. Let the profile finish loading, or take the {name} out."};
    }
    const resolvedNote = ns.personalise(rawNote, ns.titleName(fullName) || fullName); // "Dana Lim | PMP" is written to as Dana Lim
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
    const nowName = d.profileName(), still = whose(d, opts, began);
    if (still.why || (nowName !== fullName && !ns.sameName(nowName, fullName))) return mismatch(still.why ? still.debug : 'Whose page: the name changed while Connect was looked for');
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

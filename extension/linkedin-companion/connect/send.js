/*
 * Connect + note, in the LinkedIn page (1.16.0): pressing Send (only with
 * Auto-send on) and spotting LinkedIn's own stop signs.
 *
 * Send (Kano's sendInvitation): exactly one Send inside the newly opened
 * invitation; the person's name and the note re-checked just before; ONE
 * pointer and mouse sequence on it, never the multi-target click, never
 * retried; never once Stop was pressed or the tab moved to another page;
 * 'send-unconfirmed' when LinkedIn leaves the invitation open.
 *
 * Stop signs (new in HyPlug): a dialog LinkedIn opened during the run that
 * says the weekly invitation limit is reached, that it needs the person's
 * email, that it cannot send, or that it wants a security check. The run
 * ends there with LinkedIn's own words; it never clicks anything in that
 * dialog. The weekly limit and the security check stop the day (the
 * worker); the email and cannot-send ones are about this person only.
 * LinkedIn's "no free personalised notes left" ends only this run. A
 * warning that still lets the invitation go ("You're close to the weekly
 * invitation limit") is no stop sign. Dialogs open before the run (a chat)
 * or before Connect was pressed (a More menu) are never read.
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};
  const SIGNS = [
    // Reached, never "close to" (that warning sits inside a working invitation: see WARNING).
    ['weekly-limit', /\b(reached|hit|used up|out of|exceeded)\b.{0,40}\blimit|\blimit (reached|hit|exceeded)|too many invitations|atteint.{0,40}limite|limite.{0,40}atteinte|alcanzado.{0,40}límite|limit.{0,30}erreicht/i],
    ['email-required', /enter (their|the member['’]s|his|her|this person['’]s) email|email (address )?to connect|to verify (this member|that you) know|know this (person|member).{0,40}email|adresse e-mail pour/i],
    ['unable', /unable to send|can['’]?t send (this |your )?invitation|couldn['’]t send|could not send|invitation (was )?not sent|impossible d['’]envoyer/i],
    ['verification', /security (check|verification)|verify (it['’]s|that it['’]s) you|prove you['’]re (not a robot|human)|captcha|vérification de sécurité/i],
    ['note-limit', /personali[sz]ed (invitations|notes)|free personali[sz]ed|out of free|premium to (add|send|personali[sz]e)/i],
  ];
  // A heads-up, not a stop: the weekly limit is near ("close to", "approaching", "almost").
  const WARNING = /\b(close to|approaching|almost|nearing|near)\b|presque|bientôt|cerca de|fast erreicht/i;
  const READ = '[role="dialog"], [role="alertdialog"], .artdeco-modal, [data-test-modal], .artdeco-toast-item, [role="alert"]';
  ns.SIGN_STEPS = SIGNS.map(([step]) => step);

  ns.sender = function sender(d, before, inv, fullName, mark = {}) {
    const btnText = el => d.norm(el.textContent);
    // LinkedIn's words in a dialog it opened during the run (a 'note-limit' one only once a note is wanted).
    function blocked(withNote = true) {
      for (const box of d.deepAll(READ).filter(el => d.ownVisible(el) && !before.has(el))) {
        const text = String(box.innerText || box.textContent || '').replace(/\s+/g, ' ').trim();
        const email = d.deepAll('input[type="email"], input[name*="email" i]', box).some(d.ownVisible);
        for (const [step, re] of SIGNS) {
          if (step === 'note-limit' && !withNote) continue;
          if (step === 'weekly-limit' && WARNING.test(text)) continue;
          if (re.test(text) || (step === 'email-required' && email)) return {step, linkedin: text.slice(0, 400)};
        }
      }
      return null;
    }
    const sendButtons = () => {
      const s = inv.surface();
      return s ? d.deepAll('button, [role="button"], [componentkey]', s).filter(el => d.clickable(el) && d.hittable(el)) : [];
    };
    const unique = matches => (matches.length === 1 ? matches[0] : null);
    const findSend = () => unique(sendButtons().filter(el => {
      if (/without|sans note|envoyer sans/.test(d.norm(el.getAttribute('aria-label')) + ' ' + btnText(el))) return false;
      if (/send[_-]?invit/i.test(String(el.getAttribute('componentkey') || ''))) return true;
      const al = d.norm(el.getAttribute('aria-label'));
      if (al === 'send invitation' || al === 'send now' || al.startsWith('send invitation') || al === 'envoyer' || al.startsWith('envoyer')) return true;
      const tx = btnText(el);
      return tx === 'send' || tx === 'envoyer';
    }));
    const findSendWithoutNote = () => unique(sendButtons().filter(el => {
      const name = (d.norm(el.getAttribute('aria-label')) + ' ' + btnText(el)).trim();
      return name.includes('without a note') || /sans note|envoyer sans/.test(name);
    }));

    /** Presses Send once, after checking the invitation, the person and the note once more. */
    async function sendInvitation(send, field, expected) {
      const s = inv.surface();
      d.stopIfAsked(); // Stop pressed, or the tab moved to another page: never Send
      if (!s || !s.contains(send) || !d.clickable(send) || !d.hittable(send) || d.profileName() !== fullName
          || (field && (!s.contains(field) || !d.hittable(field) || String(field.value ?? field.textContent ?? '') !== expected))) {
        return {ok: false, step: 'send-check', reason: 'Could not check the invitation and note once more, so Send was not pressed. Review it and press Send on LinkedIn.'};
      }
      const target = send.querySelector('.artdeco-button__text, span, p') || send;
      mark.sendPressed = true; // from here, whatever happens, the worker counts it
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        if (send.isConnected === false || !d.ownVisible(s)) break;
        target.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, view: send.ownerDocument.defaultView || window}));
      }
      // From here Stop changes nothing: Send was pressed. Wait for LinkedIn to close it, then for a stop sign.
      const pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });
      let closed = false;
      for (let i = 0; i < 20 && !closed; i++) {
        closed = (s.isConnected === false || !d.ownVisible(s)) && !inv.surface();
        if (!closed) await pause(150);
      }
      for (let i = 0; i < 4; i++) {
        const sign = blocked(false);
        if (sign) return {ok: false, sendPressed: true, ...sign, reason: 'LinkedIn answered the invitation with a message of its own.'};
        if (!closed) break;
        await pause(150);
      }
      if (!closed) return {ok: false, sendPressed: true, step: 'send-unconfirmed', reason: 'Send was pressed once, but LinkedIn did not close the invitation. Check LinkedIn before trying again.'};
      return {ok: true, sendPressed: true, step: field ? 'sent' : 'sent-no-note', reason: field ? 'Note filled and invitation sent.' : 'Invitation sent, without a note.'};
    }

    return {blocked, findSend, findSendWithoutNote, sendInvitation};
  };
})();

/*
 * Connect + note, in the LinkedIn page (1.16.0): the invitation LinkedIn
 * opens, its "Add a note" step and the note box (Kano's inviteSurface,
 * findAddNote, findNoteField, the 40-pass loop and the checked fill).
 *
 * - Only a newly opened, identifiable invitation counts (a send-invite class,
 *   the custom-message box, or an add-note or send-invitation control), and
 *   only the single innermost one: never the messaging composer.
 * - While "Add a note" is on screen, no box is accepted: LinkedIn keeps a
 *   hidden box ready behind that choice. The box must hit-test as really on
 *   screen, and the note must read back exactly, or it is not 'filled'.
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};
  const SURFACES = '[role="dialog"], dialog[open], .artdeco-modal, .send-invite, .send-invite-modal, [data-test-modal], [data-test-modal-container], .connect-button-send-invite';
  ns.SURFACES = SURFACES;

  ns.invitation = function invitation(d, before) {
    const btnText = el => d.norm(el.textContent);
    // Real controls by their own short label, never a container (the modal has tabindex=-1 and says "add a note").
    const actionBtns = () => d.deepAll('button, [role="button"], [componentkey]').filter(d.clickableButton);
    const surface = () => {
      const surfaces = d.deepAll(SURFACES).filter(el => d.ownVisible(el) && !before.has(el))
        .filter(el => el.matches('.send-invite, .send-invite-modal, .connect-button-send-invite')
          || d.deepAll('textarea#custom-message, textarea[id*="custom-message"]', el).length
          || d.deepAll('button, [role="button"], [componentkey]', el).some(button =>
            /send[_-]?invit|add[_-]?note|addanote/i.test(String(button.getAttribute('componentkey') || ''))
            || /send invitation|add a note|without a note|envoyer sans/.test(d.norm(button.getAttribute('aria-label')) + ' ' + btnText(button))));
      const inner = surfaces.filter(el => !surfaces.some(other => other !== el && el.contains(other)));
      return inner.length === 1 ? inner[0] : null;
    };
    // The note box: <textarea id="custom-message">, or a textarea or contenteditable inside the invitation.
    const findNoteField = () => {
      const usable = el => d.clickable(el) && d.hittable(el);
      const s = surface();
      const direct = d.deepAll('textarea#custom-message, textarea[id*="custom-message"]').find(usable);
      if (direct) return direct;
      const inDialog = el => s && s.contains(el);
      return d.deepAll('textarea').find(el => usable(el) && inDialog(el))
        || d.deepAll('[contenteditable="true"], [role="textbox"]').find(el => usable(el) && inDialog(el)) || null;
    };
    const accessibleName = el => (d.norm(el.getAttribute('aria-label')) + ' ' + btnText(el)).trim();
    const isAddNote = el => {
      if (/add[_-]?note|addanote/i.test(String(el.getAttribute('componentkey') || ''))) return true;
      const name = accessibleName(el);
      if (!/\bnote\b|\bnota\b|notiz|메모|メモ|catatan/.test(name)) return false;
      if (['without', 'sans', 'send', 'envoyer', 'cancel'].some(w => name.includes(w))) return false;
      return name.length <= 60;
    };
    // LinkedIn may draw "Add a note" as a link, or as any element of its own (1.18.3: a link in a componentkey box that
    // itself says "Add a note to your invitation?…"): the innermost visible one that says just "add a note", in the invitation.
    const plainAddNote = () => {
      const s = surface();
      if (!s) return null;
      const said = d.deepAll('a, [role="link"], [tabindex], span, div', s)
        .filter(el => btnText(el) === 'add a note' && d.ownVisible(el));
      const inner = said.filter(el => !said.some(other => other !== el && el.contains(other)));
      // Up to the outermost element that still says only "add a note" (the link or control), never the box that says more.
      let el = inner[0] || null;
      while (el && el.parentElement && el.parentElement !== s && btnText(el.parentElement) === 'add a note') el = el.parentElement;
      return el;
    };
    const findAddNote = () => {
      const btns = actionBtns();
      return btns.find(el => btnText(el) === 'add a note')
        || btns.find(el => d.norm(el.getAttribute('aria-label')) === 'add a note')
        || btns.find(el => /\badd\b/.test(accessibleName(el)) && isAddNote(el))
        || btns.find(isAddNote) || plainAddNote() || null;
    };
    // A "Next"/"Continue" before the note step: exact label, never page chrome or a feed carousel.
    const inPageChrome = el => !!el.closest('nav, header, [role="banner"], [role="navigation"], .global-nav, article, .feed-shared-update-v2, .scaffold-layout__aside, .update-components-actor, .artdeco-carousel');
    const findInviteNext = () => actionBtns().find(el => {
      if (inPageChrome(el)) return false;
      const al = d.norm(el.getAttribute('aria-label'));
      const tx = btnText(el);
      return al === 'next' || al === 'continue' || tx === 'next' || tx === 'continue';
    });

    /** Reaches the note box (Add a note first, Next up to three times). blocked() ends it with LinkedIn's own words. */
    async function reachField(trace, blocked) {
      let field = null;
      let advancedNext = 0;
      for (let i = 0; i < 40 && !field; i++) {
        trace.iters++;
        const stop = blocked();
        if (stop) return {stop};
        const add = findAddNote();
        if (add) {
          // Still there after a press: the next is the browser's own click (a second Add a note is harmless).
          trace.addSeen++;
          if (trace.addClicked === 0) d.fireClick(add);
          else { d.stopIfAsked(); try { add.click(); } catch { d.fireClick(add); } }
          trace.addClicked++;
          field = await d.waitFor(() => (findAddNote() || blocked() ? null : findNoteField()), 14, 220);
          if (field) { trace.fieldSeen++; break; }
          continue;
        }
        field = findNoteField();
        if (field) { trace.fieldSeen++; break; }
        const next = advancedNext < 3 ? findInviteNext() : null;
        if (next) { advancedNext++; trace.nextClicked++; d.fireClick(next); await d.sleep(340); continue; }
        await d.sleep(220);
      }
      // A last look, never while "Add a note" is still there (any box then is the hidden one).
      if (!field && !findAddNote()) field = findNoteField();
      return {field};
    }

    /** What the invitation shows, for "Details" when no note box was found. */
    function fieldDiagnostic(trace) {
      try {
        const btns = actionBtns().slice(0, 14).map(el => {
          const al = d.norm(el.getAttribute('aria-label')).slice(0, 40);
          const tx = btnText(el).slice(0, 40);
          const ck = String(el.getAttribute('componentkey') || '').slice(0, 30);
          const parts = [al && tx && al !== tx ? al + '|' + tx : (al || tx || '?')];
          if (ck) parts.push('ck=' + ck);
          return '[' + parts.join(' ') + ']';
        });
        const fields = d.deepAll('textarea, [contenteditable="true"], [role="textbox"]').filter(d.visible)
          .map(el => ((el.tagName || '').toLowerCase() + (el.id ? '#' + el.id : '') + (el.getAttribute('name') ? '[name=' + el.getAttribute('name') + ']' : '')) || 'field');
        const dialogs = d.deepAll('[role="dialog"], .artdeco-modal, [data-test-modal], .send-invite, .send-invite-modal').filter(d.ownVisible);
        const classes = dialogs.slice(0, 3).map(el => {
          const cls = String(el.className || '').trim().split(/\s+/).slice(0, 4).join('.');
          return cls ? '.' + cls : (el.getAttribute('role') || 'modal');
        });
        return 'buttons: ' + (btns.join(', ') || 'none') + ' | fields: ' + (fields.join(', ') || 'none')
          + ' | dialogs: ' + dialogs.length + (classes.length ? ' [' + classes.join(' ; ') + ']' : '')
          + ' | trace: noteLen=' + trace.noteLen + ' addSeen=' + trace.addSeen + ' addClicked=' + trace.addClicked
          + ' fieldSeen=' + trace.fieldSeen + ' nextClicked=' + trace.nextClicked + ' iters=' + trace.iters;
      } catch { return ''; }
    }

    /** Fills the box like typing (React's own setter, or insertText), then checks it stuck and is on screen. */
    async function fill(field, val) {
      const isTextarea = (field.tagName || '').toLowerCase() === 'textarea';
      const win = field.ownerDocument.defaultView || window; // a box in a frame: that frame's own setter and editing
      try { field.focus(); } catch { /* detached */ }
      if (isTextarea) {
        try {
          const setter = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')?.set;
          if (setter) setter.call(field, val); else field.value = val;
        } catch { field.value = val; }
      } else {
        try { field.textContent = ''; field.ownerDocument.execCommand('insertText', false, val); } catch { /* no execCommand */ }
        if (d.norm(field.textContent) !== d.norm(val)) { try { field.textContent = val; } catch { /* detached */ } }
      }
      // Composed, as typing is: a page that hears input above the invitation's shadow root hears it too (1.17.3).
      const Typed = win.InputEvent || win.Event;
      field.dispatchEvent(new Typed('input', {bubbles: true, composed: true, inputType: 'insertText', data: val}));
      field.dispatchEvent(new win.Event('change', {bubbles: true, composed: true}));
      await d.sleep(120);
      const landed = isTextarea ? String(field.value || '') : String(field.textContent || '');
      if (landed === val && d.hittable(field)) return null;
      let seen = '';
      try {
        seen = d.deepAll('textarea, [contenteditable="true"], [role="textbox"]').filter(el => d.visible(el) && d.hittable(el))
          .map(el => (el.tagName || '').toLowerCase() + (el.id ? '#' + el.id : '')).join(', ');
      } catch { /* best effort */ }
      const why = landed !== val ? 'the complete note did not stick'
        : 'the note box is not really on screen (LinkedIn is still on its "Add a note?" choice)';
      return {why, debug: 'visible note fields: ' + (seen || 'none')};
    }

    return {surface, findNoteField, findAddNote, reachField, fieldDiagnostic, fill};
  };
})();

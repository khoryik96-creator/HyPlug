/*
 * Connect + note, in the LinkedIn page (1.16.0): the shared helpers. A port
 * of Kano's kanoLiPageConnectWithNote (modules/kano_li.js), split into small
 * files that the worker injects, in order, into the recruiter's own active
 * LinkedIn profile tab (dom.js, find.js, note.js, send.js, then page.js) just
 * before it calls the run. Each file only sets globalThis.hyplugLiConnect's
 * parts, so injecting them again (the next click) is harmless.
 *
 * Stop: the worker sets hyplugLiConnect.stopped; every wait checks it, so a
 * run ends at its next step, and never after Send was pressed.
 */
(() => {
  const ns = globalThis.hyplugLiConnect = globalThis.hyplugLiConnect || {};

  /** Thrown by a wait once the recruiter pressed Stop (page.js turns it into the 'stopped' result). */
  class Stopped extends Error {}
  ns.Stopped = Stopped;

  ns.dom = function dom() {
    const stopIfAsked = () => { if (ns.stopped) throw new Stopped('stopped'); };
    const sleep = ms => new Promise(resolve => { setTimeout(resolve, ms); }).then(stopIfAsked);
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const styleOf = el => (el.ownerDocument.defaultView || window).getComputedStyle(el);
    const hiddenStyle = st => st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity || '1') === 0;
    // Rect and computed style, never offsetParent (null for the fixed "More" dropdown). Opacity is not
    // inherited: LinkedIn pre-renders the note box in an opacity:0 layer, so the ancestors are walked too.
    const visible = el => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || hiddenStyle(styleOf(el))) return false;
      for (let n = el.parentElement; n && n.nodeType === 1; n = n.parentElement) {
        const st = styleOf(n);
        if (st.display === 'none' || Number(st.opacity || '1') === 0) return false;
      }
      return true;
    };
    const enabled = el => el && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
    const clickable = el => !!el && visible(el) && enabled(el);
    // Laxer, for clicking buttons only: the invite dialog fades in through an ancestor's opacity.
    const ownVisible = el => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !hiddenStyle(styleOf(el));
    };
    const clickableButton = el => !!el && ownVisible(el) && enabled(el);
    // Really on screen: the element's centre hit-tests back to it (or inside it), piercing shadow roots.
    // A clipped, off-screen or not-yet-shown note box fails, whatever hides it. Any error: not visible.
    const hittable = el => {
      try {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return false;
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) return false;
        let hit = (el.ownerDocument || document).elementFromPoint(cx, cy);
        for (let guard = 0; hit && hit.shadowRoot && guard < 20; guard++) {
          const inner = hit.shadowRoot.elementFromPoint(cx, cy);
          if (!inner || inner === hit) break;
          hit = inner;
        }
        return !!hit && (hit === el || (el.contains && el.contains(hit)));
      } catch { return false; }
    };
    // querySelectorAll that also looks inside open shadow roots (LinkedIn draws some dialogs in web components).
    function deepAll(sel, root) {
      const out = [];
      const seen = new Set();
      const walk = node => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        try { out.push(...node.querySelectorAll(sel)); } catch { /* not a container */ }
        let all = [];
        try { all = Array.from(node.querySelectorAll('*')); } catch { /* not a container */ }
        for (const el of all) if (el.shadowRoot) walk(el.shadowRoot);
      };
      walk(root || document);
      return out;
    }
    async function waitFor(fn, tries = 24, gap = 150) {
      for (let i = 0; i < tries; i++) {
        stopIfAsked();
        const v = fn();
        if (v) return v;
        await sleep(gap);
      }
      return null;
    }
    // "People you may know" cards in the right rail carry "Invite <someone else> to connect": never theirs.
    const inSuggestionRail = el => !!el.closest('aside, .scaffold-layout__aside');
    const clickTarget = el => el && (el.closest('button, [role="button"], [role="menuitem"], a, [tabindex]') || el);
    // A full pointer and mouse sequence (on the control and its inner label): LinkedIn's server-driven
    // controls often ignore a bare click(). For Connect, More, Add a note and Next; never for Send (send.js).
    const fireClick = el => {
      try { el.scrollIntoView({block: 'center', inline: 'center'}); } catch { /* old page */ }
      const targets = [el];
      const inner = el.querySelector && el.querySelector('.artdeco-button__text, span, p');
      if (inner) targets.push(inner);
      for (const t of targets) {
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          try { t.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, view: el.ownerDocument.defaultView || window})); } catch { /* detached */ }
        }
      }
      try { el.click(); } catch { /* detached */ }
    };
    // The person's name: the top card's heading, else the tab title less "(3) " and " | LinkedIn".
    function profileName() {
      const h = document.querySelector('main h1') || document.querySelector('h1');
      let n = h ? String(h.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (!n) n = String(document.title || '').replace(/^\(\d+\)\s*/, '').replace(/\s*[|–-].*$/, '').trim();
      return n;
    }
    return {stopIfAsked, sleep, norm, visible, enabled, clickable, ownVisible, clickableButton, hittable, deepAll, waitFor, inSuggestionRail, clickTarget, fireClick, profileName};
  };
})();

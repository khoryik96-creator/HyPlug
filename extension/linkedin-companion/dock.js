/*
 * Opening the companion beside the page, in Chrome's side panel, and closing
 * it again (1.14.0; Kano's DOCK). Loaded by popup.html and panel.html.
 *
 * - Chrome opens a side panel only from a click, and only when open() is
 *   the first thing the click does: an await before it and the click no
 *   longer counts. So the window's id is looked up when the page loads, and
 *   open() is called synchronously inside the click.
 * - Chrome 141 and newer close it with sidePanel.close; before that the
 *   panel closes itself (window.close(), from inside the panel only).
 *   Switching the side panel off instead would close it in every window.
 */
(() => {
  let windowId = null;
  /** Looks up this page's window (again, after a failure); null when Chrome does not say. */
  async function lookup() {
    try {
      const win = await chrome.windows.getCurrent();
      windowId = Number.isInteger(win?.id) ? win.id : null;
    } catch { windowId = null; }
    return windowId;
  }
  const ready = lookup();

  const reason = e => String(e?.message || e || '').split('\n')[0];

  /**
   * Opens the panel in this window; call it straight from the click, with no await before.
   * failed(message) is told why it did not open; opened() once it did.
   */
  function open(failed, opened = () => {}) {
    if (typeof chrome.sidePanel?.open !== 'function') { failed('Opening beside the page needs Chrome 116 or newer.'); return; }
    if (windowId == null) { failed('The companion could not tell which window this is. Try again in a moment.'); return; }
    let opening;
    try { opening = chrome.sidePanel.open({windowId}); } catch (e) { failed('Could not open beside the page: ' + reason(e)); return; }
    Promise.resolve(opening).then(opened, e => failed('Could not open beside the page: ' + reason(e)));
  }

  /** Closes the panel this runs in (Chrome 141+ directly, older Chrome by closing itself). */
  function close() {
    const itself = () => { globalThis.close(); };
    if (typeof chrome.sidePanel?.close !== 'function' || windowId == null) { itself(); return; }
    try { Promise.resolve(chrome.sidePanel.close({windowId})).catch(itself); } catch { itself(); }
  }

  globalThis.hyplugDock = {open, close, ready, lookup, windowId: () => windowId};
})();

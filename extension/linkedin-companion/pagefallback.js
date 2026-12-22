/*
 * A read that failed while it used HyPlug's fixes, read again with the
 * companion's own page locations only (1.26.0; loaded by worker.js, used by
 * readtab.js). A fix that made a read fail must not cost the recruiter that
 * read: the tab is told to use its own table (HyplugFind.use({builtin:
 * true})), and the reader is polled up to 6 more times, every 500 ms. If it
 * then works, the fixes it used count as fallen back from and are left out
 * here for 24 hours (heal.js); if not, they count as failed.
 */
(() => {
  const POLLS = 6, EVERY_MS = 500;

  /** The read's value with the companion's own table, or null. read: the read's own poll (readtab.js). */
  async function retry(tabId, read, cancelled = () => false) {
    try {
      await chrome.scripting.executeScript({target: {tabId}, func: function useBuiltin() { return !!globalThis.HyplugFind?.use({builtin: true}); }});
    } catch { return null; }
    globalThis.hyplugPageLocations?.forget?.(tabId); // its next read is given HyPlug's table again
    for (let i = 0; i < POLLS; i++) {
      if (cancelled()) return null;
      await new Promise(resolve => { setTimeout(resolve, EVERY_MS); });
      let value;
      try { value = await read(tabId); } catch { continue; }
      if (value && typeof value === 'object' && !value.loading && !value.failed && typeof value.blocked !== 'string') return value;
    }
    return null;
  }

  globalThis.hyplugPageFallback = {retry, POLLS, EVERY_MS};
})();

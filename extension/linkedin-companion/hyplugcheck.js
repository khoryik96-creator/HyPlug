/*
 * Whether an address is a HyPlug (1.10.3): it serves this companion's own
 * bundle (/linkedin-companion.json, built with HyPlug's web app), whose
 * manifest names this companion. The popup connects only such an address,
 * so a page that is not HyPlug (claude.ai, a search, a mail site) cannot be
 * connected by a slip and then drive the companion. Called once access to
 * the address was allowed (a fetch needs it); a no takes that access back.
 */
(() => {
  const NAMES = ['HyPlug LinkedIn Companion', 'HiringPlug LinkedIn Companion'];
  const WAIT_MS = 8000;

  /** true for a HyPlug; false for anything else, a site that does not answer included. */
  async function isHyPlug(origin, fetcher = fetch) {
    const stop = new AbortController();
    const timer = setTimeout(() => { stop.abort(); }, WAIT_MS);
    try {
      const res = await fetcher(origin + '/linkedin-companion.json', {cache: 'no-store', credentials: 'omit', redirect: 'error', signal: stop.signal});
      if (!res.ok) return false;
      const bundle = await res.json();
      const manifest = JSON.parse(bundle?.files?.['manifest.json'] ?? 'null');
      return NAMES.includes(manifest?.name) && typeof bundle.version === 'string' && manifest.version === bundle.version;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  globalThis.hiringplugCheck = {isHyPlug};
})();

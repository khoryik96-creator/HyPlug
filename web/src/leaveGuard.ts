// Leaving a page that holds something that cannot be redone (a call being
// recorded): the page asks first. Pages register a guard while it matters.
// A click on a link inside HyPlug is stopped before it goes anywhere when the
// person chooses to stay; App asks the guards too on any other change of
// address (Back, or one set in code) and stays by putting the address back.

type Guard = () => boolean; // true: leaving is fine

const guards = new Set<Guard>();
let confirmed: string | null = null; // a link the person already chose to follow

/** Whether the page may change now (every guard agrees; each may ask the person). */
export function mayLeave(): boolean {
  for (const g of guards) if (!g()) return false;
  return true;
}

function onClick(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const to = (e.target instanceof Element ? e.target.closest("a[href^='#']") : null)?.getAttribute("href");
  if (!to || to === window.location.hash) return;
  if (mayLeave()) { confirmed = to; return; }
  e.preventDefault(); // stays: nothing goes into the history
}

/** Asks mayLeave before HyPlug changes page; returns the guard's removal. */
export function guardLeaving(ok: Guard): () => void {
  if (guards.size === 0) document.addEventListener("click", onClick, true);
  guards.add(ok);
  return () => {
    guards.delete(ok);
    if (guards.size === 0) document.removeEventListener("click", onClick, true);
  };
}

/** Goes to a page inside HyPlug from code (Bola's "open …"), asking the guards once; false: the page stays. */
export function goTo(hash: string): boolean {
  if (hash === window.location.hash) return true;
  if (!mayLeave()) return false;
  confirmed = hash;
  window.location.hash = hash;
  return true;
}

/** On a change of address inside HyPlug: true (and the old address put back) when the page must stay. */
export function stayIfGuarded(e: Pick<HashChangeEvent, "oldURL" | "newURL">): boolean {
  const asked = confirmed;
  confirmed = null;
  if (asked !== null && e.newURL.endsWith(asked)) return false; // already asked, on the click
  if (mayLeave()) return false;
  window.history.replaceState(window.history.state, "", e.oldURL); // no hashchange: nothing moves
  return true;
}

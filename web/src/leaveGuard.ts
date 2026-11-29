// Leaving a page that holds something that cannot be redone (a call being
// recorded): the page asks first. Pages register a guard while it matters;
// App asks every guard before it follows a link inside HyPlug, and stays
// (putting the address back) when one says no.

type Guard = () => boolean; // true: leaving is fine

const guards = new Set<Guard>();

/** Asks mayLeave before HyPlug changes page; returns the guard's removal. */
export function guardLeaving(mayLeave: Guard): () => void {
  guards.add(mayLeave);
  return () => { guards.delete(mayLeave); };
}

/** Whether the page may change now (every guard agrees; each may ask the person). */
export function mayLeave(): boolean {
  for (const g of guards) if (!g()) return false;
  return true;
}

/** On a change of address inside HyPlug: true (and the old address put back) when the page must stay. */
export function stayIfGuarded(e: Pick<HashChangeEvent, "oldURL">): boolean {
  if (mayLeave()) return false;
  window.history.replaceState(window.history.state, "", e.oldURL); // no hashchange: nothing moves
  return true;
}

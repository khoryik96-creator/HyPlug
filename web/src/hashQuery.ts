/** A value from the query part of the page address, e.g. "q" in "#/candidates?q=edran" ("" when absent). */
export function hashParam(name: string, hash = window.location.hash): string {
  const at = hash.indexOf("?");
  return at < 0 ? "" : new URLSearchParams(hash.slice(at + 1)).get(name) ?? "";
}

/** Takes a value out of the page address, once what it asked for was shown: a reload does not ask again, and the same link can. */
export function dropHashParam(name: string) {
  const { hash } = window.location, at = hash.indexOf("?");
  if (!hashParam(name, hash)) return;
  const rest = new URLSearchParams(hash.slice(at + 1));
  rest.delete(name);
  const query = rest.toString();
  window.history.replaceState(window.history.state, "", `${hash.slice(0, at)}${query ? `?${query}` : ""}`);
}

// Where the person last was in their mail (folder, thread, message, open
// draft), kept in this browser for them; forgotten when they sign out.

export type Place = { folder: string; thread: string; selected: string; draft: string };

const placeKey = (userId?: string) => `hiringplug.outlook.place:${userId ?? ""}`;

export function loadPlace(userId?: string): Place | null {
  try {
    const v = JSON.parse(localStorage.getItem(placeKey(userId)) ?? "null") as Partial<Place> | null;
    if (!v || typeof v !== "object") return null;
    const text = (x: unknown) => (typeof x === "string" ? x : "");
    return { folder: text(v.folder), thread: text(v.thread), selected: text(v.selected), draft: text(v.draft) };
  } catch { return null; }
}

export function savePlace(userId: string | undefined, place: Place) {
  try { localStorage.setItem(placeKey(userId), JSON.stringify(place)); } catch { /* private window: not kept */ }
}

/** Signing out: the next person on this browser never opens their mail where this one was. */
export function forgetPlace(userId: string) {
  try { localStorage.removeItem(placeKey(userId)); } catch { /* private window */ }
}

// Remember this browser (two-step sign-in): after the authenticator code, the
// server can give this browser a token that skips the code at its next
// sign-ins until it expires. The tokens are kept in this browser (not only
// this tab), several when several people sign in here; each sign-in sends
// them all and the server uses only the signing-in person's own.

const KEY = "hiringplug.rememberedDevices";
const MAX = 10; // as many as a sign-in may send

export type DeviceToken = { id: string; token: string; expiresAt: string };

function read(now: number): DeviceToken[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((d): d is DeviceToken => typeof d === "object" && d !== null
      && typeof (d as DeviceToken).id === "string" && typeof (d as DeviceToken).token === "string"
      && typeof (d as DeviceToken).expiresAt === "string" && Date.parse((d as DeviceToken).expiresAt) > now);
  } catch {
    return [];
  }
}

function write(list: DeviceToken[]): void {
  try {
    if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
    else localStorage.removeItem(KEY);
  } catch { /* storage off: the code is asked each time */ }
}

/** The tokens to send with a sign-in (none expired). */
export function deviceTokens(now = Date.now()): string[] {
  return read(now).map((d) => d.token);
}

/** The ids of the browsers remembered here (to mark "this browser"). */
export function deviceIds(now = Date.now()): string[] {
  return read(now).map((d) => d.id);
}

/** Keeps a token the server just gave (newest first, at most 10). */
export function keepDeviceToken(d: DeviceToken, now = Date.now()): void {
  write([d, ...read(now).filter((x) => x.id !== d.id)].slice(0, MAX));
}

/** Drops the tokens of browsers forgotten in Your account (ids), or every one. */
export function dropDeviceTokens(ids?: string[]): void {
  write(ids ? read(Date.now()).filter((d) => !ids.includes(d.id)) : []);
}

/** What to call this browser in the list of remembered ones, e.g. "Chrome on Windows". */
export function deviceLabel(ua: string): string {
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? "Edge"
    : /OPR\/|Opera/.test(ua) ? "Opera"
      : /Firefox\/|FxiOS\//.test(ua) ? "Firefox"
        : /Chrome\/|CriOS\//.test(ua) ? "Chrome"
          : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /iPhone/.test(ua) ? "iPhone"
    : /iPad/.test(ua) ? "iPad"
      : /Android/.test(ua) ? "Android"
        : /Windows/.test(ua) ? "Windows"
          : /Mac OS X|Macintosh/.test(ua) ? "Mac"
            : /CrOS/.test(ua) ? "Chromebook"
              : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

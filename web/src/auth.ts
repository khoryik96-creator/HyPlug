// The sign-in token, kept for this browser tab only (closing it signs out).
const KEY = "hiringplug.token";

export function getToken(): string | null {
  return sessionStorage.getItem(KEY);
}

export function setToken(token: string): void {
  sessionStorage.setItem(KEY, token.trim());
}

export function clearToken(): void {
  sessionStorage.removeItem(KEY);
}

/** What a sign-in token says of itself (unchecked: the server checks it). */
export type TokenClaims = { tid: string; sub: string; jti: string; exp: number | null };

/** The token's claims; null when it cannot be read. */
export function tokenClaims(token: string | null | undefined): TokenClaims | null {
  const payload = token?.split(".")[1];
  if (!payload) return null;
  try {
    const c = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    return { tid: text(c.tid), sub: text(c.sub), jti: text(c.jti), exp: typeof c.exp === "number" ? c.exp * 1000 : null };
  } catch {
    return null;
  }
}

/** Who a token signs in ("tenant:user"); null when it cannot be read. */
export function signedInAs(token: string | null | undefined): string | null {
  const c = tokenClaims(token);
  return c && c.sub ? `${c.tid}:${c.sub}` : null;
}

/** Whether two tokens sign in the same person: a renewal (a new token
 * string) is the same sign-in; signing in as someone else is not. */
export function sameSignIn(a: string | null | undefined, b: string | null | undefined): boolean {
  const who = signedInAs(a);
  return who !== null && who === signedInAs(b);
}

/** Whether this tab is now signed in as someone else than with token (a
 * renewal of the same sign-in is no change). */
export function signInChangedSince(token: string | null): boolean {
  const now = getToken();
  return now !== token && !sameSignIn(now, token);
}

/** The invitation, password reset or Microsoft reconnect link in the address (#/invite/<token>, #/reset/<token>, #/reconnect/<token>), if any. */
export function authLinkRoute(hash: string): { kind: "invite" | "reset" | "reconnect"; token: string } | null {
  const m = /^#\/(invite|reset|reconnect)\/([0-9a-f]{64})$/.exec(hash);
  const [, kind, token] = m ?? [];
  return kind && token ? { kind: kind as "invite" | "reset" | "reconnect", token } : null;
}

// A new browser tab of HyPlug (a record's tab dragged out, a link opened
// in a new tab) takes the sign-in of a tab already signed in, asked over this
// website's own channel (no other website can hear it); with none open, it
// asks to sign in as before. Closing every tab still signs out. The tabs of
// one sign-in share it from then on: a renewal in one renews every one, and
// signing out in one signs every one out.
const CHANNEL = "hiringplug.session";
type Message =
  | { kind: "ask" }
  | { kind: "token"; token: string }
  | { kind: "renewed"; token: string }
  | { kind: "signed-out"; session: string };

const channelOpen = () => typeof BroadcastChannel === "function";

/** The same session as this tab's (its token's ID, for the same person). */
function sameSession(token: string | null, other: string): boolean {
  const mine = tokenClaims(token);
  const theirs = tokenClaims(other);
  return !!mine && !!theirs && mine.jti !== "" && mine.jti === theirs.jti && mine.tid === theirs.tid && mine.sub === theirs.sub;
}

/** Answers other new tabs while this one is signed in, takes the renewals of
 * its session from other tabs, and calls onSignedOut when another tab signs
 * the session out. Returns the stop. */
export function shareSignIn(onSignedOut: () => void = () => {}): () => void {
  if (!channelOpen()) return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<Message>) => {
    const token = getToken();
    const m = e.data;
    if (m.kind === "ask" && token) channel.postMessage({ kind: "token", token } satisfies Message);
    if (m.kind === "renewed" && typeof m.token === "string" && sameSession(token, m.token)
      && (tokenClaims(m.token)?.exp ?? 0) > (tokenClaims(token)?.exp ?? 0)) setToken(m.token);
    if (m.kind === "signed-out" && token && tokenClaims(token)?.jti === m.session && m.session !== "") onSignedOut();
  };
  return () => { channel.close(); };
}

function announce(m: Message) {
  if (!channelOpen()) return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(m);
  channel.close();
}

/** Takes a renewed token here and in every other tab of the same session. */
export function shareRenewal(token: string): void {
  setToken(token);
  announce({ kind: "renewed", token });
}

/** Tells the other tabs of this session that it was signed out. */
export function shareSignOut(token: string | null): void {
  const session = tokenClaims(token)?.jti;
  if (session) announce({ kind: "signed-out", session });
}

/** Asks the tabs already signed in for their sign-in: the newest token of
 * the one person who answers; null when none answers in time, or when tabs
 * signed in as different people answer (the new tab cannot tell whose it
 * should be: it asks to sign in). */
export function askSignIn(waitMs = 500): Promise<string | null> {
  if (!channelOpen()) return Promise.resolve(null);
  return new Promise((done) => {
    const channel = new BroadcastChannel(CHANNEL);
    const answers = new Map<string, string>(); // person: their newest token
    window.setTimeout(() => {
      channel.close();
      done(answers.size === 1 ? [...answers.values()][0] ?? null : null);
    }, waitMs);
    channel.onmessage = (e: MessageEvent<Message>) => {
      if (e.data.kind !== "token" || typeof e.data.token !== "string" || !e.data.token) return;
      const token = e.data.token;
      const who = signedInAs(token) ?? token;
      const had = answers.get(who);
      if (!had || (tokenClaims(token)?.exp ?? 0) > (tokenClaims(had)?.exp ?? 0)) answers.set(who, token);
    };
    channel.postMessage({ kind: "ask" } satisfies Message);
  });
}

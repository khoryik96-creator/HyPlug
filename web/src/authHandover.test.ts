import { afterEach, expect, it, vi } from "vitest";

import { askSignIn, clearToken, getToken, sameSignIn, setToken, shareSignIn, shareSignOut } from "./auth";

afterEach(() => { clearToken(); });

it("a new tab takes the sign-in of a tab already signed in, and none without one", async () => {
  expect(await askSignIn(100)).toBeNull(); // nobody signed in: sign in as before
  setToken("tok_signed_in");
  const stop = shareSignIn();
  try {
    expect(await askSignIn(500)).toBe("tok_signed_in");
    clearToken(); // that tab signed out: it no longer answers
    expect(getToken()).toBeNull();
    expect(await askSignIn(100)).toBeNull();
  } finally {
    stop();
  }
});

it("signs in nobody when tabs signed in as different people answer", async () => {
  setToken("tok_aina");
  const stop = shareSignIn();
  // Another tab of the browser, signed in as someone else.
  const other = new BroadcastChannel("hiringplug.session");
  other.onmessage = (e: MessageEvent<{ kind: string }>) => {
    if (e.data.kind === "ask") other.postMessage({ kind: "token", token: "tok_lim" });
  };
  try {
    expect(await askSignIn(300)).toBeNull(); // whose would it be? it asks to sign in
  } finally {
    stop();
    other.close();
  }
});

/** A token shaped like HyPlug's (unsigned: only the server checks signatures). */
const tokenOf = (sub: string, jti: string, exp: number) =>
  `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti, exp })).replace(/=+$/, "")}.s`;
const settle = () => new Promise((r) => setTimeout(r, 50));

it("takes the newest sign-in when several tabs of the same person answer", async () => {
  const older = tokenOf("usr_aina", "s1", 1_000);
  const renewed = tokenOf("usr_aina", "s1", 2_000);
  const tabs = [older, renewed].map((token) => {
    const tab = new BroadcastChannel("hiringplug.session");
    tab.onmessage = (e: MessageEvent<{ kind: string }>) => { if (e.data.kind === "ask") tab.postMessage({ kind: "token", token }); };
    return tab;
  });
  try {
    expect(await askSignIn(300)).toBe(renewed); // one person, not two different people
  } finally {
    tabs.forEach((t) => { t.close(); });
  }
});

it("a renewal in one tab renews every tab of the same session, and only those", async () => {
  const mine = tokenOf("usr_aina", "s1", 1_000);
  setToken(mine);
  const stop = shareSignIn();
  const other = new BroadcastChannel("hiringplug.session");
  try {
    other.postMessage({ kind: "renewed", token: tokenOf("usr_lim", "s1", 9_000) }); // someone else
    other.postMessage({ kind: "renewed", token: tokenOf("usr_aina", "s2", 9_000) }); // another sign-in of theirs
    await settle();
    expect(getToken()).toBe(mine);
    const renewed = tokenOf("usr_aina", "s1", 5_000);
    other.postMessage({ kind: "renewed", token: renewed });
    await settle();
    expect(getToken()).toBe(renewed);
    other.postMessage({ kind: "renewed", token: mine }); // an older one never replaces it
    await settle();
    expect(getToken()).toBe(renewed);
  } finally {
    stop();
    other.close();
  }
});

it("signing out in one tab signs out the other tabs of that session", async () => {
  setToken(tokenOf("usr_aina", "s1", 1_000));
  const signedOut = vi.fn();
  const stop = shareSignIn(signedOut);
  try {
    shareSignOut(tokenOf("usr_aina", "s2", 1_000)); // another session
    await settle();
    expect(signedOut).not.toHaveBeenCalled();
    shareSignOut(tokenOf("usr_aina", "s1", 1_000));
    await settle();
    expect(signedOut).toHaveBeenCalledOnce();
  } finally {
    stop();
  }
});

it("tells a renewal of the same person from a sign-in as someone else", () => {
  expect(sameSignIn(tokenOf("usr_aina", "s1", 1_000), tokenOf("usr_aina", "s1", 2_000))).toBe(true);
  expect(sameSignIn(tokenOf("usr_aina", "s1", 1_000), tokenOf("usr_lim", "s3", 2_000))).toBe(false);
  expect(sameSignIn(null, tokenOf("usr_aina", "s1", 2_000))).toBe(false);
  expect(sameSignIn("garbage", "garbage")).toBe(false);
});

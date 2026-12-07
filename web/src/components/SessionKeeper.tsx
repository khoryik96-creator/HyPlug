// Keeps a working person signed in, and warns an idle one before signing out.
// A browser nobody has used for an hour is signed out too (1.140.0), so a
// computer left unlocked does not stay in HyPlug; using any of its tabs counts
// for all of them. A sign-in lasts 12 hours. While someone is using the app it is renewed
// quietly in its last half hour (the same session, 12 hours from then, never
// past a day from signing in), and every tab of the session takes the renewed
// token. After they have been away, the last five minutes count down with
// "Stay signed in"; then this tab's sign-in has simply ended (nothing is
// signed out on the server: another tab may still be working). "Sign out"
// signs out every tab.
import { useEffect, useRef, useState } from "react";

import { api, ApiError, unwrap } from "../api/client";
import { getToken, shareRenewal, tokenClaims } from "../auth";

const MINUTE = 60_000;
/** Renewed quietly when this little is left, if they are working (the server renews in the last hour). */
export const RENEW_WITHIN = 30 * MINUTE;
/** Using the app within this long counts as working. */
export const ACTIVE_WITHIN = 10 * MINUTE;
/** The countdown before signing out. */
export const WARN_WITHIN = 5 * MINUTE;
/** A tab not used for this long is signed out (its last WARN_WITHIN counted down). */
export const IDLE_LIMIT = 60 * MINUTE;

/**
 * Work the window does not see (keys and clicks in an editor in a frame, such
 * as the Word-like editor) is told with this event, or it would count as idle.
 */
export const WORKING_EVENT = "hyplug:working";
export function stillWorking() { window.dispatchEvent(new Event(WORKING_EVENT)); }

/**
 * The last time any tab of this browser was used, shared through storage, so
 * a tab left in the background is not signed out (and its shared data, such
 * as the mail cache, cleared) while another tab is being worked in.
 */
export const LAST_ACTIVE_KEY = "hyplug:last-active";
const SHARE_EVERY = 5_000; // written at most this often, not at every key
function sharedLastActive(): number {
  try {
    const n = Number(window.localStorage.getItem(LAST_ACTIVE_KEY));
    return Number.isFinite(n) && n <= Date.now() ? n : 0; // a time ahead of the clock is ignored
  } catch {
    return 0;
  }
}
function shareLastActive(at: number) {
  try { window.localStorage.setItem(LAST_ACTIVE_KEY, String(at)); } catch { /* private mode: this tab alone */ }
}

/** When a sign-in token ends (ms), from its own claims; null when unreadable. */
export function tokenExpiry(token: string | null): number | null {
  return tokenClaims(token)?.exp ?? null;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(s / 60))}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * onSignOut: the person chose to sign out (every tab, and on the server).
 * onExpired: this tab's sign-in ended on its own (this tab only).
 */
export function SessionKeeper({ onSignOut, onExpired }: { onSignOut: () => void; onExpired: () => void }) {
  const lastActive = useRef(0); // set when the page starts watching
  const renewing = useRef(false);
  const lastTry = useRef(0); // a failed renewal is tried again a minute later, not every second
  const atLimit = useRef(false); // a day from signing in: no more renewals
  const [left, setLeft] = useState<number | null>(null);
  const [failed, setFailed] = useState<"" | "renew" | "limit">("");

  const renew = async () => {
    if (renewing.current || atLimit.current) return;
    renewing.current = true;
    lastTry.current = Date.now();
    try {
      const s = unwrap(await api.POST("/v1/auth/renew"));
      shareRenewal(s.token);
      setFailed("");
      const exp = tokenExpiry(s.token);
      setLeft(exp === null ? null : exp - Date.now());
    } catch (e) {
      if (e instanceof ApiError && e.code === "SESSION_NOT_RENEWABLE" && e.details.reason === "sign_in_again") {
        atLimit.current = true;
        setFailed("limit");
      } else setFailed("renew");
    } finally {
      renewing.current = false;
    }
  };

  const lastShared = useRef(0);
  const markActive = () => {
    const now = Date.now();
    lastActive.current = now;
    if (now - lastShared.current >= SHARE_EVERY) { lastShared.current = now; shareLastActive(now); }
  };

  useEffect(() => {
    const active = markActive;
    active(); // opening the page counts as using it
    const events = ["pointerdown", "keydown", "wheel", "touchstart", WORKING_EVENT] as const;
    for (const e of events) window.addEventListener(e, active, { passive: true });
    const tick = () => {
      // Read each time: another tab of this session may have renewed it.
      const exp = tokenExpiry(getToken());
      if (exp === null) { setLeft(null); return; }
      const remaining = exp - Date.now();
      lastActive.current = Math.max(lastActive.current, sharedLastActive()); // used in another tab
      const idleLeft = lastActive.current + IDLE_LIMIT - Date.now();
      if (remaining <= 0 || idleLeft <= 0) { onExpired(); return; }
      const working = Date.now() - lastActive.current < ACTIVE_WITHIN;
      if (remaining < RENEW_WITHIN && working && remaining > WARN_WITHIN && Date.now() - lastTry.current > MINUTE) void renew();
      setLeft(Math.min(remaining, idleLeft));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(timer);
      for (const e of events) window.removeEventListener(e, active);
    };
    // renew and the callbacks read only refs and stable setters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (left === null || left > WARN_WITHIN) return null;
  return (
    <div className="session-warning" role="alertdialog" aria-labelledby="session-warning-title" aria-describedby="session-warning-text">
      <strong id="session-warning-title">Still there?</strong>
      <span id="session-warning-text">You will be signed out in <b className="session-countdown">{mmss(left)}</b>.</span>
      {failed === "renew" && <span className="warning small">Could not renew: sign in again to carry on.</span>}
      {failed === "limit" && <span className="warning small">You have been signed in for a day: sign in again to carry on.</span>}
      <div className="row">
        {failed !== "limit" && <button type="button" className="primary" autoFocus onClick={() => {
          markActive(); // pressed with the keyboard counts too
          const remaining = (tokenExpiry(getToken()) ?? 0) - Date.now();
          if (remaining <= WARN_WITHIN) void renew(); else setLeft(null); // only idle: nothing to renew
        }}>Stay signed in</button>}
        <button type="button" className="link" onClick={onSignOut}>Sign out</button>
      </div>
    </div>
  );
}

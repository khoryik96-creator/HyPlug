// Record call's share window, every time (as from 1.66.0 to 1.165.x; from
// 1.166.0 a Call sound device chosen on the computer took its place without a
// word, and when that device carried nothing only the recruiter was
// recorded). The browser asks what to share, the call's tab first (WhatsApp
// Web, Google Meet or Teams on the web) with "Also share tab audio", or for a
// desktop app on Windows the entire screen with "Share system audio". Only the
// sound is recorded: a tab's picture is let go at once.

/** What Record call asks the browser for. */
export const SHARE_CALL: DisplayMediaStreamOptions & {
  preferCurrentTab: boolean; selfBrowserSurface: string; systemAudio: string; surfaceSwitching: string;
} = {
  video: { displaySurface: "browser", frameRate: { ideal: 1, max: 5 } }, // needed to share (tabs shown first); never recorded
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  // Chrome and Edge: other tabs, never HyPlug's own; the screen's sound offered; "Share this tab instead" while sharing.
  preferCurrentTab: false, selfBrowserSurface: "exclude", systemAudio: "include", surfaceSwitching: "include",
};

export const NOTHING_SHARED = "Nothing was shared: choose Record call again and pick the call (its tab, or the entire screen).";

export const NO_CALL_SOUND = "No call sound was shared. Start again and tick “Also share tab audio” (a call in a browser tab) "
  + "or “Share system audio” (the entire screen, on Windows). On a Mac, a desktop app’s sound cannot be shared: "
  + "open the call in the browser instead (Teams, Zoom or Google Meet on the web). Firefox cannot share a call’s sound: "
  + "use Chrome or Edge.";

export const NO_TAB_SOUND = "The tab was shared without its sound: choose Record call again, then tick “Also share tab audio”.";

export const NO_WINDOW_SOUND = "A window cannot share its sound: choose Record call again and pick the call’s tab with "
  + "“Also share tab audio” (or, on Windows, the entire screen with “Share system audio”).";

export const NO_SYSTEM_SOUND = "The screen was shared without its sound: choose Record call again, then tick “Share system audio” "
  + "(Windows). On a Mac a screen’s sound cannot be shared: open the call in the browser and share its tab.";

/** What was shared: "browser" (a tab), "window" or "monitor" (a screen); undefined when the browser does not say. */
export function sharedSurface(display: MediaStream): string | undefined {
  const picture = display.getTracks().find((t) => t.kind === "video");
  return typeof picture?.getSettings === "function" ? picture.getSettings().displaySurface : undefined;
}

/** Said at once when what was shared came without its sound (nothing is recorded then). */
export function noSoundShared(surface: string | undefined): string {
  switch (surface) {
    case "browser": return NO_TAB_SOUND;
    case "window": return NO_WINDOW_SOUND;
    case "monitor": return NO_SYSTEM_SOUND;
    case undefined:
    default: return NO_CALL_SOUND; // the browser did not say what was shared
  }
}

/** A shared tab's picture is not needed: let go at once, its sound going on. A screen's is kept (at one frame a
 *  second), as its sound may end with it on some computers. */
export function dropTabPicture(display: MediaStream, surface: string | undefined) {
  if (surface !== "browser") return;
  for (const t of display.getTracks()) if (t.kind === "video") t.stop();
}

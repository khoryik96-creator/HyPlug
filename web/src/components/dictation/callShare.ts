// Record call's share window, every time (as from 1.66.0 to 1.165.x; from
// 1.166.0 a Call sound device chosen on the computer took its place without a
// word, and when that device carried nothing only the recruiter was
// recorded). The browser asks what to share, the call's tab first (WhatsApp
// Web, Google Meet or Teams on the web) with "Also share tab audio", or for a
// desktop app on Windows the entire screen with "Share system audio". Only the
// sound is recorded, but the picture is kept until End (at one frame a
// second): in Chrome, a shared tab's sound goes silent once its picture is
// stopped (measured: the call would be recorded with only the recruiter).

/** What Record call asks the browser for. */
export const SHARE_CALL: DisplayMediaStreamOptions & {
  preferCurrentTab: boolean; selfBrowserSurface: string; systemAudio: string; surfaceSwitching: string;
} = {
  // Needed to share (tabs shown first); never recorded, but kept until End: a tab's sound stops with it.
  video: { displaySurface: "browser", frameRate: { ideal: 1, max: 5 } },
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

export const CANNOT_MIX = "The call’s sound could not be recorded on this computer: choose Record call again (or reload the page first).";

/** Chrome and Edge share a tab's or the screen's sound; Firefox and Safari never do. */
const sharesSound = () => /Chrome\/|Edg\//.test(navigator.userAgent);

/** Said at once when what was shared came without its sound (nothing is recorded then). */
export function noSoundShared(surface: string | undefined): string {
  if (!sharesSound()) return NO_CALL_SOUND; // it says to use Chrome or Edge
  switch (surface) {
    case "browser": return NO_TAB_SOUND;
    case "window": return NO_WINDOW_SOUND;
    case "monitor": return NO_SYSTEM_SOUND;
    case undefined:
    default: return NO_CALL_SOUND; // the browser did not say what was shared
  }
}

/** "Stop sharing" pressed while the microphone was being asked for: the call's sound has ended already. */
export const shareStopped = (display: MediaStream) => display.getAudioTracks().every((t) => t.readyState === "ended");

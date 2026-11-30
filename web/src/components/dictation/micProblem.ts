// Why the microphone could not be used, said plainly, from the browser's
// error: none found, the computer blocking the browser, another app holding
// it, the server's security settings turning it off for the site, or this
// site blocked in the browser (which only the person can undo: a site may not
// ask again once blocked, so HyPlug notices when it is allowed).

/** The site is blocked in this browser's settings. */
export const MIC_BLOCKED = "The microphone is blocked for this site: click the icon left of the address and set Microphone to Allow.";

/** The server's security settings (a Permissions-Policy header) turn the mic off for the site, whatever the browser allows. */
export const MIC_OFF_BY_SERVER = "The server blocks the microphone: update HyPlug, or ask whoever runs it.";

type Policy = { allowsFeature: (feature: string) => boolean };
type Page = Document & { permissionsPolicy?: Policy; featurePolicy?: Policy };

/** Whether the page's own policy lets it use the mic (a browser that cannot say: yes). */
export function siteAllowsMic(page: Page | undefined = typeof document === "undefined" ? undefined : document): boolean {
  const policy = page?.permissionsPolicy ?? page?.featurePolicy;
  return policy ? policy.allowsFeature("microphone") : true;
}

// The browser's error is a DOMException: read as a plain object (it is not an Error everywhere).
const field = (err: unknown, key: "name" | "message"): string =>
  typeof err === "object" && err !== null && key in err ? String((err as Record<string, unknown>)[key]) : "";

export function micProblem(err: unknown, userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
  switch (field(err, "name")) {
    case "NotFoundError":
    case "OverconstrainedError":
      // A laptop's own mic can be switched off in the computer (or by its mic key).
      return "No microphone was found: the laptop’s own may be switched off (Windows: Settings › System › Sound › Input; or the mic key), or plug one in.";
    case "NotReadableError":
    case "AbortError":
      return "The microphone could not start: another app may be using it. Close it, then try again.";
    case "SecurityError":
      return "The microphone works only on a secure (https) page.";
    default:
  }
  // Refused by the page's own policy: the browser's site setting cannot change that.
  if (!siteAllowsMic()) return MIC_OFF_BY_SERVER;
  const message = field(err, "message");
  // Chrome and Edge: the question was closed unanswered; the next press asks again.
  if (/dismissed/i.test(message)) return "The microphone was not allowed: press the mic again and choose Allow.";
  // Chrome and Edge: "Permission denied by system" when the computer blocks the browser.
  if (/system/i.test(message)) {
    return /Macintosh|Mac OS X/.test(userAgent)
      ? "Your Mac is blocking the microphone: System Settings › Privacy & Security › Microphone, turn on your browser, then reopen it."
      : "Windows is blocking the microphone: Settings › Privacy & security › Microphone, allow desktop apps, then restart the browser.";
  }
  return MIC_BLOCKED;
}

/** Calls onAllowed once the microphone is no longer blocked for this site; returns the stop. */
export function whenMicAllowed(onAllowed: () => void): () => void {
  let status: PermissionStatus | null = null;
  let stopped = false;
  const check = () => { if (status && status.state !== "denied") onAllowed(); };
  const permissions = typeof navigator === "undefined" ? undefined : (navigator as Partial<Navigator>).permissions;
  if (permissions) {
    permissions.query({ name: "microphone" }).then((s) => {
      if (stopped) return;
      status = s;
      s.addEventListener("change", check);
    }).catch(() => undefined); // a browser that cannot say: the person presses the mic again
  }
  return () => { stopped = true; status?.removeEventListener("change", check); };
}

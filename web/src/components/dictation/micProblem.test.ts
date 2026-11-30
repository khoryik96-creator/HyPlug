import { afterEach, describe, expect, it, vi } from "vitest";

import { fakeMicPermission } from "../../test-utils";
import { MIC_BLOCKED, MIC_OFF_BY_SERVER, micProblem, siteAllowsMic, whenMicAllowed } from "./micProblem";

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const refused = (name: string, message = "") => new DOMException(message, name);

afterEach(() => {
  Reflect.deleteProperty(navigator, "permissions");
  Reflect.deleteProperty(document, "featurePolicy");
});

/** The page's policy, as the server's security headers set it. */
const policy = (allows: boolean) => {
  Object.defineProperty(document, "featurePolicy", { configurable: true, value: { allowsFeature: (f: string) => f !== "microphone" || allows } });
};

describe("why the microphone could not be used", () => {
  it("says no microphone was found, and that a laptop's own may be switched off", () => {
    expect(micProblem(refused("NotFoundError"), WINDOWS)).toMatch(/^No microphone was found: the laptop’s own may be switched off/);
    expect(micProblem(refused("OverconstrainedError"), WINDOWS)).toMatch(/^No microphone was found/);
  });

  it("says when the computer blocks the browser, with the steps for Windows or a Mac", () => {
    expect(micProblem(refused("NotAllowedError", "Permission denied by system"), WINDOWS))
      .toMatch(/^Windows is blocking the microphone: Settings › Privacy & security › Microphone/);
    expect(micProblem(refused("NotAllowedError", "Permission denied by system"), MAC))
      .toMatch(/^Your Mac is blocking the microphone: System Settings › Privacy & Security › Microphone/);
  });

  it("says when another app holds it, or the page is not secure", () => {
    expect(micProblem(refused("NotReadableError", "Could not start audio source"), WINDOWS)).toMatch(/another app may be using it/);
    expect(micProblem(refused("AbortError"), WINDOWS)).toMatch(/could not start/);
    expect(micProblem(refused("SecurityError"), WINDOWS)).toMatch(/secure \(https\)/);
  });

  it("says to press again when the browser's question was closed unanswered (it asks again)", () => {
    expect(micProblem(refused("NotAllowedError", "Permission dismissed"), WINDOWS)).toBe("The microphone was not allowed: press the mic again and choose Allow.");
  });

  it("says it is blocked for this site, with where to allow it, when the person or the site setting refused", () => {
    expect(micProblem(refused("NotAllowedError", "Permission denied"), WINDOWS)).toBe(MIC_BLOCKED);
    expect(MIC_BLOCKED).toMatch(/click the icon left of the address and set Microphone to Allow/);
    expect(micProblem("odd", WINDOWS)).toBe(MIC_BLOCKED);
    policy(true);
    expect(micProblem(refused("NotAllowedError", "Permission denied"), WINDOWS)).toBe(MIC_BLOCKED);
  });

  it("says the server turns it off, not the browser, when the site's own security settings forbid it", () => {
    policy(false);
    expect(siteAllowsMic()).toBe(false);
    expect(micProblem(refused("NotAllowedError", "Permission denied"), WINDOWS)).toBe(MIC_OFF_BY_SERVER);
    expect(MIC_OFF_BY_SERVER).not.toMatch(/icon left of the address/);
  });
});

describe("noticing the microphone is allowed again", () => {
  it("tells once the person allows it, and not after it is stopped", async () => {
    const mic = fakeMicPermission("denied");
    const allowed = vi.fn();
    const stop = whenMicAllowed(allowed);
    await vi.waitFor(() => { expect(mic.query).toHaveBeenCalledWith({ name: "microphone" }); });
    await new Promise((r) => setTimeout(r, 0)); // its answer is in
    mic.set("denied"); // still blocked
    expect(allowed).not.toHaveBeenCalled();
    mic.set("granted");
    expect(allowed).toHaveBeenCalledTimes(1);
    stop();
    mic.set("prompt");
    expect(allowed).toHaveBeenCalledTimes(1);
  });

  it("does nothing in a browser that cannot say", () => {
    expect(() => { whenMicAllowed(vi.fn())(); }).not.toThrow();
  });
});

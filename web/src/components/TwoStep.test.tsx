import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, type Schemas } from "../api/client";
import { getToken } from "../auth";
import { deviceTokens } from "../rememberedDevices";
import { invalidField, ok, renderWithClient, sentBody } from "../test-utils";
import { MyTwoStep, nextStepOf, RequireTwoStep, TwoStepAtSignIn } from "./TwoStep";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

const fill = (label: string, value: string) => { fireEvent.change(screen.getByLabelText(label), { target: { value } }); };
const setup = { secret: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", uri: "otpauth://totp/HyPlug%20%28Contoh%29:siti@contoh.my?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=HyPlug" };
const session = { token: "tok_9", expiresAt: "2026-11-23T00:00:00Z" };

describe("two-step sign-in", () => {
  const err = (code: Schemas["ErrorCode"], details: Record<string, unknown>) => new ApiError({ error: { code, message: "x", requestId: "r", details } });

  it("reads the next step from a sign-in error", () => {
    expect(nextStepOf(err("TWO_STEP_REQUIRED", { challenge: "c1", rememberMaxDays: 60 }))).toEqual({ kind: "code", challenge: "c1", rememberMaxDays: 60 });
    expect(nextStepOf(err("TWO_STEP_SETUP_REQUIRED", { challenge: "c2" }))).toEqual({ kind: "setup", challenge: "c2", rememberMaxDays: 0 });
    expect(nextStepOf(err("UNAUTHENTICATED", {}))).toBeNull();
    expect(nextStepOf(err("TWO_STEP_REQUIRED", {}))).toBeNull();
  });

  it("signs in with the code from the app", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(session));
    const onSignedIn = vi.fn();
    renderWithClient(<TwoStepAtSignIn next={{ kind: "code", challenge: "c1", rememberMaxDays: 90 }} onSignedIn={onSignedIn} onCancel={vi.fn()} />);
    fill("Code from the app, or a recovery code", "287082");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => { expect(onSignedIn).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ challenge: "c1", code: "287082" });
    expect(getToken()).toBe("tok_9");
    expect(deviceTokens()).toEqual([]);
  });

  it("remembers this browser for the days chosen, up to the company's limit", async () => {
    const device = { id: "rdev_01m95akvdbyjeah75a985wvbpr", token: "dev-token", expiresAt: "2099-01-05T00:00:00Z" };
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({ ...session, rememberedDevice: device }));
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
    const onSignedIn = vi.fn();
    renderWithClient(<TwoStepAtSignIn next={{ kind: "code", challenge: "c1", rememberMaxDays: 60 }} onSignedIn={onSignedIn} onCancel={vi.fn()} />);
    const choice = screen.getByLabelText<HTMLSelectElement>(/Remember this browser/);
    expect([...choice.options].map((o) => o.textContent)).toEqual(["No, ask for the code every time", "For 30 days", "For 60 days"]);
    fireEvent.change(choice, { target: { value: "60" } });
    fill("Code from the app, or a recovery code", "287082");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => { expect(onSignedIn).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ challenge: "c1", code: "287082", rememberDays: 60, deviceLabel: "Chrome on Windows" });
    expect(deviceTokens()).toEqual(["dev-token"]);
  });

  it("says why a remember choice is refused (the owner lowered the limit meanwhile)", async () => {
    vi.spyOn(api, "POST").mockResolvedValue(invalidField("rememberDays", "your company lets a browser be remembered for at most 30 days"));
    const onSignedIn = vi.fn();
    renderWithClient(<TwoStepAtSignIn next={{ kind: "code", challenge: "c1", rememberMaxDays: 90 }} onSignedIn={onSignedIn} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/Remember this browser/), { target: { value: "90" } });
    fill("Code from the app, or a recovery code", "287082");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Remember this browser: your company lets a browser be remembered for at most 30 days")).toBeTruthy();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it("offers no remembering when the company does not allow it", () => {
    renderWithClient(<TwoStepAtSignIn next={{ kind: "code", challenge: "c1", rememberMaxDays: 0 }} onSignedIn={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByLabelText(/Remember this browser/)).toBeNull();
  });

  it("sets the app up when the company requires it, showing recovery codes before going on", async () => {
    const post = vi.spyOn(api, "POST")
      .mockResolvedValueOnce(ok(setup))
      .mockResolvedValueOnce(ok({ session, recoveryCodes: ["abcde-fghjk", "mnpqr-stuvw"] }));
    const onSignedIn = vi.fn();
    renderWithClient(<TwoStepAtSignIn next={{ kind: "setup", challenge: "c2", rememberMaxDays: 90 }} onSignedIn={onSignedIn} onCancel={vi.fn()} />);
    expect(await screen.findByRole("img", { name: "QR code for your authenticator app" })).toBeTruthy();
    expect(screen.getByText("GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ")).toBeTruthy();
    expect(sentBody(post)).toEqual({ challenge: "c2" });
    fill("Code from the app", "287082");
    fireEvent.click(screen.getByRole("button", { name: "Turn on and sign in" }));
    expect(await screen.findByText("abcde-fghjk")).toBeTruthy();
    expect(sentBody(post, 1)).toEqual({ challenge: "c2", code: "287082" });
    expect(onSignedIn).not.toHaveBeenCalled();
    expect(getToken()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onSignedIn).toHaveBeenCalled();
    expect(getToken()).toBe("tok_9");
  });
});

describe("your two-step sign-in", () => {
  it("sets it up from Your account", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: false, recoveryCodesLeft: 0, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    const post = vi.spyOn(api, "POST")
      .mockResolvedValueOnce(ok(setup))
      .mockResolvedValueOnce(ok({ recoveryCodes: ["abcde-fghjk"] }));
    renderWithClient(<MyTwoStep />);
    fireEvent.click(await screen.findByRole("button", { name: "Set up" }));
    expect(await screen.findByRole("img", { name: "QR code for your authenticator app" })).toBeTruthy();
    fill("Code from the app", "123456");
    fireEvent.click(screen.getByRole("button", { name: "Turn on" }));
    expect(await screen.findByText("abcde-fghjk")).toBeTruthy();
    expect(sentBody(post, 1)).toEqual({ code: "123456" });
  });

  it("turns it off with the password, unless the company requires it", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 1, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<MyTwoStep />);
    expect(await screen.findByText(/1 recovery code left/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    fill("Your password", "purple-gecko-41");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ password: "purple-gecko-41" });
  });

  it("turns it off with the app's code for someone without a password", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 3, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok({}));
    renderWithClient(<MyTwoStep hasPassword={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Turn off" }));
    expect(screen.queryByLabelText("Your password")).toBeNull();
    fill("Code from the app", "287082");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => { expect(post).toHaveBeenCalled(); });
    expect(sentBody(post)).toEqual({ code: "287082" });
  });

  it("speaks of Microsoft, not a stolen password, to someone without a password", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: false, enabledAt: null, recoveryCodesLeft: 0, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    renderWithClient(<MyTwoStep hasPassword={false} />);
    const off = await screen.findByText(/You sign in with Microsoft/);
    expect(off.textContent).toContain("HyPlug's code is not asked then");
    expect(screen.queryByText(/stolen password/)).toBeNull();
    cleanup();
    get.mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 4, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    renderWithClient(<MyTwoStep hasPassword={false} />);
    const on = await screen.findByText(/You sign in with Microsoft/);
    expect(on.textContent).toContain("asked only if you ever sign in with a password");
    expect(on.textContent).toContain("4 recovery codes left");
    expect(screen.queryByText(/after your password/)).toBeNull();
    cleanup();
    get.mockResolvedValue(ok({ enabled: false, enabledAt: null, recoveryCodesLeft: 0, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    renderWithClient(<MyTwoStep />);
    expect(await screen.findByText(/a stolen password alone cannot sign in as you/)).toBeTruthy();
  });

  it("has no Turn off while the company requires it", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 10, required: true, requiredForAdmins: false, requiredOfYou: true, rememberMaxDays: 90, devices: [] }));
    renderWithClient(<MyTwoStep />);
    expect(await screen.findByText(/Your company requires it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  });

  it("says when the company requires it of owners and admins, with no Turn off", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 10, required: false, requiredForAdmins: true, requiredOfYou: true, rememberMaxDays: 90, devices: [] }));
    renderWithClient(<MyTwoStep />);
    expect(await screen.findByText(/Your company requires it of owners and admins/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn off" })).toBeNull();
  });

  it("lets an owner require it of owners and admins only, or of everyone", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 10, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices: [] }));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ required: false, requiredForAdmins: true }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithClient(<RequireTwoStep />);
    fireEvent.click(await screen.findByLabelText("Require it of owners and admins"));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ required: false, requiredForAdmins: true });
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("of owners and admins?"));
    fireEvent.click(screen.getByLabelText("Require it of everyone"));
    await waitFor(() => { expect(put).toHaveBeenCalledTimes(2); });
    expect(sentBody(put, 1)).toEqual({ required: true, requiredForAdmins: false });
  });

  it("lists the browsers remembered for you, marks this one, and forgets one", async () => {
    localStorage.setItem("hiringplug.rememberedDevices", JSON.stringify([{ id: "rdev_01m95akvdbyjeah75a985wvbpr", token: "dev-token", expiresAt: "2099-01-05T00:00:00Z" }]));
    const devices = [
      { id: "rdev_01m95akvdbyjeah75a985wvbpr", label: "Chrome on Windows", createdAt: "2026-12-01T03:00:00Z", expiresAt: "2027-03-01T12:00:00Z", lastUsedAt: null },
      { id: "rdev_01m95akvdbyjeah75a985wvbps", label: "Safari on iPhone", createdAt: "2026-11-20T03:00:00Z", expiresAt: "2026-12-20T03:00:00Z", lastUsedAt: "2026-12-02T03:00:00Z" },
    ];
    vi.spyOn(api, "GET").mockResolvedValue(ok({ enabled: true, enabledAt: "2026-11-20T00:00:00Z", recoveryCodesLeft: 10, required: false, requiredForAdmins: false, requiredOfYou: false, rememberMaxDays: 90, devices }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) });
    renderWithClient(<MyTwoStep />);
    expect(await screen.findByText("Remembered browsers")).toBeTruthy();
    expect(screen.getByText("Chrome on Windows").parentElement?.textContent).toContain("This browser");
    expect(screen.getByText("Safari on iPhone").parentElement?.textContent).not.toContain("This browser");
    const until = new Date("2027-03-01T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); // in this machine's zone
    expect(screen.getByText(new RegExp(`until ${until}`))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Forget Chrome on Windows" }));
    await waitFor(() => { expect(del).toHaveBeenCalled(); });
    expect(del.mock.calls[0]?.[0]).toBe("/v1/me/two-step/devices/{deviceId}");
    await waitFor(() => { expect(deviceTokens()).toEqual([]); });
  });
});

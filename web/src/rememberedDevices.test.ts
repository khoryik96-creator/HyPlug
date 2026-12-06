import { afterEach, describe, expect, it } from "vitest";

import { deviceIds, deviceLabel, deviceTokens, dropDeviceTokens, keepDeviceToken } from "./rememberedDevices";

afterEach(() => { localStorage.clear(); });

const at = (iso: string) => Date.parse(iso);

describe("remembered browsers", () => {
  it("keeps the tokens the server gave, newest first, at most 10, none expired", () => {
    keepDeviceToken({ id: "rdev_a", token: "ta", expiresAt: "2027-01-01T00:00:00Z" }, at("2026-12-06T00:00:00Z"));
    keepDeviceToken({ id: "rdev_b", token: "tb", expiresAt: "2026-12-10T00:00:00Z" }, at("2026-12-06T00:00:00Z"));
    expect(deviceTokens(at("2026-12-06T00:00:00Z"))).toEqual(["tb", "ta"]);
    expect(deviceTokens(at("2026-12-11T00:00:00Z"))).toEqual(["ta"]);
    for (let i = 0; i < 12; i++) keepDeviceToken({ id: `rdev_${String(i)}`, token: `t${String(i)}`, expiresAt: "2027-01-01T00:00:00Z" }, at("2026-12-06T00:00:00Z"));
    const tokens = deviceTokens(at("2026-12-06T00:00:00Z"));
    expect(tokens).toHaveLength(10);
    expect(tokens[0]).toBe("t11");
  });

  it("drops forgotten ones, and survives storage that holds something else", () => {
    keepDeviceToken({ id: "rdev_a", token: "ta", expiresAt: "2099-01-01T00:00:00Z" });
    keepDeviceToken({ id: "rdev_b", token: "tb", expiresAt: "2099-01-01T00:00:00Z" });
    dropDeviceTokens(["rdev_a"]);
    expect(deviceIds()).toEqual(["rdev_b"]);
    dropDeviceTokens();
    expect(localStorage.getItem("hiringplug.rememberedDevices")).toBeNull();
    localStorage.setItem("hiringplug.rememberedDevices", "{not json");
    expect(deviceTokens()).toEqual([]);
    localStorage.setItem("hiringplug.rememberedDevices", JSON.stringify([{ id: 1 }, "x"]));
    expect(deviceTokens()).toEqual([]);
  });

  it("names the browser and its system", () => {
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe("Chrome on Windows");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).toBe("Edge on Windows");
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15")).toBe("Safari on Mac");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox on Linux");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceLabel("")).toBe("A browser");
  });
});

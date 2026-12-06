import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { deviceTokens, keepDeviceToken } from "../rememberedDevices";
import { RememberedBrowsers, RememberLimit } from "./RememberedBrowsers";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const key = ["me", "two-step"] as const;

describe("the longest a browser may be remembered (owners)", () => {
  it("saves a shorter limit", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ maxDays: 30 }));
    renderWithClient(<RememberLimit value={90} statusKey={key} />);
    const limit = screen.getByLabelText<HTMLSelectElement>(/Remember a browser after the code for at most/);
    expect(limit.value).toBe("90");
    fireEvent.change(limit, { target: { value: "30" } });
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ maxDays: 30 });
  });

  it("asks before never remembering (it forgets every browser remembered)", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ maxDays: 0 }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    renderWithClient(<RememberLimit value={90} statusKey={key} />);
    const limit = screen.getByLabelText(/Remember a browser after the code for at most/);
    fireEvent.change(limit, { target: { value: "0" } });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(put).not.toHaveBeenCalled();
    fireEvent.change(limit, { target: { value: "0" } });
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(sentBody(put)).toEqual({ maxDays: 0 });
  });
});

describe("remembered browsers (Your account)", () => {
  it("forgets all of yours, keeping the tokens of others who sign in on this browser", async () => {
    keepDeviceToken({ id: "rdev_01m95akvdbyjeah75a985wvbpr", token: "mine", expiresAt: "2099-01-05T00:00:00Z" });
    keepDeviceToken({ id: "rdev_01m95akvdbyjeah75a985wvbpz", token: "a-colleague's", expiresAt: "2099-01-05T00:00:00Z" });
    const devices = [
      { id: "rdev_01m95akvdbyjeah75a985wvbpr", label: "Chrome on Windows", createdAt: "2026-12-01T12:00:00Z", expiresAt: "2027-03-01T12:00:00Z", lastUsedAt: null },
      { id: "rdev_01m95akvdbyjeah75a985wvbps", label: "Safari on iPhone", createdAt: "2026-11-20T12:00:00Z", expiresAt: "2026-12-20T12:00:00Z", lastUsedAt: null },
    ];
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ data: undefined, error: undefined, response: new Response(null, { status: 204 }) } as never);
    renderWithClient(<RememberedBrowsers devices={devices} statusKey={key} />);
    fireEvent.click(screen.getByRole("button", { name: "Forget all" }));
    await waitFor(() => { expect(del).toHaveBeenCalled(); });
    expect(del.mock.calls[0]?.[0]).toBe("/v1/me/two-step/devices");
    await waitFor(() => { expect(deviceTokens()).toEqual(["a-colleague's"]); });
  });
});

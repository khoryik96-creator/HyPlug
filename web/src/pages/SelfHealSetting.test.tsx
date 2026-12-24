import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, sentBody } from "../test-utils";
import { SelfHealSetting } from "./SelfHealSetting";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const setting = (more: Partial<Schemas["CompanionSelfHeal"]> = {}): Schemas["CompanionSelfHeal"] =>
  ({ mode: "trial", version: 3, aiReady: true, trialCapable: true, ...more });
const chosen = () => screen.getAllByRole<HTMLInputElement>("radio").find((r) => r.checked)?.value;

describe("When LinkedIn changes a page", () => {
  it("shows the choice, and saves another with the version it was read at", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(setting()));
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(setting({ mode: "suggest", version: 4 })));
    renderWithClient(<SelfHealSetting />);
    expect(await screen.findByRole("radio", { name: /Try a fix by itself/ })).toBeTruthy();
    expect(chosen()).toBe("trial");
    expect(screen.getByText(/counts as LinkedIn fixes in AI usage, 3 a day at most/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Only suggest a fix for me to apply/ }));
    await waitFor(() => { expect(chosen()).toBe("suggest"); });
    expect(sentBody(put)).toEqual({ mode: "suggest", version: 3 });
  });

  it("reads the choice again when someone else changed it", async () => {
    const get = vi.spyOn(api, "GET").mockResolvedValueOnce(ok(setting())).mockResolvedValue(ok(setting({ mode: "off", version: 4 })));
    vi.spyOn(api, "PUT").mockResolvedValue(failure("COMPANION_SELF_HEAL_CHANGED", "Someone else changed this setting. Look at it again, then choose.", undefined, 409));
    renderWithClient(<SelfHealSetting />);
    fireEvent.click(await screen.findByRole("radio", { name: /Only suggest/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Someone else changed this setting");
    await waitFor(() => { expect(chosen()).toBe("off"); });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("says what is missing: an AI provider, or a companion that can try a fix", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok(setting({ aiReady: false, trialCapable: false })));
    renderWithClient(<SelfHealSetting />);
    expect((await screen.findByRole("link", { name: "Settings › AI provider" })).getAttribute("href")).toBe("#/ai-provider");
    expect(screen.getByText(/companions from version 1\.26\.0/)).toBeTruthy();
  });
});

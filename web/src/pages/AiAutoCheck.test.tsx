import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ok, renderWithClient, sentBody } from "../test-utils";
import { AiProvider } from "./AiProvider";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const providers = { active: "server", serverAvailable: true, keysSupported: true, providers: [] };
const auto = (over: Record<string, unknown> = {}) => ({ enabled: true, dailyPairs: 200, checkedToday: 37, aiOn: true, version: 0, updatedAt: null, ...over });
const answers = (check: object) => vi.spyOn(api, "GET").mockImplementation(((path: string) =>
  Promise.resolve(ok(path === "/v1/matches/auto-check" ? check : providers))) as never);

describe("Checking new CVs with the AI (1.249.0)", () => {
  it("is on by default with 200 a day, and saves a change with the version loaded", async () => {
    answers(auto());
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(auto({ enabled: false, dailyPairs: 50, version: 1 })));
    renderWithClient(<AiProvider permissions={["aiproviders:manage", "matching:manage"]} />);
    const box = await screen.findByRole("checkbox", { name: "Check new CVs against open jobs with the AI" });
    expect(box).toHaveProperty("checked", true);
    expect(screen.getByLabelText<HTMLInputElement>("Most checks a day").value).toBe("200");
    expect(screen.getByText("37 checked in the last 24 hours")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" }), "nothing changed yet").toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Most checks a day"), { target: { value: "50" } });
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => { expect(put).toHaveBeenCalled(); });
    expect(put.mock.calls[0]?.[0]).toBe("/v1/matches/auto-check");
    expect(sentBody(put)).toEqual({ enabled: false, dailyPairs: 50, version: 0 });
    await waitFor(() => { expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true); });
  });

  it("says nothing is checked without an AI provider, and is not shown to those who may not manage matching", async () => {
    answers(auto({ aiOn: false }));
    renderWithClient(<AiProvider permissions={["aiproviders:manage", "matching:manage"]} />);
    expect(await screen.findByText("Nothing is checked until an AI provider is in use.")).toBeTruthy();
    cleanup();
    vi.restoreAllMocks();
    const get = answers(auto());
    renderWithClient(<AiProvider permissions={["aiproviders:manage"]} />);
    expect(await screen.findByRole("region", { name: "In use" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Checking new CVs" })).toBeNull();
    expect(get.mock.calls.map((c) => c[0])).not.toContain("/v1/matches/auto-check");
  });
});

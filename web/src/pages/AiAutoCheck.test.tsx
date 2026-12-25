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

describe("Checking new CVs with the AI (1.252.0)", () => {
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

  it("says what it learned from the AI's scores, how good that is, and what is missing before it is in use (1.272.0)", async () => {
    const learned = { inUse: true, scores: 1240, jobs: 31, agreement: 89, before: 85, offBy: 10, learnedAt: "2026-12-25T06:00:00Z" };
    const shown = async (learning?: object) => {
      cleanup();
      vi.restoreAllMocks();
      answers(auto({ learning }));
      renderWithClient(<AiProvider permissions={["aiproviders:manage", "matching:manage"]} />);
      await screen.findByLabelText("Most checks a day");
      return screen.queryByRole("group", { name: "Learning from the AI’s scores" })?.textContent;
    };
    const inUse = await shown(learned);
    expect(inUse).toContain("In use: learned from 1,240 scores on 31 jobs on 25 Dec 2026");
    expect(inUse).toContain("Agrees with the AI on which of two candidates is better 89 times out of 100 (before: 85)");
    expect(inUse).toContain("about 10 points from the AI’s own");
    expect(inUse).toContain("never from what your team decides");
    const nothing = { inUse: false, scores: 0, jobs: 0, agreement: 0, before: 0, offBy: 0, learnedAt: null };
    expect(await shown(nothing)).toContain("Not in use yet: it needs at least 100 AI scores on 8 jobs.");
    expect(await shown({ ...nothing, scores: 1, jobs: 1, learnedAt: learned.learnedAt })).toContain("on 8 jobs and has 1 score on 1 job.");
    expect(await shown({ ...learned, inUse: false })).toContain("Not in use: after 1,240 scores on 31 jobs it is not better than the usual order yet.");
    expect(await shown(), "an API from before it").toBeUndefined();
  });
});

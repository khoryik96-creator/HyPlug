import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { adFreshness, FRESH_MS } from "./adFresh";
import { AdCard } from "./JobAdCard";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const ad = (over: Partial<Schemas["JobAd"]> = {}): Schemas["JobAd"] => ({
  id: "ad_1", version: 3, jobId: "jo_1", title: "Finance Manager", location: "Kuala Lumpur", country: "MY", workType: "full_time",
  workArrangement: null, salaryText: null, description: "Lead the finance team.", closesOn: null, status: "draft",
  publishedAt: null, createdAt: ago(3_600_000), updatedAt: ago(3_600_000),
  blindTitle: "Finance Manager", blindDescription: "Lead the finance team.", clientDescription: null, blindLocation: "Kuala Lumpur",
  blindSalaryText: null, blindEdited: true, blindOutdated: false, publishBlind: true, ...over,
});
const rewrite = (status: Schemas["BlindRewrite"]["status"], finishedAt: string | null): Schemas["BlindRewrite"] => ({
  id: "jbr_1", adId: "ad_1", status, tone: "professional", strength: "medium", error: null, warnings: [], retried: false,
  model: "m", tokens: 1, createdAt: ago(120_000), finishedAt,
});

function card(theAd: Schemas["JobAd"], rewrites: Schemas["BlindRewrite"][]) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-ads/{adId}/blind-rewrites" ? { items: rewrites } : testFieldSettings(),
  ))) as never);
  return renderWithClient(<AdCard ad={theAd} startOpen canEdit busy={false} onEdit={vi.fn()} onStatus={vi.fn()} />);
}

describe("an ad that just changed", () => {
  it("turns the Blind tab and the card green, with a tick, once the AI has written the blind ad", async () => {
    card(ad(), [rewrite("done", ago(60_000))]);
    expect(await screen.findByText("✓ Blind ad ready")).toBeTruthy();
    const tab = screen.getByRole("button", { name: "✓ Blind" });
    expect(tab.className).toContain("fresh");
    expect(screen.getByRole("article", { name: "Finance Manager" }).className).toContain("fresh");
  });

  it("says the AI is writing it while it does, on the Blind tab too", async () => {
    card(ad(), [rewrite("queued", null)]);
    expect(await screen.findByText("AI writing the blind ad…")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Blind" }).className).toContain("blinding");
  });

  it("turns the card green, saying Published, right after it went on the careers page", async () => {
    card(ad({ status: "published", publishedAt: ago(30_000) }), []);
    const article = await screen.findByRole("article", { name: "Finance Manager" });
    expect(await within(article).findByText("✓ Just published")).toBeTruthy();
    expect(article.className).toContain("fresh");
  });

  it("is plain again after five minutes", async () => {
    card(ad({ status: "published", publishedAt: ago(FRESH_MS + 60_000) }), [rewrite("done", ago(FRESH_MS + 60_000))]);
    const article = await screen.findByRole("article", { name: "Finance Manager" });
    await screen.findByRole("button", { name: "Blind" });
    expect(article.className).not.toContain("fresh");
    expect(screen.queryByText(/✓ (Blind ad ready|Just published)/)).toBeNull();
  });
});

describe("what counts as just changed", () => {
  it("is the last five minutes, allowing the server's clock to be a little ahead", () => {
    const now = Date.parse("2026-12-04T10:00:00Z");
    const at = (min: number) => new Date(now - min * 60_000).toISOString();
    const done = (finished: string) => rewrite("done", finished);
    expect(adFreshness(ad(), done(at(1)), now).blindFresh).toBe(true);
    expect(adFreshness(ad(), done(at(6)), now).blindFresh).toBe(false);
    expect(adFreshness(ad(), done(at(-0.5)), now).blindFresh).toBe(true); // the server's clock a little ahead
    expect(adFreshness(ad(), done(at(-10)), now).blindFresh).toBe(false); // far ahead: a wrong clock, not "just now"
    expect(adFreshness(ad({ status: "draft", publishedAt: at(1) }), undefined, now).publishedFresh).toBe(false); // taken down again
    expect(adFreshness(ad(), rewrite("failed", at(1)), now)).toEqual({ blinding: false, blindFresh: false, publishedFresh: false });
  });
});

it("turns green when the AI finishes long after the card was opened (its clock keeps time)", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const rewrites = [rewrite("queued", null)];
    vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
      path === "/v1/job-ads/{adId}/blind-rewrites" ? { items: rewrites } : testFieldSettings(),
    ))) as never);
    renderWithClient(<AdCard ad={ad()} startOpen canEdit busy={false} onEdit={vi.fn()} onStatus={vi.fn()} />);
    expect(await screen.findByText("AI writing the blind ad…")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(10 * 60_000); // ten minutes on
    rewrites[0] = rewrite("done", new Date().toISOString());
    await vi.advanceTimersByTimeAsync(20_000); // the next look at the rewrite, and a tick
    expect(await screen.findByText("✓ Blind ad ready")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("opens the card head's last tips leftwards, so they never run past the window (1.197.3)", () => {
  const css = readFileSync(join(__dirname, "..", "styles.css"), "utf8");
  expect(css).toContain(".posting-card-actions .icon-action:nth-last-child(-n+2)[data-tip]::after { left: auto; right: 0; transform: none; }");
});

import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { adFreshness, FRESH_MS } from "./adFresh";
import type { Shown } from "./AdVersions";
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

/** A card as the panel holds it: open, on the blind version, its folding and version its own. */
function Card({ ad: theAd, canEdit = true, busy = false, onStatus = vi.fn() }: {
  ad: Schemas["JobAd"]; canEdit?: boolean; busy?: boolean; onStatus?: (s: Schemas["JobAd"]["status"]) => void;
}) {
  const [open, setOpen] = useState(true);
  const [view, setView] = useState<Shown>("blind");
  return <AdCard ad={theAd} open={open} view={view} canEdit={canEdit} busy={busy} onOpen={setOpen} onView={setView} onStatus={onStatus} />;
}

function card(theAd: Schemas["JobAd"], rewrites: Schemas["BlindRewrite"][], over: Omit<Parameters<typeof Card>[0], "ad"> = {}) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(
    path === "/v1/job-ads/{adId}/blind-rewrites" ? { items: rewrites } : testFieldSettings(),
  ))) as never);
  return renderWithClient(<Card ad={theAd} {...over} />);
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
    renderWithClient(<Card ad={ad()} />);
    expect(await screen.findByText("AI writing the blind ad…")).toBeTruthy();
    await vi.advanceTimersByTimeAsync(10 * 60_000); // ten minutes on
    rewrites[0] = rewrite("done", new Date().toISOString());
    await vi.advanceTimersByTimeAsync(20_000); // the next look at the rewrite, and a tick
    expect(await screen.findByText("✓ Blind ad ready")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

describe("Publish, in the open on an ad not on the careers page", () => {
  const publish = () => screen.queryByRole<HTMLButtonElement>("button", { name: "Publish on careers page" });

  it("publishes a draft or a closed ad in one press, folded or open, and says which version goes up", async () => {
    for (const status of ["draft", "closed"] as const) {
      const onStatus = vi.fn();
      card(ad({ status }), [], { onStatus });
      await screen.findByRole("article", { name: "Finance Manager" });
      expect(publish()?.title).toContain("the client not named");
      fireEvent.click(screen.getByRole("button", { name: "Finance Manager" })); // folded: still there
      fireEvent.click(publish() ?? document.body);
      expect(onStatus.mock.calls).toEqual([["published"]]);
      cleanup();
    }
    card(ad({ publishBlind: false }), []);
    await screen.findByRole("article", { name: "Finance Manager" });
    expect(publish()?.title).toContain("ad as written");
  });

  it("is not on a published ad, nor for someone who may not change it, and waits while a change is saved", async () => {
    card(ad({ status: "published", publishedAt: ago(FRESH_MS * 2) }), []);
    await screen.findByRole("button", { name: "Published" });
    expect(publish()).toBeNull();
    cleanup();
    card(ad(), [], { canEdit: false });
    await screen.findByRole("article", { name: "Finance Manager" });
    expect(publish()).toBeNull();
    cleanup();
    card(ad(), [], { busy: true });
    await screen.findByRole("article", { name: "Finance Manager" });
    expect(publish()?.disabled).toBe(true);
  });
});

describe("an ad's status, a menu (1.209.0)", () => {
  const choices = () => screen.getAllByRole("menuitem").map((m) => m.querySelector("strong")?.textContent);

  it("offers a draft Publish and Close ad, each saying what it does", async () => {
    const onStatus = vi.fn();
    card(ad(), [], { onStatus });
    fireEvent.click(await screen.findByRole("button", { name: "Draft" }));
    expect(choices()).toEqual(["Publish", "Close ad"]);
    expect(screen.getByRole("menuitem", { name: /^Publish/ }).textContent).toContain("On the careers page");
    expect(document.activeElement, "the first choice has the focus").toBe(screen.getByRole("menuitem", { name: /^Publish/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /^Close ad/ }));
    expect(onStatus).toHaveBeenCalledWith("closed");
    expect(screen.queryByRole("menu"), "chosen: shut").toBeNull();
  });

  it("offers a published ad Unpublish (back to a draft) and Close ad; a closed one only Publish", async () => {
    const onStatus = vi.fn();
    card(ad({ status: "published", publishedAt: ago(FRESH_MS + 60_000) }), [], { onStatus });
    fireEvent.click(await screen.findByRole("button", { name: "Published" }));
    expect(choices()).toEqual(["Unpublish", "Close ad"]);
    expect(screen.getByRole("menuitem", { name: /^Unpublish/ }).textContent).toContain("Off the careers page, back to a draft");
    expect(screen.getByRole("menuitem", { name: /^Close ad/ }).textContent).toContain("Off the careers page, kept here");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Unpublish/ }));
    expect(onStatus).toHaveBeenCalledWith("draft");
    cleanup();
    card(ad({ status: "closed" }), []);
    fireEvent.click(await screen.findByRole("button", { name: "Closed" }));
    expect(choices()).toEqual(["Publish"]);
  });

  it("shuts on Escape and on a click elsewhere, and waits while a change is being saved", async () => {
    card(ad(), [], { busy: true });
    const badge = await screen.findByRole("button", { name: "Draft" });
    fireEvent.click(badge);
    expect(screen.getAllByRole("menuitem").every((m) => (m as HTMLButtonElement).disabled), "busy: nothing to press").toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement, "back on the badge").toBe(badge);
    fireEvent.click(badge);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("is a plain badge for someone who may not change the ad", async () => {
    card(ad({ status: "published" }), [], { canEdit: false });
    const article = await screen.findByRole("article", { name: "Finance Manager" });
    expect(within(article).getByText("Published").tagName).toBe("SPAN");
    expect(within(article).queryByRole("button", { name: "Published" })).toBeNull();
  });
});

it("switches the version shown in words: Blind, Original, Both", async () => {
  card(ad({ description: "The ad as the client wrote it." }), []);
  // The group moves with the version (beside the AI's line on the blind one), so it is looked up each time.
  const show = () => within(screen.getByRole("group", { name: "Show" }));
  const pressed = () => show().getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);
  await screen.findByRole("group", { name: "Show" });
  expect(show().getAllByRole("button").map((b) => b.textContent)).toEqual(["Blind", "Original", "Both"]);
  expect(pressed()).toEqual(["Blind"]);
  fireEvent.click(show().getByRole("button", { name: "Original" }));
  expect(pressed()).toEqual(["Original"]);
  expect(screen.getByRole("region", { name: "Original" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Blind" })).toBeNull();
  fireEvent.click(show().getByRole("button", { name: "Both" }));
  expect(pressed()).toEqual(["Both"]);
  expect(screen.getByRole("region", { name: "Original" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "Blind" })).toBeTruthy();
});

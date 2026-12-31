import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type Ad, adStage, type Rewrite } from "./adState";
import { AdSteps } from "./AdSteps";
import { AD, byAI, LIVE, rewrite } from "./adTestKit";

afterEach(() => { cleanup(); });

const NOW = Date.parse("2026-11-02T00:02:00Z");
/** The steps of an ad after its latest rewrite; what they ask for is counted. */
function steps(ad: Ad, latest?: Rewrite, { canEdit = true, read = true } = {}) {
  const on = { onChange: vi.fn(), onEdit: vi.fn(), onRewrite: vi.fn(), onRemake: vi.fn() };
  render(<AdSteps ad={ad} latest={latest} read={read} stage={adStage(ad, latest, NOW)} canEdit={canEdit} busy={false} {...on} />);
  return on;
}
const said = () => screen.getAllByRole("listitem").map((li) => li.textContent.replace("▾", "").trim());

describe("the way of an ad to the careers page", () => {
  it.each<[string, Ad, Rewrite | undefined, string[]]>([
    ["a draft being blinded, which goes live by itself", AD, rewrite({ status: "queued", publish: true }), ["Written", "AI writing the blind ad…", "Goes live by itself"]],
    ["a draft being blinded, kept as one", AD, rewrite({ status: "queued" }), ["Written", "AI writing the blind ad…", "Publish"]],
    ["just blinded", byAI(AD), rewrite(), ["Written", "Blinded by the AI, just now", "Publish"]],
    ["just live", { ...byAI(LIVE), publishedAt: "2026-11-02T00:01:00Z" }, rewrite(), ["Written", "Blinded by the AI, just now", "Now on your careers page"]],
    ["live for a while", { ...byAI(LIVE), publishedAt: "2026-10-02T00:00:00Z" }, rewrite({ finishedAt: "2026-10-02T00:00:00Z" }), ["Written", "Blinded by the AI", "On your careers page"]],
    ["past its closing date", { ...LIVE, closesOn: "2020-01-01" }, undefined, ["Written", "Blinded", "Closing date passed"]],
    ["closed", { ...AD, status: "closed" }, undefined, ["Written", "Blinded", "Publish again"]],
    ["blinded by a person", { ...AD, blindEdited: true }, undefined, ["Written", "Blinded by hand", "Publish"]],
    ["not blinded by the AI", AD, rewrite({ status: "failed", error: "The AI did not answer." }), ["Written", "!The AI wrote no blind ad", "Publish"]],
    ["made again from the original since", AD, rewrite({ warnings: ["Tech stack terms that may be missing: SQL"] }), ["Written", "Blinded", "Publish"]],
    ["not written again by the AI", byAI(AD), rewrite({ status: "failed", error: "The AI did not answer.", finishedAt: "2026-11-02T00:02:00Z" }), ["Written", "!The AI did not write it again", "Publish"]],
    ["written by a person after the AI could not", { ...AD, blindEdited: true, updatedAt: "2026-11-02T00:02:00Z" }, rewrite({ status: "failed", error: "The AI did not answer." }), ["Written", "Blinded", "Publish"]],
    ["changed since it was blinded", { ...byAI(AD), blindOutdated: true }, rewrite(), ["Written", "!Blind ad out of date", "Publish"]],
    ["without its text", { ...AD, description: null, blindDescription: null }, undefined, ["Write its text", "Blind ad", "Publish"]],
  ])("%s", (_, ad, latest, words) => {
    steps(ad, latest);
    expect(said()).toEqual(words);
  });

  it("says who blinded it only once that is known", () => {
    steps({ ...AD, blindEdited: true }, undefined, { read: false });
    expect(said()[1]).toBe("Blinded");
  });

  it("opens what to check, with writing it again beside it", () => {
    const on = steps(byAI(LIVE), rewrite({ warnings: ["Tech stack terms that may be missing: SQL", "Some wording is still close"] }));
    const check = screen.getByRole("button", { name: "2 to check" });
    expect(screen.queryByText(/SQL/)).toBeNull();
    fireEvent.click(check);
    expect(check.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Tech stack terms that may be missing: SQL").tagName).toBe("LI");
    fireEvent.click(screen.getByRole("button", { name: "Write it again with AI" }));
    expect(on.onRewrite).toHaveBeenCalledOnce();
    fireEvent.click(check);
    expect(screen.queryByText(/SQL/)).toBeNull();
  });

  it("says why the AI wrote nothing, and offers it again", () => {
    const on = steps(AD, rewrite({ status: "failed", error: "The AI's version still names the client, so it was not used." }));
    expect(screen.getByRole("alert").textContent).toContain("still names the client");
    expect(screen.queryByText(/changed after the blind ad/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Write it again with AI" }));
    expect(on.onRewrite).toHaveBeenCalledOnce();
  });

  it("says why a finished one is not up by itself", () => {
    steps(AD, rewrite({ publish: true, publishProblem: "The closing date has passed; change it before publishing." }));
    expect(screen.getByText("Not on your careers page yet. The closing date has passed; change it before publishing.")).toBeTruthy();
  });

  it("offers a blind ad out of date again, by the AI or from the original", () => {
    const on = steps({ ...AD, blindOutdated: true, blindEdited: true }, rewrite());
    fireEvent.click(screen.getByRole("button", { name: "Write it again with AI" }));
    fireEvent.click(screen.getByRole("button", { name: "Make it again without the AI" }));
    expect([on.onRewrite.mock.calls.length, on.onRemake.mock.calls.length]).toEqual([1, 1]);
    cleanup();
    steps({ ...AD, blindOutdated: true, blindEdited: true }, rewrite({ status: "queued" }));
    expect(screen.queryByText(/changed after the blind ad/), "being written again already").toBeNull();
    cleanup();
    steps({ ...AD, blindOutdated: true, blindEdited: true }, rewrite({ status: "failed", error: "The AI did not answer." }));
    expect(screen.getAllByRole("button", { name: "Write it again with AI" }), "offered once, beside why the AI wrote nothing").toHaveLength(1);
    expect(screen.getByRole("button", { name: "Make it again without the AI" })).toBeTruthy();
  });

  it("forgets why the AI wrote nothing once the blind ad was written by hand, not when only the original changed", () => {
    const failed = rewrite({ status: "failed", error: "The AI did not answer." });
    steps({ ...AD, blindEdited: true, updatedAt: "2026-11-02T00:02:00Z" }, failed);
    expect(screen.queryByRole("alert")).toBeNull();
    cleanup();
    steps({ ...AD, updatedAt: "2026-11-02T00:02:00Z" }, failed);
    expect(screen.getByRole("alert").textContent).toContain("The AI did not answer.");
    cleanup();
    // One the AI never answered has no end: it counts from when it was asked for.
    steps({ ...byAI(AD), updatedAt: "2026-11-01T00:00:00Z" }, { ...failed, finishedAt: null });
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("opens the original to write its text", () => {
    const on = steps({ ...AD, description: null });
    fireEvent.click(screen.getByRole("button", { name: "Write its text" }));
    expect(on.onEdit).toHaveBeenCalledOnce();
  });

  it("tells who may only look the same, without a button to change it", () => {
    steps({ ...LIVE, blindOutdated: true }, rewrite(), { canEdit: false });
    expect(said()).toEqual(["Written", "!Blind ad out of date", "On your careers page"]);
    expect(screen.queryAllByRole("button")).toEqual([]);
    cleanup();
    steps({ ...byAI(AD), description: null }, rewrite({ warnings: ["Check it."] }), { canEdit: false });
    expect(said()).toEqual(["No text yet", "Blind ad1 to check", "Not published yet"]);
    fireEvent.click(screen.getByRole("button", { name: "1 to check" }));
    expect(screen.queryByRole("button", { name: "Write it again with AI" })).toBeNull();
    cleanup();
    steps(AD, rewrite({ status: "failed", error: "The AI did not answer." }), { canEdit: false });
    expect(screen.getByRole("alert").textContent).toBe("The AI did not answer.");
  });
});

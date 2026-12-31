import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { failure, ok, renderWithClient, sentBody, testFieldSettings, testMe, RECRUITER } from "../test-utils";
import { AdText } from "./AdText";
import { JobAds } from "./JobAds";
import type { Ad } from "./jobads/adState";
import { AD, byAI, holdAds, JOB, LIVE, rewrite } from "./jobads/adTestKit";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const press = (name: string | RegExp) => { fireEvent.click(screen.getByRole("button", { name })); };
const choose = (name: string | RegExp) => { fireEvent.click(screen.getByRole("menuitem", { name })); };
const onScreen = (name: string) => screen.queryByRole("region", { name }) !== null;
const panel = async (canEdit = true) => {
  renderWithClient(<JobAds job={JOB} canEdit={canEdit} />);
  await screen.findByRole("article");
  await screen.findByRole("button", { name: "Share" }); // who is signed in is in too
};

describe("ad text", () => {
  it("shows paragraphs and bullet points, and never runs HTML", () => {
    const { container } = render(<AdText text={"We are hiring.\n\nYou bring:\n- SAP FICO\n• Excel\n<img src=x onerror=alert(1)>"} />);
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["SAP FICO", "Excel"]);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});

describe("job ads", () => {
  it("says there is no ad only once the ads are in", async () => {
    let answer: (v: unknown) => void = () => undefined;
    vi.spyOn(api, "GET").mockImplementation(((path: string) =>
      path === "/v1/jobs/{jobId}/ads" ? new Promise((r) => { answer = r; })
        : Promise.resolve(path === "/v1/me" ? ok(testMe(RECRUITER)) : path === "/v1/settings/fields" ? ok(testFieldSettings()) : ok({ items: [] }))) as never);
    renderWithClient(<JobAds job={JOB} canEdit />);
    await waitFor(() => { expect(api.GET).toHaveBeenCalledWith("/v1/jobs/{jobId}/ads", expect.anything()); });
    expect(screen.queryByText(/No ad yet/), "still loading").toBeNull();
    answer(ok({ items: [] }));
    expect(await screen.findByRole("heading", { name: "No ad yet" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New ad" })).toBeTruthy();
  });

  it("has nothing to start for who may only look", async () => {
    holdAds();
    renderWithClient(<JobAds job={JOB} canEdit={false} />);
    await screen.findByRole("heading", { name: "No ad yet" });
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  it("opens an ad on the version the careers page shows", async () => {
    holdAds({ ads: [{ ...LIVE, publishBlind: false }] });
    await panel();
    expect([onScreen("Original ad"), onScreen("Blind ad")]).toEqual([true, false]);
    press("Blind ad");
    expect([onScreen("Original ad"), onScreen("Blind ad")]).toEqual([false, true]);
  });

  it("publishes the version chosen, with the ad's own version number, then shows what candidates see", async () => {
    const { held } = holdAds({ ads: [AD] });
    const patch = vi.spyOn(api, "PATCH").mockImplementation((() => {
      held.ads = [{ ...LIVE, version: 4, publishBlind: false }];
      return Promise.resolve(ok(held.ads[0]));
    }) as never);
    await panel();
    press("Blind ad"); // read first
    press("Publish");
    choose(/^Publish the original ad/);
    expect(await screen.findByRole("button", { name: "On your careers page" })).toBeTruthy();
    expect(sentBody(patch)).toEqual({ version: 3, status: "published", publishBlind: false });
    expect(onScreen("Original ad")).toBe(true);
  });

  it("says why an ad cannot be published", async () => {
    holdAds({ ads: [AD] });
    vi.spyOn(api, "PATCH").mockResolvedValue(failure("JOB_AD_NOT_PUBLISHABLE", "Write the ad's text before publishing it.", undefined, 422));
    await panel();
    press("Publish");
    choose(/^Publish the blind ad/);
    expect(await screen.findByText("Write the ad's text before publishing it.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("follows the AI: the finished blind ad and its going live show by themselves", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { held } = holdAds({ ads: [AD], rewrites: [rewrite({ status: "queued", publish: true, finishedAt: null })] });
    await panel();
    expect(await screen.findByRole("button", { name: "Goes live by itself" })).toBeTruthy();
    const now = new Date().toISOString();
    held.rewrites = [rewrite({ publish: true, finishedAt: now })];
    held.ads = [{ ...byAI(LIVE), version: 5, publishedAt: now, blindTitle: "Head of Finance" }];
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(await screen.findByRole("button", { name: "Now on your careers page" })).toBeTruthy();
    expect(screen.getByText("Blinded by the AI, just now")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Head of Finance" })).toBeTruthy();
    // Five minutes later it is plain again.
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000 + 15_000); });
    expect(screen.getByRole("button", { name: "On your careers page" })).toBeTruthy();
  });

  it("reads again why the ad is not up once the ad or its job was changed", async () => {
    const problem = "The closing date has passed; change it before publishing.";
    const { held } = holdAds({ ads: [byAI(AD)], rewrites: [rewrite({ publishProblem: problem })] });
    vi.spyOn(api, "PATCH").mockImplementation((() => {
      held.ads = [{ ...byAI(AD), version: 4, closesOn: "2099-01-31" }];
      held.rewrites = [rewrite()];
      return Promise.resolve(ok(held.ads[0]));
    }) as never);
    const { rerender } = renderWithClient(<JobAds job={JOB} canEdit />);
    expect(await screen.findByText(`Not on your careers page yet. ${problem}`)).toBeTruthy();
    press("Edit");
    choose(/^Edit the original ad/);
    press("Save");
    await screen.findByRole("article");
    await waitFor(() => { expect(screen.queryByText(/Not on your careers page yet/)).toBeNull(); });

    // Put on hold, the job keeps it off; filled, it closes the ad.
    held.rewrites = [rewrite({ publishProblem: "Only open jobs can be advertised; this job is on hold." })];
    rerender(<JobAds job={{ ...JOB, status: "on_hold" }} canEdit />);
    expect(await screen.findByText(/this job is on hold/)).toBeTruthy();
    held.ads = [{ ...byAI(AD), version: 5, status: "closed" }];
    rerender(<JobAds job={{ ...JOB, status: "filled" }} canEdit />);
    expect(screen.getByRole("article"), "the ad stays on screen while it is read").toBeTruthy();
    expect(await screen.findByRole("button", { name: "Publish again" })).toBeTruthy();
  });

  it("puts each form in the ad's place, one at a time, and goes back to the ad", async () => {
    holdAds({ ads: [AD] });
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(rewrite({ status: "queued" })));
    await panel();
    press("Edit");
    choose(/^Edit the blind ad/);
    expect(screen.getByRole("form", { name: "Edit blind ad" })).toBeTruthy();
    expect(screen.queryByRole("article"), "the ad gives it its place").toBeNull();
    expect(screen.queryByRole("button", { name: /^(Publish|New ad|Edit)$/ }), "nothing else to press meanwhile").toBeNull();
    press("Cancel");
    press("Edit");
    choose(/^Edit the original ad/);
    expect(screen.getByRole("form", { name: "Edit ad" })).toBeTruthy();
    press("Cancel");
    press("More");
    choose(/again with AI/);
    fireEvent.click(within(screen.getByRole("form", { name: "Write the blind ad again" })).getByRole("button", { name: "Write it again" }));
    expect(await screen.findByRole("article")).toBeTruthy();
    expect(post).toHaveBeenCalledOnce();
  });

  it("makes the blind ad again from the original", async () => {
    holdAds({ ads: [{ ...AD, blindOutdated: true, blindEdited: true }] });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(AD));
    await panel();
    press("Make it again without the AI");
    await waitFor(() => { expect(sentBody(patch)).toEqual({ version: 3, remakeBlind: true }); });
  });

  it("writes out a link that cannot be copied", async () => {
    holdAds({ ads: [LIVE] });
    vi.stubGlobal("navigator", { clipboard: { writeText: () => Promise.reject(new Error("no")) } });
    await panel();
    press("Share");
    choose(/^Copy the link/);
    expect((await screen.findByRole("alert")).textContent).toBe(`The link could not be copied. Here it is: ${window.location.origin}/careers/demo-company/${LIVE.id}`);
  });

  it("gives who may only look the ad, its link and its files, and nothing to change", async () => {
    holdAds({ ads: [LIVE], rewrites: [rewrite()] });
    await panel(false);
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent.replace("▾", "").trim())).toEqual(["Blind ad", "Original ad", "Share", "More"]);
    expect(screen.getByText("On your careers page").closest("button")).toBeNull();
  });
});

describe("a job with several ads", () => {
  const older: Ad = { ...AD, id: "ad_01jbz6w0m0k8q9x2r3s4t5older", title: "Finance Lead", blindTitle: "Finance Lead", version: 7, createdAt: "2026-10-01T00:00:00Z" };
  const pressed = () => within(screen.getByRole("group", { name: "This job's ads" })).getAllByRole("button").map((b) => [b.querySelector("strong")?.textContent, b.getAttribute("aria-pressed")]);
  afterEach(() => { window.location.hash = ""; });

  it("shows the newest, each with where it stands; another at a click, and changes the one shown", async () => {
    holdAds({ ads: [LIVE, older] });
    const patch = vi.spyOn(api, "PATCH").mockResolvedValue(ok(older));
    await panel();
    expect(pressed()).toEqual([["Finance Manager at Northwind", "true"], ["Finance Lead", "false"]]);
    const [first, second] = within(screen.getByRole("group", { name: "This job's ads" })).getAllByRole("button");
    expect([first?.textContent, second?.textContent]).toEqual(["Finance Manager at Northwind On your careers page · 1 Nov 2026", "Finance Lead Not published yet · 1 Oct 2026"]);
    fireEvent.click(second as HTMLElement);
    expect(screen.getByRole("article", { name: "Finance Lead" })).toBeTruthy();
    press("Publish");
    choose(/^Close the ad/);
    await waitFor(() => { expect(patch).toHaveBeenCalledWith("/v1/job-ads/{adId}", { params: { path: { adId: older.id } }, body: { version: 7, status: "closed" } }); });
  });

  it("keeps to the ad being changed while its form is open", async () => {
    holdAds({ ads: [LIVE, older] });
    await panel();
    press("Edit");
    choose(/^Edit the original ad/);
    expect(within(screen.getByRole("group", { name: "This job's ads" })).getAllByRole<HTMLButtonElement>("button").every((b) => b.disabled)).toBe(true);
  });

  it("opens the ad the bell's link names; the newest once that one is gone", async () => {
    holdAds({ ads: [LIVE, older] });
    window.location.hash = `#/jobs/${JOB.id}?tab=ads&ad=${older.id}`;
    await panel();
    expect(pressed().map(([, on]) => on)).toEqual(["false", "true"]);
    cleanup();
    window.location.hash = `#/jobs/${JOB.id}?tab=ads&ad=ad_01jbz6w0m0k8q9x2r3s4t5gone0`;
    await panel();
    expect(pressed().map(([, on]) => on)).toEqual(["true", "false"]);
  });
});

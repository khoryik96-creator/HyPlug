import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Application, type Permission, type Schemas } from "../api/client";
import { failure, ok, renderWithClient, testMe } from "../test-utils";
import { CandidateJobCard } from "./CandidateJobCard";

// The card of one job on a candidate's profile: every lone button in its first row, the offer on one line.
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const ALL: Permission[] = ["pipeline:read", "pipeline:update", "emails:send", "matching:read", "matching:create", "offers:read", "offers:manage",
  "offers.salary:read", "offers.salary:update", "placements:read", "placements:manage", "interviews:read", "interviews:schedule"];
const app = (stage: Application["stage"]): Application => ({
  id: "appl_01jbz6w0m0k8q9x2r3s4t5v6w1", version: 3, jobId: "jo_01jbz6w0m0k8q9x2r3s4t5v6w1", jobTitle: "Accountant", companyId: "comp_01jbz6w0m0k8q9x2r3s4t5v6w7",
  companyName: "Northwind Trading Sdn Bhd", candidateId: "cand_01jbz6w0m0k8q9x2r3s4t5v6w1", candidateName: "Dana Lim", candidateTitle: null, candidateAvailability: null,
  stage, step: null, category: null, reason: null, reasonNote: null, channel: null,
  stageChangedAt: new Date().toISOString(), createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
});
const offer = (over: Partial<Schemas["Offer"]> = {}): Schemas["Offer"] => ({
  id: "ofr_1", version: 2, applicationId: app("offer").id, candidateId: app("offer").candidateId, candidateName: "Dana Lim", jobId: app("offer").jobId,
  jobTitle: "Accountant", companyName: "Northwind Trading Sdn Bhd", status: "draft", salary: { amount: "10150.00", currency: "MYR", period: "month" },
  startDate: null, expiresOn: "2026-12-25", terms: null, requestedBy: null, requestedByName: null,
  decidedBy: null, decidedByName: null, decidedAt: null, decisionNote: null, sentAt: null, answeredAt: null,
  restrictedFields: [], createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", ...over,
});
const match: Schemas["Match"] = {
  id: "mat_1", applicationId: app("offer").id, jobId: app("offer").jobId, status: "done", score: 82, summary: "A strong accountant.", reasons: [], dropped: 0,
  recommendation: null, dimensions: [], strengths: [], gaps: [], outdated: false, error: null, model: null, createdAt: "2026-11-01T00:00:00Z", scoredAt: "2026-11-01T00:00:00Z",
};

type Part = "matches" | "offers" | "placements" | "interviews";
const partOf = (path: string): Part | undefined => (["matches", "offers", "placements", "interviews"] as const).find((p) => path.endsWith(p));

/** The card, each part answered only when told to (or at once, without `held`). */
function card(stage: Application["stage"], answers: Partial<Record<Part, unknown>> = {}, { held = false, permissions = ALL, hasNumber }: { held?: boolean; permissions?: Permission[]; hasNumber?: boolean } = {}) {
  const waiting = new Map<Part, () => void>();
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => {
    if (path === "/v1/me") return Promise.resolve(ok(testMe(permissions)));
    const part = partOf(path);
    const answer = (part && answers[part]) ?? ok(part === "matches" ? { enabled: true, items: [] } : { items: [] });
    if (!held || !part) return Promise.resolve(answer);
    return new Promise((done) => { waiting.set(part, () => { done(answer); }); });
  }) as never);
  renderWithClient(<ul><CandidateJobCard app={app(stage)} canUpdate permissions={permissions} hasNumber={hasNumber} moving={false} onMove={vi.fn()} onEmail={vi.fn()} onWhatsApp={vi.fn()} /></ul>);
  const find = (css: string) => document.querySelector(css) as HTMLElement;
  return {
    get, row: () => find(".app-card-actions"), body: () => find(".app-card-body"),
    load: async (part: Part) => { await act(async () => { waiting.get(part)?.(); await new Promise((r) => { setTimeout(r, 20); }); }); },
  };
}
const names = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>("a, button, input, select")].map((b) => b.getAttribute("aria-label") ?? b.textContent.trim());
const icons = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>(".icon-action, .icon-place")].map((b) => b.getAttribute("aria-label"));
const LONE = ["Email client", "Score fit", "Make offer", "Schedule interview"];

describe("a candidate's job card", () => {
  it("has its icons in the first row, in one order whichever part loads first, each in its place from the start", async () => {
    for (const order of [["interviews", "offers", "placements", "matches"], ["matches", "placements", "offers", "interviews"]] as Part[][]) {
      const c = card("interview", {}, { held: true });
      expect(icons(c.row()), "places kept for those still loading").toEqual(["Email client", null, null, "Schedule interview"]);
      for (const part of order) {
        await c.load(part);
        expect(icons(c.row()), `after ${part}`).toHaveLength(4);
      }
      await waitFor(() => { expect(icons(c.row())).toEqual(LONE); });
      expect(c.body().childNodes, "nothing more to tell: one row").toHaveLength(0);
      cleanup();
    }
  });

  it("has WhatsApp right after Email client, for who may send and note, and says when a number is missing", async () => {
    const permissions: Permission[] = [...ALL, "notes:create"];
    const c = card("interview", {}, { permissions, hasNumber: true });
    await waitFor(() => { expect(icons(c.row())).toEqual(["Email client", "WhatsApp about this job", ...LONE.slice(1)]); });
    expect(screen.getByRole("button", { name: "WhatsApp about this job" }).dataset.tip).toBe("WhatsApp Dana Lim about this job, without naming the client");
    cleanup();

    card("interview", {}, { permissions });
    const grey = screen.getByRole<HTMLButtonElement>("button", { name: "WhatsApp about this job" });
    expect([grey.disabled, grey.title]).toEqual([true, "Add their phone number, with the country code (+60...), to WhatsApp them"]);
    cleanup();

    card("interview", {}, { permissions: permissions.filter((p) => p !== "emails:send"), hasNumber: true });
    expect(screen.queryByRole("button", { name: "WhatsApp about this job" })).toBeNull();
  });

  it("ends the offer's line with Record placement, and never shows it elsewhere while the offer loads", async () => {
    const c = card("offer", { offers: ok({ items: [offer()] }) }, { held: true });
    await c.load("placements");
    expect(screen.queryByRole("button", { name: "Record placement" })).toBeNull();
    await c.load("offers");
    const line = await screen.findByRole("article", { name: "Offer to Dana Lim" });
    expect(names(line)).toEqual(["Edit offer", "Record placement"]);
    expect(c.get.mock.calls.filter((call) => (call as unknown[])[0] === "/v1/offers"), "read once").toHaveLength(1);
  });

  it("at Offer, shows the first row's buttons only once it is known which they are, and then keeps them", async () => {
    const settling = () => document.querySelector(".app-card-head.settling") !== null;
    const c = card("offer", {}, { held: true });
    await c.load("placements");
    expect(settling(), "no offer read yet: Make offer and Record placement may still come").toBe(true);
    await c.load("offers");
    expect(settling()).toBe(false);
    expect(names(c.row()).slice(-3)).toEqual(["Make offer", "Schedule interview", "Record placement"]);
    cleanup();

    const d = card("offer", {}, { held: true });
    await d.load("offers");
    expect(settling(), "no offer: Record placement ends this row, once the placements are read").toBe(true);
    await d.load("placements");
    expect(settling()).toBe(false);
    cleanup();

    const e = card("offer", { offers: ok({ items: [offer()] }) }, { held: true });
    await e.load("offers");
    expect(settling(), "with an offer, Record placement goes to its line: nothing more comes here").toBe(false);
    cleanup();

    card("interview", {}, { held: true });
    expect(settling(), "elsewhere every icon has its place from the start").toBe(false);
  });

  it("with no offer, has Record placement last in the first row", async () => {
    const c = card("offer");
    await screen.findByRole("button", { name: "Record placement" });
    await waitFor(() => { expect(names(c.row()).slice(1)).toEqual([...LONE, "Record placement"]); });
    expect(c.body().childNodes).toHaveLength(0);
  });

  it("opens each form under the first row, its icon's place kept, and shows errors there", async () => {
    const c = card("offer", { offers: ok({ items: [offer()] }), interviews: failure("INTERNAL", "Interviews could not be read.", undefined, 500) });
    expect((await within(c.body()).findByRole("alert")).textContent).toContain("Interviews could not be read.");
    fireEvent.click(await screen.findByRole("button", { name: "Edit offer" }));
    expect(within(screen.getByRole("article")).getByRole("form", { name: "Change offer" })).toBeTruthy();
    expect(within(screen.getByRole("article")).getByRole("button", { name: "Record placement" }), "stays where it was").toBeTruthy();
    cleanup();

    const d = card("interview");
    fireEvent.click(await screen.findByRole("button", { name: "Make offer" }));
    expect(within(d.body()).getByRole("form", { name: "Make offer" })).toBeTruthy();
    expect(within(d.row()).queryByRole("form")).toBeNull();
    expect(icons(d.row())).toEqual(["Email client", "Score fit", null, "Schedule interview"]);
  });

  it("leads the keyboard into what a button opened, not through the buttons between", async () => {
    const interview: Schemas["Interview"] = {
      id: "iv_1", version: 1, applicationId: app("interview").id, candidateId: app("interview").candidateId, candidateName: "Dana Lim",
      jobId: app("interview").jobId, jobTitle: "Accountant", title: "First interview", startsAt: "2026-12-27T02:30:00Z", durationMinutes: 60, mode: "video",
      location: null, status: "completed", instructions: null, interviewers: [{ userId: "usr_01jbz6w0m0k8q9x2r3s4t5v6w1", name: "Mei Tan" }], feedback: [], feedbackHidden: 0, myFeedbackDue: false,
      createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z",
    } as unknown as Schemas["Interview"];
    const inside = (css: string) => { 
      expect(document.activeElement, "not lost to the page").not.toBe(document.body);
      expect(document.activeElement?.querySelector(css), css).toBeTruthy();
    };
    card("interview", { interviews: ok({ items: [interview] }) });
    await screen.findByRole("article", { name: "First interview with Dana Lim" });
    expect(document.activeElement, "nothing takes the focus on its own").toBe(document.body);
    fireEvent.click(screen.getByRole("button", { name: "Schedule interview" }));
    inside(".interview-compose");
    fireEvent.click(await screen.findByRole("button", { name: "Make offer" }));
    inside("form[aria-label='Make offer']");
    cleanup();

    card("offer", { offers: ok({ items: [offer({ terms: "Medical for the family", status: "approved", decidedByName: "Mei Tan" })] }) });
    fireEvent.click(await screen.findByRole("button", { name: "Edit offer" }));
    inside("form[aria-label='Change offer']");
    expect(screen.getAllByText("Medical for the family"), "its terms stand once, in the form").toHaveLength(1);
    expect(screen.queryByText(/Approved by/)).toBeNull();
  });

  it("shows the fit in the first row, and its reasons under it once asked", async () => {
    const c = card("submitted", { matches: ok({ enabled: true, items: [match] }) });
    const why = await screen.findByRole("button", { name: "Why 82%?" });
    expect(c.body().contains(why)).toBe(false);
    expect(within(c.row()).getByRole("button", { name: "Score again" })).toBeTruthy();
    expect(screen.queryByText("A strong accountant.")).toBeNull();
    fireEvent.click(why);
    expect(why.getAttribute("aria-expanded")).toBe("true");
    expect(c.body().contains(screen.getByText("A strong accountant."))).toBe(true);
    fireEvent.click(why);
    expect(screen.queryByText("A strong accountant.")).toBeNull();
  });

  it("is in the page in the order it is seen, for the keyboard and for screen readers", async () => {
    card("offer", { matches: ok({ enabled: true, items: [match] }), offers: ok({ items: [offer({ status: "pending_approval", requestedBy: "usr_2", requestedByName: "Mei Tan" })] }) },
      { permissions: [...ALL, "offers:approve"] });
    await screen.findByRole("button", { name: "Record placement" });
    await screen.findByRole("button", { name: "Approve" });
    await waitFor(() => {
      expect(names(document.querySelector(".app-card") as HTMLElement)).toEqual(["Accountant", "Why 82%?", "Move Dana Lim on Accountant",
        "Email client", "Score again", "Schedule interview", "Edit offer", "Record placement", "Note", "Approve", "Send back"]);
    });
    const text = screen.getByRole("article").textContent;
    expect(text.indexOf("Approval asked by Mei Tan."), "what else there is to say comes after the figure").toBeGreaterThan(text.indexOf("answer by"));
  });
});

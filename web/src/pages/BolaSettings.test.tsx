import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { groupSettings, settingsSearchEntries } from "../components/settingsNavigation";
import { menu, resolve } from "../routes";
import { ok, renderWithClient } from "../test-utils";
import { BolaSettings } from "./BolaSettings";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const lessons = [
  { id: "lsn_1", rating: "down", question: "What is a candidate's notice period?", correction: "It is in the CV, under Availability.", approvedAt: null, createdAt: "2026-12-21T03:00:00Z", updatedAt: "2026-12-21T03:00:00.123456Z" },
  { id: "lsn_2", rating: "up", question: "What should I do today?", correction: null, approvedAt: null, createdAt: "2026-12-20T03:00:00Z", updatedAt: "2026-12-20T03:00:00Z" },
  { id: "lsn_3", rating: "down", question: "Summarise the job", correction: "Say it shorter.", approvedAt: "2026-12-20T05:00:00Z", createdAt: "2026-12-20T04:00:00Z", updatedAt: "2026-12-20T04:00:00Z" },
];

const LESSONS: Permission[] = ["assistant.lessons:manage"];

describe("Settings › Bola", () => {
  it("lists what Bola learned, and a deleted one is gone", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: lessons }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ response: new Response(null, { status: 204 }) });
    renderWithClient(<BolaSettings permissions={LESSONS} />);
    const list = await screen.findByRole("list", { name: "Corrections and ratings" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByText("It is in the CV, under Availability.")).toBeTruthy();
    expect(within(list).getByText("No correction: a rating only, never given to Bola")).toBeTruthy();
    expect(within(list).getAllByText("Not helpful")).toHaveLength(2);
    expect(within(list).getByText("Good answer")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Delete: What is a candidate's notice period?" }));
    await waitFor(() => { expect(within(list).getAllByRole("listitem")).toHaveLength(2); });
    expect(del).toHaveBeenCalledWith("/v1/assistant/lessons/{lessonId}", { params: { path: { lessonId: "lsn_1" } } });
  });

  it("approves a correction for everyone; a rating alone or one approved has no Approve", async () => {
    const approved = { ...lessons[0], approvedAt: "2026-12-21T05:00:00Z" };
    vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: lessons })).mockResolvedValue(ok({ items: [approved, lessons[1], lessons[2]] }));
    const post = vi.spyOn(api, "POST").mockResolvedValue({ response: new Response(null, { status: 204 }) });
    renderWithClient(<BolaSettings permissions={LESSONS} />);
    const list = await screen.findByRole("list", { name: "Corrections and ratings" });
    expect(within(list).getAllByRole("button", { name: /^Approve/ })).toHaveLength(1);
    expect(within(list).getByText("Waiting: only its giver's questions use it")).toBeTruthy();
    expect(within(list).getByText("Approved: used for everyone")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Approve: What is a candidate's notice period?" }));
    await waitFor(() => { expect(within(list).getAllByText("Approved: used for everyone")).toHaveLength(2); });
    expect(post).toHaveBeenCalledWith("/v1/assistant/lessons/{lessonId}/approve",
      { params: { path: { lessonId: "lsn_1" } }, body: { updatedAt: "2026-12-21T03:00:00.123456Z" } });
    expect(within(list).queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("never shows words approved that the owner did not read: changed since, it reads them again", async () => {
    const changed = { ...lessons[0], correction: "Say it shorter.", updatedAt: "2026-12-21T04:00:00Z" };
    const get = vi.spyOn(api, "GET").mockResolvedValueOnce(ok({ items: lessons })).mockResolvedValue(ok({ items: [changed, lessons[1], lessons[2]] }));
    vi.spyOn(api, "POST").mockResolvedValue({
      error: { error: { code: "CONFLICT_STALE_VERSION", message: "This correction changed since you read it: read it again, then approve it.", requestId: "req_1" } },
      response: new Response(null, { status: 409 }),
    });
    renderWithClient(<BolaSettings permissions={LESSONS} />);
    const list = await screen.findByRole("list", { name: "Corrections and ratings" });
    fireEvent.click(within(list).getByRole("button", { name: "Approve: What is a candidate's notice period?" }));
    expect(await screen.findByText("This correction changed since you read it: read it again, then approve it.")).toBeTruthy();
    await waitFor(() => { expect(within(list).getAllByText("Say it shorter.")).toHaveLength(2); });
    expect(get).toHaveBeenCalledTimes(2);
    expect(within(list).getAllByText("Approved: used for everyone")).toHaveLength(1);
    expect(within(list).getByText("Waiting: only its giver's questions use it")).toBeTruthy();
  });

  it("says how to teach Bola when nothing was learned yet", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<BolaSettings permissions={LESSONS} />);
    expect(await screen.findByText("Nothing yet. Use the thumbs under Bola's answers to teach it.")).toBeTruthy();
  });

  it("is in everyone's own settings who has Bola, to choose how it looks; what it learned is the owner's alone", async () => {
    const owner: Permission[] = ["assistant:use", "assistant.lessons:manage"];
    const recruiter: Permission[] = ["assistant:use"];
    const without: Permission[] = ["candidates:read"];
    for (const who of [owner, recruiter]) {
      expect(groupSettings(menu("settings", who)).find((g) => g.label === "My settings")?.pages.some((r) => r.section === "settings-bola")).toBe(true);
      expect(resolve("#/settings/bola", who).route.section).toBe("settings-bola");
    }
    expect(menu("settings", without).some((r) => r.section === "settings-bola")).toBe(false);
    expect(resolve("#/settings/bola", without).route.section).not.toBe("settings-bola");
    const parts = (who: Permission[]) => settingsSearchEntries(groupSettings(menu("settings", who)), who).filter((e) => e.href.startsWith("#/settings/bola#")).map((e) => e.label);
    expect(parts(owner)).toEqual(["How Bola looks", "Bola's size", "What Bola learned"]);
    expect(parts(recruiter), "Settings' search leads nobody to a part they do not see").toEqual(["How Bola looks", "Bola's size"]);

    const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/me/preferences" ? {} : { items: lessons }))) as never);
    renderWithClient(<BolaSettings permissions={recruiter} />);
    expect(screen.getByRole("radiogroup", { name: "How Bola looks" })).toBeTruthy();
    await waitFor(() => { expect(screen.getByRole<HTMLInputElement>("radio", { name: "Silk light" }).checked, "the look everyone starts with").toBe(true); });
    expect(screen.queryByText("What Bola learned")).toBeNull();
    expect(get.mock.calls.map((c) => c[0]), "nor asked for").toEqual(["/v1/me/preferences"]);
    cleanup();
    renderWithClient(<BolaSettings permissions={owner} />);
    expect(await screen.findByRole("list", { name: "Corrections and ratings" })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "How Bola looks" })).toBeTruthy();
  });
});

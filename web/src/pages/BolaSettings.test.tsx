import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Permission } from "../api/client";
import { menu, resolve } from "../routes";
import { ok, renderWithClient } from "../test-utils";
import { BolaSettings } from "./BolaSettings";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const lessons = [
  { id: "lsn_1", rating: "down", question: "What is a candidate's notice period?", correction: "It is in the CV, under Availability.", createdAt: "2026-12-21T03:00:00Z" },
  { id: "lsn_2", rating: "up", question: "What should I do today?", correction: null, createdAt: "2026-12-20T03:00:00Z" },
];

describe("Settings › Bola", () => {
  it("lists what Bola learned, and a deleted one is gone", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: lessons }));
    const del = vi.spyOn(api, "DELETE").mockResolvedValue({ response: new Response(null, { status: 204 }) });
    renderWithClient(<BolaSettings />);
    const list = await screen.findByRole("list", { name: "Corrections and ratings" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("It is in the CV, under Availability.")).toBeTruthy();
    expect(within(list).getByText("No correction")).toBeTruthy();
    expect(within(list).getByText("Not helpful")).toBeTruthy();
    expect(within(list).getByText("Good answer")).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: "Delete: What is a candidate's notice period?" }));
    await waitFor(() => { expect(within(list).getAllByRole("listitem")).toHaveLength(1); });
    expect(del).toHaveBeenCalledWith("/v1/assistant/lessons/{lessonId}", { params: { path: { lessonId: "lsn_1" } } });
  });

  it("says how to teach Bola when nothing was learned yet", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<BolaSettings />);
    expect(await screen.findByText("Nothing yet. Use the thumbs under Bola's answers to teach it.")).toBeTruthy();
  });

  it("is in Settings for the owner only", () => {
    const owner: Permission[] = ["assistant:use", "assistant.lessons:manage"];
    const recruiter: Permission[] = ["assistant:use"];
    expect(menu("settings", owner).some((r) => r.section === "settings-bola")).toBe(true);
    expect(menu("settings", recruiter).some((r) => r.section === "settings-bola")).toBe(false);
    expect(resolve("#/settings/bola", owner).route.section).toBe("settings-bola");
    expect(resolve("#/settings/bola", recruiter).route.section).not.toBe("settings-bola");
  });
});

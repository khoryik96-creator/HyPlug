import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { clearToken, setToken } from "../auth";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { CvImports } from "./CvImports";
import { type AiUse, aiUseText } from "./ImportAiQuestion";

afterEach(() => { cleanup(); clearToken(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const USE: AiUse = { ask: true, tokens: 680_000, percentOfLeft: 68, percentOfMonth: 34 };
const anImport = { id: "cvi_1", source: "referral", createdAt: "2026-12-22T02:00:00Z", counts: { reading: 0, created: 0, added: 0, unread: 0, failed: 0, duplicate: 0 }, items: [] };
const item = { id: "cvf_1", fileName: "x.pdf", status: "reading", candidateId: null, candidateName: null, error: null, updatedAt: "2026-12-22T02:00:00Z" };

/** Import profiles with that many made-up CVs dropped on it, and what the API is asked. */
function dropped(files: number, use: AiUse) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  setToken(`h.${btoa(JSON.stringify({ tid: "tnt_1", sub: "usr_mei", jti: "sess_1", exp })).replace(/=+$/, "")}.s`);
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings()
    : path === "/v1/cv-imports/ai-use" ? use : { items: [] }))) as never);
  const post = vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { files?: { fileName: string }[] } }) => Promise.resolve(ok(
    path === "/v1/document-matches" ? { items: (init?.body?.files ?? []).map((f) => ({ fileName: f.fileName, sha256: "x", sameContent: null, sameName: [] })) } : anImport))) as never);
  const send = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify(item), { status: 201 })));
  vi.stubGlobal("fetch", send);
  renderWithClient(<CvImports initialSource="referral"
    initialFiles={Array.from({ length: files }, (_, i) => new File([`%PDF made-up CV ${String(i)}`], `cv ${String(i)}.pdf`, { type: "application/pdf" }))} />);
  const asked = () => (get.mock.calls as unknown as [string][]).filter(([path]) => path === "/v1/cv-imports/ai-use").length;
  const created = () => (post.mock.calls as unknown as [string, { body: unknown }][]).filter(([path]) => path === "/v1/cv-imports").map(([, init]) => init.body);
  return { asked, created, send };
}

describe("very many CVs dropped at once", () => {
  it("says what they take before anything starts, and reads them by the free rules when chosen", async () => {
    const { asked, created, send } = dropped(25, USE);
    fireEvent.click(await screen.findByRole("button", { name: "Import 25 files" }));
    const question = await screen.findByRole("alertdialog", { name: "Read them with the AI?" });
    expect(question.textContent).toContain("Read 25 files with the AI? That takes about 680,000 tokens: 34% of the month's AI, and 68% of what is left of it.");
    expect([asked(), created().length, send.mock.calls.length]).toEqual([1, 0, 0]);
    fireEvent.click(screen.getByRole("button", { name: "Read by the free rules" }));
    await waitFor(() => { expect(send).toHaveBeenCalledTimes(25); });
    expect(created()).toEqual([{ source: "referral", freeRules: true }]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("reads them with the AI when that is chosen, and starts nothing on Cancel", async () => {
    const { created, send } = dropped(25, USE);
    fireEvent.click(await screen.findByRole("button", { name: "Import 25 files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(created()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Import 25 files" }));
    fireEvent.click(await screen.findByRole("button", { name: "Read with the AI" }));
    await waitFor(() => { expect(send).toHaveBeenCalledTimes(25); });
    expect(created()).toEqual([{ source: "referral" }]);
  });

  it("asks nothing for a small upload, nor when they take little of what is left", async () => {
    const few = dropped(3, USE);
    fireEvent.click(await screen.findByRole("button", { name: "Import 3 files" }));
    await waitFor(() => { expect(few.send).toHaveBeenCalledTimes(3); });
    expect(few.asked()).toBe(0);
    cleanup();
    const little = dropped(25, { ...USE, ask: false });
    fireEvent.click(await screen.findByRole("button", { name: "Import 25 files" }));
    await waitFor(() => { expect(little.send).toHaveBeenCalledTimes(25); });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("puts what they take in plain words", () => {
    expect(aiUseText({ ask: true, tokens: 3_400_000, percentOfLeft: 100, percentOfMonth: 170 }))
      .toBe("about 3,400,000 tokens: more than a whole month's AI, and all that is left of it");
    expect(aiUseText({ ask: true, tokens: 80_000, percentOfLeft: 40, percentOfMonth: null })).toBe("about 80,000 tokens: 40% of what is left of this month's AI");
  });
});

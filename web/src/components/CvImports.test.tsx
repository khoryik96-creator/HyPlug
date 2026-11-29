import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { clearToken, setToken } from "../auth";
import { ok, renderWithClient, testFieldSettings } from "../test-utils";
import { CvImports } from "./CvImports";

afterEach(() => {
  cleanup();
  clearToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const tokenOf = (sub: string, exp: number) =>
  `h.${btoa(JSON.stringify({ tid: "tnt_1", sub, jti: "sess_1", exp })).replace(/=+$/, "")}.s`;
const pdf = (name: string) => new File([`%PDF invented CV of ${name}`], name, { type: "application/pdf" });
const anImport = { id: "cvi_1", source: "linkedin", createdAt: "2026-11-05T02:00:00Z", counts: { reading: 0, created: 0, added: 0, unread: 0, failed: 0, duplicate: 0 }, items: [] };
const item = { id: "cvf_1", fileName: "x.pdf", status: "reading", candidateId: null, candidateName: null, error: null, updatedAt: "2026-11-05T02:00:00Z" };

/** The API: nothing already here (or same-name CVs for the names in asks), an import, and each file taken. */
function serve(asks: string[] = []) {
  vi.spyOn(api, "GET").mockImplementation(((path: string) =>
    Promise.resolve(ok(path === "/v1/settings/fields" ? testFieldSettings() : { items: [] }))) as never);
  vi.spyOn(api, "POST").mockImplementation(((path: string, init?: { body?: { files?: { fileName: string }[] } }) => Promise.resolve(ok(
    path === "/v1/document-matches"
      ? { items: (init?.body?.files ?? []).map((f) => ({
        fileName: f.fileName, sha256: "x", sameContent: null,
        sameName: asks.includes(f.fileName) ? [{ documentId: "doc_1", candidateId: "cand_9", candidateName: "Aina Invented", fileName: f.fileName, createdAt: "2026-11-03T02:00:00Z" }] : [],
      })) }
      : anImport,
  ))) as never);
}
const filesListed = () => within(screen.getByRole("list", { name: "Files to import" })).getAllByRole("listitem").map((li) => li.textContent);

describe("importing CVs while the sign-in is renewed", () => {
  it("carries on with the renewed sign-in, sending it", async () => {
    setToken(tokenOf("usr_aina", 1_000));
    serve();
    const renewed = tokenOf("usr_aina", 2_000);
    const send = vi.fn().mockImplementation(() => {
      setToken(renewed); // renewed quietly while the first file goes
      return Promise.resolve(new Response(JSON.stringify(item), { status: 201 }));
    });
    vi.stubGlobal("fetch", send);
    renderWithClient(<CvImports initialFiles={[pdf("one.pdf"), pdf("two.pdf")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Import 2 files" }));
    await waitFor(() => { expect(send).toHaveBeenCalledTimes(2); });
    expect(screen.queryByText(/Your sign-in changed/)).toBeNull();
    expect(new Headers((send.mock.calls[1] as [string, RequestInit])[1].headers).get("Authorization")).toBe(`Bearer ${renewed}`);
  });

  it("stops when the tab is now signed in as someone else", async () => {
    setToken(tokenOf("usr_aina", 1_000));
    serve();
    const send = vi.fn().mockImplementation(() => {
      setToken(tokenOf("usr_lim", 2_000));
      return Promise.resolve(new Response(JSON.stringify(item), { status: 201 }));
    });
    vi.stubGlobal("fetch", send);
    renderWithClient(<CvImports initialFiles={[pdf("one.pdf"), pdf("two.pdf")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Import 2 files" }));
    expect(await screen.findByText(/two.pdf: Your sign-in changed/)).toBeTruthy();
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("CVs dropped on the page while an import is busy", () => {
  it("are kept for the next import, not lost when it finishes", async () => {
    serve();
    let finish!: () => void;
    const send = vi.fn().mockImplementation(() => new Promise((resolve) => {
      finish = () => { resolve(new Response(JSON.stringify(item), { status: 201 })); };
    }));
    vi.stubGlobal("fetch", send);
    const view = renderWithClient(<CvImports initialFiles={[pdf("first.pdf")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Import 1 file" }));
    await waitFor(() => { expect(send).toHaveBeenCalledTimes(1); });
    view.rerender(<CvImports initialFiles={[pdf("first.pdf")]} moreFiles={{ files: [pdf("later.pdf")], at: 1 }} />);
    finish();
    await waitFor(() => { expect(screen.getByRole("button", { name: "Import 1 file" })).not.toHaveProperty("disabled", true); });
    expect(filesListed()).toEqual(["later.pdf×"]);
  });

  it("clear the question about same-name CVs, so every file is checked again", async () => {
    serve(["Aina CV.pdf"]);
    const view = renderWithClient(<CvImports initialFiles={[pdf("Aina CV.pdf")]} />);
    fireEvent.click(await screen.findByRole("button", { name: "Import 1 file" }));
    expect(await screen.findByRole("group", { name: "Files with the same name as a CV already here" })).toBeTruthy();
    view.rerender(<CvImports initialFiles={[pdf("Aina CV.pdf")]} moreFiles={{ files: [pdf("later.pdf")], at: 1 }} />);
    expect(screen.queryByRole("group", { name: "Files with the same name as a CV already here" })).toBeNull();
    expect(screen.getByRole("button", { name: "Import 2 files" })).toBeTruthy();
    expect(filesListed()).toEqual(["Aina CV.pdf×", "later.pdf×"]);
  });
});

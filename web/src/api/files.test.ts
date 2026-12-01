import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadExport, fetchMadeFile, MADE_WAIT_MS } from "./files";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("downloadExport", () => {
  it("sends the search and saves the file under the name the API gives", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("x", {
      status: 200, headers: { "Content-Disposition": `attachment; filename="Candidates 22 Nov 2026.xlsx"`, "Content-Type": "application/octet-stream" },
    }));
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("URL", class extends URL { static override createObjectURL = vi.fn().mockReturnValue("blob:x"); static override revokeObjectURL = vi.fn(); });
    let saved = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved = this.download; });
    await downloadExport("/v1/candidates/export", { format: "xlsx", search: { q: "Siti" } });
    expect(saved).toBe("Candidates 22 Nov 2026.xlsx");
    const [path, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/v1/candidates/export");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ format: "xlsx", search: { q: "Siti" } });
  });

  it("throws the API's error (too many rows)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: "EXPORT_TOO_LARGE", message: "That finds more than 10000. Narrow the search and export again.", requestId: "req_1" },
    }), { status: 422 })));
    await expect(downloadExport("/v1/companies/export?format=csv")).rejects.toThrow(/Narrow the search/);
  });
});

// A Word attachment is previewed as the PDF the server makes of it: asked for
// until it is made, then read; or why it could not be made.
describe("fetchMadeFile", () => {
  const path = "/v1/outlook/messages/omg_1/attachments/att1/pdf";
  const status = (s: string, error: string | null = null) => new Response(JSON.stringify({ status: s, error }), { status: 202 });

  it("asks until the PDF is made, then reads it", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(status("queued"))
      .mockResolvedValueOnce(status("queued"))
      .mockResolvedValueOnce(status("ready"))
      .mockResolvedValueOnce(new Response("%PDF-1.4", { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const waits: number[] = [];
    const blob = await fetchMadeFile(path, "application/pdf", undefined, (ms) => { waits.push(ms); return Promise.resolve(); });
    expect(blob.type).toBe("application/pdf");
    expect(await blob.text()).toBe("%PDF-1.4");
    const calls = fetch.mock.calls as [string, RequestInit][];
    expect(calls.map(([p, init]) => `${init.method ?? "GET"} ${p}`)).toEqual([`POST ${path}`, `POST ${path}`, `POST ${path}`, `GET ${path}`]);
    expect(waits).toEqual([500, 1000]); // a little longer each time
  });

  it("says why no PDF could be made, and stops after a while", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(status("failed", "LibreOffice could not turn this document into a PDF")));
    await expect(fetchMadeFile(path, "application/pdf")).rejects.toThrow(/LibreOffice could not.*Download it to open it in Word/);

    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(status("queued"))));
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const wait = () => { now += MADE_WAIT_MS / 2 + 1; return Promise.resolve(); };
    await expect(fetchMadeFile(path, "application/pdf", undefined, wait)).rejects.toThrow(/taking a while/);
  });
});

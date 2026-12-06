import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, type Schemas } from "../api/client";
import * as files from "../api/files";
import { failure, ok, renderWithClient } from "../test-utils";
import { JobDescriptionView } from "./JobDescriptionView";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A frame's address once its PDF has been measured (its zoom is known then). */
const opened = async (title: string) => {
  await waitFor(() => { expect(screen.getByTitle(title).getAttribute("src")).toBeTruthy(); });
  return screen.getByTitle(title).getAttribute("src") ?? "";
};

const jd = (over: Partial<Schemas["JdFile"]>): Schemas["JdFile"] => ({
  id: "jdf_1", jobId: "job_1", fileName: "Finance Manager JD.pdf", contentType: "application/pdf", sizeBytes: 1000, status: "read", error: null,
  details: null, pdfStatus: null, createdAt: "2026-11-17T00:00:00Z", ...over,
});

describe("a job's description", () => {
  it("shows the uploaded file as it is, not the text pasted", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd({})] }));
    vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
    globalThis.URL.createObjectURL = vi.fn(() => "blob:jd");
    globalThis.URL.revokeObjectURL = vi.fn();
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    const src = await opened("Finance Manager JD.pdf");
    expect(src).toContain("blob:jd");
    expect(src, "never stretched past its actual size on a wide page").toMatch(/#navpanes=0&zoom=\d+$/);
    expect(screen.queryByText("Pasted text")).toBeNull();
  });

  it("shows a Word file as it looks (its PDF copy), not the text read from it", async () => {
    const word = { fileName: "JD.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      details: { title: null, location: null, country: null, workType: null, workArrangement: null, salaryText: null, closesOn: null, description: "Lead the finance team." } };
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd({ ...word, pdfStatus: "ready" })] }));
    const fetch = vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
    globalThis.URL.createObjectURL = vi.fn(() => "blob:jd");
    globalThis.URL.revokeObjectURL = vi.fn();
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect(await opened("JD.docx")).toContain("blob:jd");
    expect(fetch.mock.calls[0]?.[0]).toBe("/v1/jd-files/jdf_1/pdf");
    expect(screen.queryByText("Lead the finance team.")).toBeNull();
  });

  it("asks once for the PDF copy of a Word file uploaded before previews, and falls back to its text if it fails", async () => {
    const word = { fileName: "JD.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      details: { title: null, location: null, country: null, workType: null, workArrangement: null, salaryText: null, closesOn: null, description: "Lead the finance team." } };
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd(word)] }));
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(jd({ ...word, pdfStatus: "queued" })));
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect((await screen.findByRole("status")).textContent).toContain("Making a preview of the Word file");
    expect(screen.getByText("Lead the finance team."), "its text meanwhile").toBeTruthy();
    await waitFor(() => { expect(post).toHaveBeenCalledTimes(1); });
    cleanup();
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd({ ...word, pdfStatus: "failed" })] }));
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect(await screen.findByText("Lead the finance team.")).toBeTruthy();
  });

  it("says why when the PDF copy cannot be asked for, and keeps the text", async () => {
    const word = { fileName: "JD.docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      details: { title: null, location: null, country: null, workType: null, workArrangement: null, salaryText: null, closesOn: null, description: "Lead the finance team." } };
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd(word)] }));
    vi.spyOn(api, "POST").mockResolvedValue(failure("INTERNAL", "Something went wrong", undefined, 500));
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    expect(screen.queryByText(/Making a preview/)).toBeNull();
    expect(screen.getByText("Lead the finance team.")).toBeTruthy();
  });

  it("shows the text of a scan browsers cannot draw (TIFF), not a broken picture, and asks for no Word preview of it", async () => {
    const scan = { fileName: "JD scan.tif", contentType: "image/tiff",
      details: { title: null, location: null, country: null, workType: null, workArrangement: null, salaryText: null, closesOn: null, description: "Lead the finance team." } };
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [jd(scan)] }));
    const fetch = vi.spyOn(files, "fetchFile");
    const post = vi.spyOn(api, "POST");
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect(await screen.findByText("Lead the finance team.")).toBeTruthy();
    expect(screen.getByText(/A TIFF picture: browsers cannot show it here/)).toBeTruthy();
    expect(screen.queryByText(/Making a preview/)).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it("shows what was pasted when no file was uploaded", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(ok({ items: [] }));
    renderWithClient(<JobDescriptionView jobId="job_1" pasted="Pasted text" />);
    expect(await screen.findByText("Pasted text")).toBeTruthy();
  });
});

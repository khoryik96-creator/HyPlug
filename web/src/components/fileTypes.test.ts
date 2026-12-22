import { expect, it } from "vitest";

import { CV_TYPES } from "./DropZone";
import { JD_TYPES } from "./JdDrop";

it("offers iPhone pictures (HEIC) for CVs and job descriptions, as the server reads them (1.118.0)", () => {
  for (const types of [CV_TYPES, JD_TYPES]) {
    expect(types.split(",")).toEqual(expect.arrayContaining([".heic", ".heif", ".jpg", ".png", ".pdf"]));
  }
});

it("shows a PDF or a picture in the page, but not an iPhone picture (HEIC) nor a TIFF scan, which browsers cannot draw", async () => {
  const { browserShows } = await import("../fileShown");
  expect(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/bmp"].every(browserShows)).toBe(true);
  expect(browserShows("image/heic")).toBe(false);
  expect(browserShows("image/tiff")).toBe(false);
  expect(browserShows("application/msword")).toBe(false);
  const { previewOf } = await import("../api/files");
  expect(previewOf("doc_1", "image/jpeg", null)).toEqual({ path: "/v1/documents/doc_1/file", type: "image/jpeg" });
  expect(previewOf("doc_1", "image/heic", null), "offered to download, not opened broken").toBeNull();
  expect(previewOf("doc_1", "image/tiff", null)).toBeNull();
  expect(previewOf("doc_1", "application/msword", "ready")).toEqual({ path: "/v1/documents/doc_1/pdf", type: "application/pdf" });
});

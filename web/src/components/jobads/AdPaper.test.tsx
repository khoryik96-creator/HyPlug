import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { Schemas } from "../../api/client";
import * as files from "../../api/files";
import { renderWithClient } from "../../test-utils";
import { AdPaper } from "./AdPaper";
import type { Ad, Shown } from "./adState";
import { AD, holdAds, LIVE } from "./adTestKit";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const paper = (ad: Ad, shown: Shown, over: { live?: boolean; writing?: boolean } = {}) => {
  const onShow = vi.fn();
  renderWithClient(<AdPaper ad={ad} shown={shown} agency="Bintang" live={over.live ?? false} writing={over.writing ?? false} onShow={onShow}>tools</AdPaper>);
  return onShow;
};
const texts = (el: HTMLElement, tag: string) => [...el.querySelectorAll(tag)].map((e) => e.textContent);
const JD: Schemas["JdFile"] = {
  id: "jdf_1", jobId: AD.jobId, fileName: "Finance Manager JD.pdf", contentType: "application/pdf", sizeBytes: 1000,
  status: "read", error: null, details: null, pdfStatus: null, createdAt: "2026-11-01T00:00:00Z",
};

it("shows the blind ad as the careers page does, without a word of the client", () => {
  holdAds();
  const onShow = paper({ ...AD, closesOn: "2099-01-31" }, "blind");
  const ad = screen.getByRole("article");
  expect(texts(ad, "h3")).toEqual(["Finance Manager"]);
  expect(texts(ad, "header p")).toEqual(["Bintang · Careers"]);
  expect(texts(ad, "header li")).toEqual(["Shah Alam, Malaysia", "Full time", "RM 9,000", "Apply by 31 Jan 2099"]);
  const text = screen.getByRole("region", { name: "Blind ad" });
  expect(texts(text, "h4")).toEqual(["Skills and tools", "What you will do"]);
  expect(texts(text, "li")).toEqual(["SAP FICO", "Excel", "Run the close"]);
  expect(ad.textContent).not.toContain("Northwind");
  fireEvent.click(screen.getByRole("button", { name: "Original ad" }));
  expect(onShow).toHaveBeenCalledWith("original");
});

it("shows the original ad as written; what looks like HTML stays text", () => {
  holdAds();
  paper({ ...AD, description: `${AD.description ?? ""}\n<img src=x onerror=alert(1)>` }, "original");
  const ad = screen.getByRole("article");
  expect(texts(ad, "h3")).toEqual(["Finance Manager at Northwind"]);
  expect(texts(ad, "header li")[0]).toBe("Northwind hub, Shah Alam, Malaysia");
  expect(ad.querySelector("img")).toBeNull();
  expect(ad.textContent).toContain("<img src=x onerror=alert(1)>");
});

it("shows both, and which of them candidates see", () => {
  holdAds();
  paper(LIVE, "both", { live: true });
  const bands = () => ["Blind ad", "Original ad"].map((name) => screen.getByRole("region", { name }).querySelector("header p")?.textContent);
  expect(bands()).toEqual(["Blind ad · on your careers page", "Original ad"]);
  expect(screen.getByRole("button", { name: "Both" }).getAttribute("aria-pressed")).toBe("true");
  cleanup();
  paper({ ...LIVE, publishBlind: false }, "both", { live: true });
  expect(bands()).toEqual(["Blind ad", "Original ad · on your careers page"]);
  cleanup();
  paper(AD, "both");
  expect(bands(), "not up").toEqual(["Blind ad", "Original ad"]);
});

it("says the blind text is HyPlug's own while the AI writes", () => {
  holdAds();
  paper(AD, "blind", { writing: true });
  expect(screen.getByText("HyPlug's own quick version, until the AI's is written.")).toBeTruthy();
  cleanup();
  paper({ ...AD, blindEdited: true }, "blind", { writing: true });
  expect(screen.getByText("The blind ad as it was, until the AI's new one is written.")).toBeTruthy();
  cleanup();
  paper({ ...AD, blindDescription: null }, "blind");
  expect(screen.getByRole("region", { name: "Blind ad" }).textContent).toBe("No text yet.");
});

it("opens the original on the client's own JD file, the ad's text a click away", async () => {
  holdAds({ jds: [JD] });
  vi.spyOn(files, "fetchFile").mockResolvedValue(new Blob(["%PDF"], { type: "application/pdf" }));
  globalThis.URL.createObjectURL = vi.fn(() => "blob:jd");
  globalThis.URL.revokeObjectURL = vi.fn();
  paper(AD, "original");
  const text = screen.getByRole("region", { name: "Original ad" });
  await waitFor(() => { expect(within(text).getByTitle("Finance Manager JD.pdf").getAttribute("src")).toContain("blob:jd"); }); // opened once its page is measured
  expect(text.textContent).not.toContain("Northwind is growing.");
  fireEvent.click(within(text).getByRole("button", { name: "Ad text" }));
  expect(text.textContent).toContain("Northwind is growing.");
});

it("opens the original on its text where that is what candidates read", async () => {
  const { get } = holdAds({ jds: [JD] });
  paper({ ...LIVE, publishBlind: false }, "original");
  const text = await screen.findByRole("button", { name: "Ad text" });
  expect(text.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("region", { name: "Original ad" }).textContent).toContain("Northwind is growing.");
  expect(get).toHaveBeenCalledWith("/v1/jobs/{jobId}/jd-files", { params: { path: { jobId: AD.jobId } } });
});

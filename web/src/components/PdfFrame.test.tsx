import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { deflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PdfFrame, pdfText, pdfZoom, RESIZE_SETTLE_MS, widestPage } from "./PdfFrame";

/** A PDF file with these page boxes (none: a Letter page is taken). */
const pdf = (text = "%PDF-1.4 no page box here") => new Blob([text], { type: "application/pdf" });
/** The page's security rules let it fetch nothing but the app's own server: a blob: address cannot be read again. */
const fetchBlocked = vi.fn(() => Promise.reject(new TypeError("Refused to connect: Content Security Policy")));
beforeEach(() => { vi.stubGlobal("fetch", fetchBlocked); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); fetchBlocked.mockClear(); });

/** The frame's width, as the browser lays it out (jsdom lays out nothing). */
const wide = (px: number) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);
/** The frame's address once the PDF's page has been measured. */
const opened = async (title: string) => {
  await waitFor(() => { expect(screen.getByTitle(title).getAttribute("src")).toBeTruthy(); });
  return screen.getByTitle(title).getAttribute("src") ?? "";
};

/** A PDF made the modern way: its page objects packed (zlib) into an object stream. */
function packedPdf(pages: string): Uint8Array<ArrayBuffer> {
  const packed = deflateSync(Buffer.from(`3 0 4 60 ${pages}`, "latin1"));
  const head = Buffer.from(`%PDF-1.7\n5 0 obj\n<< /Type /ObjStm /N 2 /First 8 /Filter /FlateDecode /Length ${String(packed.length)} >>\nstream\n`, "latin1");
  return new Uint8Array(Buffer.concat([head, packed, Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1")]));
}

describe("a PDF shown in the page", () => {
  it("fits a page's width in the frame, never above its actual size", () => {
    expect(pdfZoom(1348), "a wide pane: actual size, not 168%").toBe(100);
    expect(pdfZoom(832)).toBe(100);
    const narrow = pdfZoom(500);
    expect(narrow).toBeLessThan(100);
    expect(narrow).toBeGreaterThan(55); // the page's whole width still shows
    expect(pdfZoom(0), "never so small it cannot be read").toBeGreaterThanOrEqual(25);
    expect(pdfZoom(1000, 842), "a landscape A4 page in a 1,000 px pane: its whole width").toBeLessThan(89);
  });

  it("reads the widest page from the PDF, a turned page on its side", () => {
    expect(widestPage("1 0 obj << /Type /Page /MediaBox [0 0 595.28 841.89] >>")).toBeCloseTo(595.28);
    expect(widestPage("<< /MediaBox [0 0 595 842] >> << /MediaBox [ 0 0 842 595 ] >>"), "a landscape page among portrait ones").toBe(842);
    expect(widestPage("<< /MediaBox [0 0 595 842] /Rotate 90 >>")).toBe(842);
    expect(widestPage("%PDF-1.7 compressed, nothing to read")).toBeNull();
  });

  it("reads page boxes packed into an object stream, as most PDFs made today keep them", async () => {
    const bytes = packedPdf("<< /Type /Page /MediaBox [0 0 842 595] >> << /Type /Pages /Kids [3 0 R] >>");
    expect(widestPage(new TextDecoder("latin1").decode(bytes)), "not readable as it is").toBeNull();
    expect(widestPage(await pdfText(bytes))).toBe(842);
    expect(widestPage(await pdfText(new Uint8Array(Buffer.from("%PDF-1.7\n<< /Type /ObjStm /Filter /FlateDecode /Length 5 >>\nstream\nnot z\nendstream", "latin1"))))).toBeNull();
  });

  it("opens the PDF at that zoom in a wide frame, not stretched to its width", async () => {
    wide(1348);
    render(<PdfFrame className="x" title="Finance Manager JD.pdf" url="blob:jd" file={pdf()} />);
    const src = await opened("Finance Manager JD.pdf");
    expect(src).toBe("blob:jd#navpanes=0&zoom=100");
    expect(src).not.toContain("FitH");
  });

  it("opens it smaller in a narrow frame, its whole width showing", async () => {
    wide(500);
    render(<PdfFrame className="x" title="Invoice.pdf" url="blob:inv" file={pdf()} />);
    expect(await opened("Invoice.pdf")).toBe(`blob:inv#navpanes=0&zoom=${String(pdfZoom(500))}`);
  });

  it("opens a landscape page smaller than a portrait one, so its right edge is not cut off", async () => {
    wide(1000);
    render(<PdfFrame className="x" title="Timesheet.pdf" url="blob:ts" file={pdf("%PDF-1.4 1 0 obj << /Type /Page /MediaBox [0 0 842 595] >> endobj")} />);
    expect(await opened("Timesheet.pdf")).toBe(`blob:ts#navpanes=0&zoom=${String(pdfZoom(1000, 842))}`);
    expect(pdfZoom(1000, 842)).toBeLessThan(100);
    expect(fetchBlocked, "read from the file it was given: the page may not fetch its address again").not.toHaveBeenCalled();
  });

  it("measures a packed landscape page too", async () => {
    wide(1000);
    const packed = packedPdf("<< /Type /Page /MediaBox [0 0 842 595] >> << /Type /Pages >>");
    render(<PdfFrame className="x" title="Slides.pdf" url="blob:sl" file={new Blob([packed.slice().buffer], { type: "application/pdf" })} />);
    expect(await opened("Slides.pdf")).toBe(`blob:sl#navpanes=0&zoom=${String(pdfZoom(1000, 842))}`);
  });

  it("opens it again at the zoom a new width needs: shown after being hidden, then Side by side", async () => {
    let resized = () => undefined as unknown;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => unknown) { resized = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    const width = wide(0); // laid out while hidden
    render(<PdfFrame className="x" title="Finance Manager JD.pdf" url="blob:jd" file={pdf()} />);
    expect(await opened("Finance Manager JD.pdf")).toBe("blob:jd#navpanes=0&zoom=25");
    const src = () => screen.getByTitle("Finance Manager JD.pdf").getAttribute("src");
    vi.useFakeTimers();

    width.mockReturnValue(1348); // shown
    act(() => { resized(); vi.advanceTimersByTime(RESIZE_SETTLE_MS); });
    expect(src()).toBe("blob:jd#navpanes=0&zoom=100");

    width.mockReturnValue(500); // half the width: the page would be cut off at 100%
    act(() => { resized(); });
    expect(src(), "not with every step of a drag").toBe("blob:jd#navpanes=0&zoom=100");
    act(() => { vi.advanceTimersByTime(RESIZE_SETTLE_MS); });
    expect(src()).toBe(`blob:jd#navpanes=0&zoom=${String(pdfZoom(500))}`);
  });

  it("keeps its zoom, and so its place, while hidden behind another tab", async () => {
    let resized = () => undefined as unknown;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => unknown) { resized = callback; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    const width = wide(1348);
    render(<PdfFrame className="x" title="Dana Lim CV.pdf" url="blob:cv" file={pdf()} />);
    expect(await opened("Dana Lim CV.pdf")).toBe("blob:cv#navpanes=0&zoom=100");
    const frame = screen.getByTitle("Dana Lim CV.pdf");
    vi.useFakeTimers();
    for (const px of [0, 1348]) { // hidden, then shown again
      width.mockReturnValue(px);
      act(() => { resized(); vi.advanceTimersByTime(RESIZE_SETTLE_MS); });
      expect(screen.getByTitle("Dana Lim CV.pdf"), "the same viewer: a new one would open at the first page").toBe(frame);
    }
    expect(frame.getAttribute("src")).toBe("blob:cv#navpanes=0&zoom=100");
  });
});

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PdfFrame, pdfZoom } from "./PdfFrame";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The frame's width, as the browser lays it out (jsdom lays out nothing). */
const wide = (px: number) => vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px);

describe("a PDF shown in the page", () => {
  it("fits a page's width in the frame, never above its actual size", () => {
    expect(pdfZoom(1348), "a wide pane: actual size, not 168%").toBe(100);
    expect(pdfZoom(832)).toBe(100);
    const narrow = pdfZoom(500);
    expect(narrow).toBeLessThan(100);
    expect(narrow).toBeGreaterThan(55); // the page's whole width still shows
    expect(pdfZoom(0), "never so small it cannot be read").toBeGreaterThanOrEqual(25);
  });

  it("opens the PDF at that zoom in a wide frame, not stretched to its width", () => {
    wide(1348);
    render(<PdfFrame className="x" title="Finance Manager JD.pdf" url="blob:jd" />);
    const src = screen.getByTitle("Finance Manager JD.pdf").getAttribute("src") ?? "";
    expect(src).toBe("blob:jd#navpanes=0&zoom=100");
    expect(src).not.toContain("FitH");
  });

  it("opens it smaller in a narrow frame, its whole width showing", () => {
    wide(500);
    render(<PdfFrame className="x" title="Invoice.pdf" url="blob:inv" />);
    expect(screen.getByTitle("Invoice.pdf").getAttribute("src")).toBe(`blob:inv#navpanes=0&zoom=${String(pdfZoom(500))}`);
  });
});

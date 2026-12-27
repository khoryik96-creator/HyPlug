import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CvPages } from "./CvPages";
import { closePdf, openPdf, type PdfDoc } from "./pdfDoc";

const layers = vi.hoisted(() => ({ cancel: vi.fn() }));
vi.mock("./pdfDoc", () => ({
  PIXELS: 96 / 72, openPdf: vi.fn(), closePdf: vi.fn(),
  pdfLibrary: () => Promise.resolve({ pdfjs: {
    OPS: { setFont: 1, showText: 2 },
    TextLayer: class {
      private readonly at: HTMLElement;
      constructor({ container }: { container: HTMLElement }) { this.at = container; }
      render() { const s = document.createElement("span"); s.textContent = "SAP and month-end"; this.at.append(s); return Promise.resolve(); }
      cancel = layers.cancel;
    },
  } }),
}));

/** Pages of 600 by 800 points holding these texts. */
function doc(texts: string[], more: Record<string, unknown> = {}): PdfDoc {
  return {
    numPages: texts.length,
    getPage: (n: number) => Promise.resolve({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale, scale, transform: [scale, 0, 0, -scale, 0, 800 * scale],
        convertToViewportPoint: (x: number, y: number) => [x * scale, (800 - y) * scale] }),
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
      streamTextContent: () => null,
      getTextContent: () => Promise.resolve({ items: [{ str: texts[n - 1] ?? "", fontName: "f1", width: 90, transform: [10, 0, 0, 10, 60, 700], hasEOL: false }] }),
      getOperatorList: () => Promise.resolve({ fnArray: [], argsArray: [] }),
      getAnnotations: () => Promise.resolve([
        { subtype: "Link", url: "https://example.com/work", rect: [60, 690, 160, 702] },
        { subtype: "Link", url: "javascript:alert(1)", rect: [0, 0, 10, 10] },
        { subtype: "Widget", rect: [0, 0, 10, 10] },
      ]),
      ...more,
    }),
  } as unknown as PdfDoc;
}
const file = new Blob(["%PDF-"], { type: "application/pdf" });
const PROPS = { file, title: "CV of Dana Lim", zoom: null, most: 1.15, words: [], at: -1, onFail: vi.fn() };
const scrolled = vi.fn();
const wide = (px: number) => { Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => px }); };

beforeEach(() => {
  vi.clearAllMocks();
  wide(828); // 800 beside the grey around the pages
  Element.prototype.scrollTo = scrolled;
});
afterEach(cleanup);

describe("a CV's own pages", () => {
  it("are as wide as the space they have, up to the most, and say how many they are", async () => {
    vi.mocked(openPdf).mockResolvedValue(doc(["One", "Two"]));
    const onPages = vi.fn(), onZoom = vi.fn();
    const { container, rerender } = render(<CvPages {...PROPS} onPages={onPages} onZoom={onZoom} />);
    const cv = screen.getByRole("document", { name: "CV of Dana Lim" });
    expect(cv.getAttribute("aria-busy"), "until it is there").toBe("true");
    await waitFor(() => { expect(onPages).toHaveBeenCalledWith(2); });
    // How many there are is told a moment before they are on the page.
    await waitFor(() => { expect(container.querySelector("canvas"), "the page is drawn").not.toBeNull(); });
    expect(cv.hasAttribute("aria-busy")).toBe(false);
    expect(container.querySelectorAll(".cv-sheet")).toHaveLength(2);
    expect(onZoom).toHaveBeenLastCalledWith(1); // 800 of 800
    rerender(<CvPages {...PROPS} zoom={1.3} onZoom={onZoom} />);
    expect(onZoom).toHaveBeenLastCalledWith(1.3);
    expect(cv.style.getPropertyValue("--zoom")).toBe("1.3");
  });

  it("are never blown up past the most", async () => {
    wide(2000);
    vi.mocked(openPdf).mockResolvedValue(doc(["One"]));
    const onZoom = vi.fn();
    render(<CvPages {...PROPS} onZoom={onZoom} />);
    await waitFor(() => { expect(onZoom).toHaveBeenLastCalledWith(1.15); });
  });

  it("have the searched words marked, and bring one after the other into view", async () => {
    vi.mocked(openPdf).mockResolvedValue(doc(["SAP and more", "Then sap again"]));
    const onMarks = vi.fn();
    const { container, rerender } = render(<CvPages {...PROPS} words={["sap"]} onMarks={onMarks} />);
    await waitFor(() => { expect(onMarks).toHaveBeenCalledWith({ places: ["sap", "sap"], written: true }); });
    expect(container.querySelectorAll(".cv-mark")).toHaveLength(2);
    expect(container.querySelector(".cv-mark.cur")).toBeNull();
    const words = ["sap"];
    rerender(<CvPages {...PROPS} words={words} at={1} onMarks={onMarks} />);
    expect(container.querySelector(".cv-mark.cur")?.getAttribute("data-place")).toBe("1");
    expect(scrolled).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
    scrolled.mockClear();
    rerender(<CvPages {...PROPS} words={words} at={1} asked={1} onMarks={onMarks} />);
    expect(scrolled, "the same place asked for again").toHaveBeenCalledTimes(1);
    rerender(<CvPages {...PROPS} words={[]} onMarks={onMarks} />);
    expect(container.querySelectorAll(".cv-mark"), "nothing searched").toHaveLength(0);
  });

  it("open links to a website in a window of their own, and no other kind", async () => {
    vi.mocked(openPdf).mockResolvedValue(doc(["One"]));
    render(<CvPages {...PROPS} />);
    const link = await screen.findByRole("link", { name: "https://example.com/work" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("hand back a file that cannot be opened or drawn, to be shown another way", async () => {
    const locked = new Error("password");
    vi.mocked(openPdf).mockRejectedValue(locked);
    const onFail = vi.fn();
    const { unmount } = render(<CvPages {...PROPS} onFail={onFail} />);
    await waitFor(() => { expect(onFail).toHaveBeenCalledWith(locked); });
    unmount();
    const broken = new Error("broken picture");
    vi.mocked(openPdf).mockResolvedValue(doc(["One"], { render: () => ({ promise: Promise.reject(broken), cancel: vi.fn() }) }));
    render(<CvPages {...PROPS} onFail={onFail} />);
    await waitFor(() => { expect(onFail).toHaveBeenCalledWith(broken); });
  });

  it("are let go of when another CV is shown, also one that was still being opened", async () => {
    const first = doc(["One"]);
    vi.mocked(openPdf).mockResolvedValue(first);
    const { unmount } = render(<CvPages {...PROPS} />);
    await screen.findByRole("link");
    unmount();
    expect(closePdf).toHaveBeenCalledWith(first);
    expect(layers.cancel).toHaveBeenCalled();
    let opened: (d: PdfDoc) => void = () => undefined;
    vi.mocked(openPdf).mockReturnValue(new Promise((done) => { opened = done; }));
    const onPages = vi.fn();
    const second = render(<CvPages {...PROPS} onPages={onPages} />);
    second.unmount();
    const late = doc(["Two"]);
    await act(async () => { opened(late); await Promise.resolve(); });
    expect(closePdf).toHaveBeenCalledWith(late);
    expect(onPages).not.toHaveBeenCalled();
  });

  it("keep a selection of their words from jumping to the end of the page", async () => {
    vi.mocked(openPdf).mockResolvedValue(doc(["One"]));
    const { container } = render(<CvPages {...PROPS} />);
    await waitFor(() => { expect(container.querySelector(".cv-words .cv-end")).not.toBeNull(); });
    const words = container.querySelector(".cv-words"), run = words?.querySelector("span");
    const later = document.createElement("span");
    later.textContent = "a later line";
    words?.append(later); // the end is no longer the last
    const text = run?.firstChild;
    if (!words || !run || !text) throw new Error("no words");
    const select = (from: number, to: number) => { document.getSelection()?.setBaseAndExtent(text, from, text, to); fireEvent(document, new Event("selectionchange")); };
    select(0, 3);
    expect(words.classList.contains("selecting")).toBe(true);
    expect(run.nextElementSibling?.className, "right after the words selected").toBe("cv-end");
    document.getSelection()?.removeAllRanges();
    fireEvent(document, new Event("selectionchange"));
    expect(words.classList.contains("selecting")).toBe(false);
    expect(words.lastElementChild?.className).toBe("cv-end");
  });
});

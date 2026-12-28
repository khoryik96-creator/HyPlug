import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fetchDocumentFile, fetchFile } from "../../api/files";
import type { CvPages } from "../../components/cvPages/CvPages";
import { bySide } from "./useCvFiles";
import { nextZoom } from "../../components/cvPages/CvTools";
import { arif, CAN, cvOf, dana, hitOf, openCvs, pdfOf, serve } from "./cvsTestApi";

// jsdom draws nothing: the pages say what they were given, and what a test wants of them.
const drawn = vi.hoisted(() => ({ written: true, places: [] as string[], fails: false }));
vi.mock("../../components/cvPages/CvPages", async () => {
  const { useEffect, useRef } = await import("react");
  return {
    CvPages: function Pages({ title, zoom, words, at, asked, onPages, onMarks, onZoom, onFail }: Parameters<typeof CvPages>[0]) {
      const tell = useRef({ onPages, onMarks, onZoom, onFail }); // as the real one: told once, whatever is drawn again
      useEffect(() => { tell.current = { onPages, onMarks, onZoom, onFail }; });
      useEffect(() => {
        if (drawn.fails) { tell.current.onFail(new Error("a password")); return; }
        tell.current.onPages?.(2);
      }, []);
      const marked = words.join(",");
      useEffect(() => { if (!drawn.fails) tell.current.onMarks?.({ written: drawn.written, places: drawn.places }); }, [marked]);
      useEffect(() => { tell.current.onZoom?.(zoom ?? 0.93); }, [zoom]);
      return <div role="document" aria-label={title} data-words={words.join(",")} data-at={at} data-asked={asked} data-zoom={zoom ?? "wide"} />;
    },
  };
});
vi.mock("../../api/files", async (all) => ({ ...await all<typeof import("../../api/files")>(), fetchFile: vi.fn(), fetchDocumentFile: vi.fn() }));

beforeEach(() => {
  Object.assign(drawn, { written: true, places: [], fails: false });
  vi.mocked(fetchFile).mockImplementation((_, type) => Promise.resolve(new Blob(["%PDF-"], { type })));
  vi.mocked(fetchDocumentFile).mockResolvedValue(new Blob(["%PDF-"], { type: "application/pdf" }));
  URL.createObjectURL = vi.fn(() => "blob:cv");
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
});

const pages = (name: string) => screen.findByRole("document", { name: `CV of ${name}` });
const bar = () => within(screen.getByRole("group", { name: "The CV" }));
const formatted = (id: string, more: object = {}) => pdfOf(id, { id: `made_${id}`, source: "formatted", main: false, fileName: `HyPlug ${id}.docx`, contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pdfStatus: "ready", createdAt: "2026-12-01T00:00:00Z", ...more });

describe("the CV beside the list", () => {
  it("is shown as it looks, with its pages, larger and smaller, and its text when asked", async () => {
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] } });
    openCvs();
    const cv = await pages("Dana Lim");
    expect(bar().getByText("2 pages")).toBeTruthy();
    expect(bar().getByText("cv-cand_1.pdf")).toBeTruthy();
    const zoom = () => bar().getByTitle("As wide as there is room").textContent;
    expect(zoom()).toBe("93%");
    fireEvent.click(bar().getByRole("button", { name: "Bigger" }));
    expect(cv.dataset["zoom"]).toBe("1");
    expect(zoom()).toBe("100%");
    fireEvent.click(bar().getByRole("button", { name: "Smaller" }));
    expect(zoom()).toBe("90%");
    fireEvent.click(bar().getByTitle("As wide as there is room"));
    expect(cv.dataset["zoom"]).toBe("wide");
    expect(bar().getByRole("link", { name: "Open the CV in a window of its own" }).getAttribute("href")).toBe("blob:cv");
    fireEvent.click(bar().getByRole("button", { name: "Show its text" }));
    expect(await screen.findByText("the CV of cand_1")).toBeTruthy();
    expect(bar().queryByRole("button", { name: "Bigger" }), "no zoom for its text").toBeNull();
    expect(screen.getByRole("document", { name: "Text of the CV of Dana Lim" }).tabIndex, "the keyboard can scroll it").toBe(0);
    fireEvent.click(bar().getByRole("button", { name: "Show the CV as it looks" }));
    expect(await pages("Dana Lim")).toBeTruthy();
  });

  it("switches between their own CV and the formatted one, a side kept from person to person", async () => {
    serve({ people: [dana, arif], docs: { cand_1: [formatted("cand_1"), pdfOf("cand_1")], cand_2: [formatted("cand_2"), pdfOf("cand_2")] } });
    openCvs();
    await pages("Dana Lim");
    expect(bar().getByRole("button", { name: "Their CV" }).getAttribute("aria-pressed")).toBe("true");
    expect(bar().getByText("cv-cand_1.pdf")).toBeTruthy();
    fireEvent.click(bar().getByRole("button", { name: "Formatted" }));
    expect(bar().getByText("HyPlug cand_1.docx")).toBeTruthy();
    expect(bar().getByRole("button", { name: "Download the Word file" })).toBeTruthy();
    expect(bar().getByRole("button", { name: "Download as PDF" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await pages("Arif Rahman");
    expect(bar().getByText("HyPlug cand_2.docx"), "the formatted one again").toBeTruthy();
  });

  it("says when there is no formatted CV yet and makes one there; the next person shows what they have", async () => {
    serve({ people: [dana, arif], docs: { cand_1: [pdfOf("cand_1")], cand_2: [pdfOf("cand_2")] } });
    openCvs();
    await pages("Dana Lim");
    fireEvent.click(bar().getByRole("button", { name: "Formatted" }));
    expect(screen.getByText("No formatted CV of Dana Lim yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Format their CV" }));
    expect(await screen.findByRole("button", { name: "Format CV" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await pages("Arif Rahman"), "their own CV: the formatted side is empty").toBeTruthy();
    cleanup();
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] } });
    openCvs({ permissions: CAN.filter((p) => p !== "cvformats:create") });
    await pages("Dana Lim");
    fireEvent.click(bar().getByRole("button", { name: "Formatted" }));
    expect(screen.queryByRole("button", { name: "Format their CV" }), "not theirs to make").toBeNull();
  });

  it("lets one of several files be read, said with where it came from", async () => {
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1", { id: "doc_js", source: "jobstreet", fileName: "js.pdf", main: false, createdAt: "2026-12-02T00:00:00Z" }), pdfOf("cand_1"), pdfOf("cand_1", { id: "doc_ref", source: "reference", uploadedAs: "reference", fileName: "referee.pdf" })] } });
    openCvs();
    await pages("Dana Lim");
    const which = bar().getByLabelText<HTMLSelectElement>("Which file");
    expect([...which.options].map((o) => o.text), "a referee's file is no CV").toEqual(["JobStreet: js.pdf", "cv-cand_1.pdf"]);
    expect(which.selectedOptions[0]?.text, "their main one first").toBe("cv-cand_1.pdf");
    fireEvent.change(which, { target: { value: "doc_js" } });
    await waitFor(() => { expect(fetchFile).toHaveBeenLastCalledWith("/v1/documents/doc_js/file", "application/pdf", expect.anything()); });
  });

  it("counts the words marked on its pages and goes from place to place", async () => {
    drawn.places = ["sap", "ifrs", "sap"];
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] }, found: () => ({ items: [hitOf(dana, { matchedIn: ["cv"] })], terms: ["sap", "ifrs"] }),
      get: (path) => (path.endsWith("/highlights") ? { parts: [{ text: "SAP", match: true }, { text: " and ", match: false }, { text: "IFRS", match: true }], matches: 2 } : undefined) });
    openCvs();
    await pages("Dana Lim");
    fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: "sap ifrs" } });
    expect(await screen.findByText("3 places")).toBeTruthy();
    const cv = await pages("Dana Lim");
    expect(cv.dataset["words"]).toBe("sap,ifrs");
    expect(screen.getByRole("button", { name: /^SAP/ }).textContent).toBe("SAP 2");
    fireEvent.click(screen.getByRole("button", { name: "Go to the first" }));
    expect(cv.dataset["at"]).toBe("0");
    fireEvent.click(screen.getByRole("button", { name: "Next place (1 of 3)" }));
    expect(cv.dataset["at"]).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: /^IFRS/ }));
    expect([cv.dataset["at"], cv.dataset["asked"]], "its only place, asked for again: brought back into view").toEqual(["1", "3"]);
  });

  it("marks a new search's words from the start, also after Stop marking", async () => {
    drawn.places = ["sap", "sap"];
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] }, found: (body) => ({ items: [hitOf(dana, { matchedIn: ["cv"] })], terms: [body.q ?? ""] }) });
    openCvs();
    await pages("Dana Lim");
    const type = (q: string) => { fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: q } }); };
    type("sap");
    fireEvent.click(await screen.findByRole("button", { name: "Go to the first" }));
    fireEvent.click(screen.getByRole("button", { name: "Next place (1 of 2)" }));
    drawn.places = ["payroll", "payroll", "payroll"];
    type("payroll");
    expect(await screen.findByText("3 places")).toBeTruthy();
    expect((await pages("Dana Lim")).dataset["at"], "at none of them yet").toBe("-1");
    fireEvent.click(screen.getByRole("button", { name: "Go to the first" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop marking" }));
    expect((await pages("Dana Lim")).dataset["words"]).toBe("");
    drawn.places = ["ifrs"];
    type("ifrs");
    expect(await screen.findByText("1 place")).toBeTruthy();
    expect((await pages("Dana Lim")).dataset["words"], "other words: marked").toBe("ifrs");
  });

  it("starts at the first place of its text too with other words", async () => {
    serve({ people: [dana], found: (body) => ({ items: [hitOf(dana, { matchedIn: ["cv"] })], terms: [body.q ?? ""] }),
      get: (path) => (path.endsWith("/highlights") ? { parts: [{ text: "one", match: true }, { text: " and ", match: false }, { text: "two", match: true }], matches: 2 } : undefined) });
    openCvs();
    await screen.findByText("the CV of cand_1");
    const type = (q: string) => { fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: q } }); };
    type("sap");
    fireEvent.click(await screen.findByRole("button", { name: "Go to the first" }));
    expect(screen.getByRole("button", { name: "Next place (1 of 2)" })).toBeTruthy();
    type("payroll");
    expect(await screen.findByRole("button", { name: "Go to the first" })).toBeTruthy();
  });

  it("keeps the CV open when looking again in the background fails", async () => {
    const { reads } = serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] } });
    openCvs();
    await pages("Dana Lim");
    const before = reads.mock.calls.length;
    reads.mockRejectedValue(new TypeError("Failed to fetch"));
    vi.mocked(fetchFile).mockRejectedValue(new TypeError("Failed to fetch"));
    window.dispatchEvent(new Event("visibilitychange")); // back in HyPlug's window
    await waitFor(() => { expect(reads.mock.calls.slice(before).some((c) => (c[0] as string).endsWith("/documents"))).toBe(true); });
    await new Promise((r) => { setTimeout(r, 50); });
    expect(screen.getByRole("document", { name: "CV of Dana Lim" })).toBeTruthy();
    expect(bar().getByText("cv-cand_1.pdf")).toBeTruthy();
  });

  it("says that words cannot be marked on a scan, and shows its text marked instead", async () => {
    drawn.written = false;
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] }, found: () => ({ items: [hitOf(dana, { matchedIn: ["cv"] })], terms: ["sap"] }) });
    openCvs();
    await pages("Dana Lim");
    fireEvent.change(screen.getByLabelText("Search candidates"), { target: { value: "sap" } });
    expect(await screen.findByText("This CV is a picture: words cannot be marked on it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show its text, marked" }));
    expect(await screen.findByText("sap", { selector: "pre mark" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop marking" }));
    expect((await pages("Dana Lim")).dataset["words"], "the CV as it looks again, nothing marked").toBe("");
    expect(document.querySelector("pre.extracted")).toBeNull();
  });

  it("shows a file it cannot draw (a password on it) in the browser's own viewer", async () => {
    drawn.fails = true;
    serve({ people: [dana], docs: { cand_1: [pdfOf("cand_1")] } });
    openCvs();
    await waitFor(() => { expect(document.querySelector(".cvs-theirs iframe")).toBeTruthy(); });
  });

  it("reads the next person's CV ahead", async () => {
    serve({ people: [dana, arif], docs: { cand_1: [pdfOf("cand_1")], cand_2: [pdfOf("cand_2")] } });
    openCvs();
    await pages("Dana Lim");
    await waitFor(() => { expect(fetchFile).toHaveBeenCalledWith("/v1/documents/doc_cand_2/file", "application/pdf", expect.anything()); });
  });

  it("opens no CV for a role that may not, and still tells what it may", async () => {
    const { reads } = serve({ people: [dana] });
    openCvs({ permissions: ["candidates:read"] });
    expect(await screen.findByText("Your role does not open CVs. Their details are beside.")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "About Dana Lim" }).textContent).toContain("Shah Alam");
    expect(reads.mock.calls.some((c) => String(c[0]).includes("/documents"))).toBe(false);
  });

  it("gives the CV all the room when asked, and remembers it", async () => {
    serve({ people: [dana] });
    openCvs();
    await screen.findByText("the CV of cand_1");
    fireEvent.click(bar().getByRole("button", { name: "Details" }));
    expect(screen.queryByRole("complementary", { name: "About Dana Lim" })).toBeNull();
    cleanup();
    openCvs();
    await screen.findByText("the CV of cand_1");
    expect(bar().getByRole("button", { name: "Details" }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("the CV's bar", () => {
  it("steps the zoom up and down, also from between two steps", () => {
    expect([nextZoom(0.93, true), nextZoom(0.93, false), nextZoom(1, true), nextZoom(1, false), nextZoom(1.5, true), nextZoom(0.6, false)])
      .toEqual([1, 0.9, 1.15, 0.9, undefined, undefined]);
  });

  it("sorts someone's CVs by side, the newest first, without the referees' files", () => {
    const sides = bySide([cvOf("a", { id: "old" }), cvOf("a", { id: "made", source: "formatted" }), cvOf("a", { id: "new", source: "linkedin", createdAt: "2026-12-20T00:00:00Z" }), cvOf("a", { id: "ref", source: "reference", uploadedAs: "reference" })]);
    expect({ theirs: sides.theirs.map((d) => d.id), formatted: sides.formatted.map((d) => d.id) }).toEqual({ theirs: ["new", "old"], formatted: ["made"] });
  });
});

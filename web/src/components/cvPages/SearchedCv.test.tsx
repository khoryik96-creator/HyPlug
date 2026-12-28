// A CV opened from a search, as the candidate's page shows it: as the file
// looks, with the words marked on it.
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, type Document } from "../../api/client";
import { fetchDocumentFile, fetchFile } from "../../api/files";
import { failure, ok, renderWithClient } from "../../test-utils";
import { CandidateCv } from "../CandidateCv";
import { drawAsUsual, drawn } from "./standInPages";

vi.mock("./CvPages", () => import("./standInPages"));
vi.mock("../../api/files", async (all) => ({ ...await all<typeof import("../../api/files")>(), fetchFile: vi.fn(), fetchDocumentFile: vi.fn() }));

const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const cv = (fileName: string, contentType: string, more: Partial<Document> = {}): Document => ({
  id: "doc_1", candidateId: "cand_1", source: "original", uploadedAs: "original", main: true, fileName, contentType, sizeBytes: 10, sha256: "0".repeat(64),
  status: "extracted", pageCount: 1, extractor: "x", errorMessage: null, extractionWarnings: [], parseStatus: "parsed", parseError: null,
  extractedText: `text of ${fileName}`, pdfStatus: null, createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-01T00:00:00Z", ...more,
});
const PDF = cv("cv.pdf", "application/pdf");

const text = (...found: string[]) => ({ parts: found.flatMap((word) => [{ text: word, match: true }, { text: " and more, ", match: false }]), matches: found.length });
const FOUND = text("Finance", "SAP", "finance");

function open(doc: Document, { found = ok(FOUND), search = "finance OR SAP" }: { found?: unknown; search?: string } = {}) {
  const shown = { doc };
  const get = vi.spyOn(api, "GET").mockImplementation(((path: string) => Promise.resolve(
    path.endsWith("/highlights") ? found : path.endsWith("/documents") ? ok({ items: [shown.doc] }) : ok(shown.doc))) as never);
  const onStop = vi.fn();
  const { client } = renderWithClient(<CandidateCv candidateId="cand_1" highlight={search} onStopMarking={onStop} unified />);
  return { get, onStop, becomes: async (next: Document) => { shown.doc = next; await client.invalidateQueries(); } };
}
const pages = (name = "cv.pdf") => screen.findByRole("document", { name });
const press = (name: string | RegExp) => { fireEvent.click(screen.getByRole("button", { name })); };
const bar = () => within(screen.getByRole("button", { name: "Stop marking" }).closest<HTMLElement>(".marking") ?? document.body);

beforeEach(() => {
  drawAsUsual();
  drawn.places = ["finance", "sap", "finance"];
  vi.mocked(fetchFile).mockImplementation((_, type) => Promise.resolve(new Blob(["file"], { type })));
  vi.mocked(fetchDocumentFile).mockImplementation((doc) => Promise.resolve(new Blob(["file"], { type: doc.contentType })));
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:cv", revokeObjectURL: vi.fn() }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("a CV opened from a search", () => {
  it("is shown as it looks, its words marked, and goes from place to place", async () => {
    const { get } = open(PDF);
    const shown = await pages();
    await waitFor(() => { expect(shown.dataset["words"]).toBe("finance,sap"); });
    expect(get).toHaveBeenCalledWith("/v1/documents/{documentId}/highlights", { params: { path: { documentId: "doc_1" }, query: { boolean: "finance OR SAP" } } });
    expect(document.querySelector("iframe, pre.extracted"), "not the browser's own viewer, on which nothing can be marked, nor its text").toBeNull();
    expect(bar().getByText(/3 places for/).textContent).toBe("3 places for finance OR SAP");
    expect(shown.dataset["at"], "at none of them yet").toBe("-1");
    const at = () => shown.dataset["at"];
    press("Finance 2");
    expect(at()).toBe("0");
    press("Finance 2");
    expect(at()).toBe("2");
    press("Finance 2");
    expect(at(), "round to its first").toBe("0");
    press("Next place (1 of 3)");
    expect(at()).toBe("1");
    press("SAP 1");
    expect([at(), shown.dataset["asked"]], "its only place: brought back into view").toEqual(["1", "5"]);
  });

  it("comes up under the bars at the top with a place gone to, where it stands lower or higher than the window shows", async () => {
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const topbar = Object.assign(document.createElement("header"), { className: "topbar" });
    Object.defineProperty(topbar, "offsetHeight", { value: 60 });
    document.body.append(topbar);
    open(PDF);
    const pane = (await pages()).closest<HTMLElement>("section");
    if (!pane) throw new Error("no pane");
    expect(pane.closest<HTMLElement>(".candidate-cv")?.style.getPropertyValue("--under-bars"), "beside a review it stays under them").toBe("60px");
    const stands = (top: number) => { pane.getBoundingClientRect = () => new DOMRect(0, top, 900, 700); };
    await screen.findByRole("button", { name: "Go to the first" });
    stands(650);
    press("Go to the first");
    expect(scroll).toHaveBeenLastCalledWith({ top: 582, behavior: "smooth" });
    stands(-40);
    press("SAP 1");
    expect(scroll).toHaveBeenLastCalledWith({ top: -108, behavior: "smooth" });
    stands(68);
    press("SAP 1");
    expect(scroll, "all of it is in the window already").toHaveBeenCalledTimes(2);
    topbar.remove();
  });

  it("stays as it is after Stop marking, only without the marks", async () => {
    const { onStop } = open(PDF);
    const shown = await pages();
    fireEvent.click(await screen.findByRole("button", { name: "Go to the first" }));
    press("Stop marking");
    expect(await pages(), "the very same pages").toBe(shown);
    expect(shown.dataset["words"]).toBe("");
    expect(document.querySelector(".marking, pre.extracted")).toBeNull();
    expect(onStop).toHaveBeenCalledTimes(1);
    press("Show text");
    expect(screen.getByText("text of cv.pdf")).toBeTruthy();
    expect(document.querySelector("mark")).toBeNull();
    press("Show original");
    expect((await pages()).dataset["words"]).toBe("");
  });

  it("is shown larger and smaller, and its text has no zoom", async () => {
    open(PDF);
    const shown = await pages();
    const size = () => screen.getByTitle("As wide as there is room").textContent;
    await waitFor(() => { expect(size()).toBe("93%"); });
    press("Bigger");
    expect([shown.dataset["zoom"], size()]).toEqual(["1", "100%"]);
    press("Smaller");
    expect(size()).toBe("90%");
    fireEvent.click(screen.getByTitle("As wide as there is room"));
    expect(shown.dataset["zoom"]).toBe("wide");
    press("Show text");
    expect(screen.queryByRole("button", { name: "Bigger" })).toBeNull();
    expect((await screen.findAllByText(/finance/i, { selector: "pre mark" })).length, "the words marked in it too").toBe(2);
  });

  it("says that a scan cannot be marked, and offers its text, marked", async () => {
    drawn.written = false;
    drawn.places = [];
    const { onStop } = open(PDF);
    await pages();
    expect(await screen.findByText("This CV is a picture: words cannot be marked on it.")).toBeTruthy();
    press("Show its text, marked");
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
    press("Stop marking");
    expect((await pages()).dataset["words"], "the scan again, not its text").toBe("");
    expect(document.querySelector("pre.extracted, .marking")).toBeNull();
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("shows a photo of a CV as it is, with its text to look in", async () => {
    open(cv("cv.png", "image/png"));
    await waitFor(() => { expect(document.querySelector("img")?.getAttribute("src")).toBe("blob:cv"); });
    expect(await screen.findByText("This CV is a picture: words cannot be marked on it.")).toBeTruthy();
    press("Show its text, marked");
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
  });

  it("shows a picture no browser can draw as its text, marked, and says so after Stop marking", async () => {
    open(cv("IMG_0042.HEIC", "image/heic"));
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
    press("Stop marking");
    expect(await screen.findByText(/iPhone picture \(HEIC\): browsers cannot show it here/)).toBeTruthy();
  });

  it("shows a file it cannot draw (a password on it) in the browser's own viewer, and offers its text", async () => {
    drawn.fails = true;
    open(PDF);
    expect(await screen.findByTitle("cv.pdf")).toBeTruthy();
    expect(await screen.findByText("Words cannot be marked on this file.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Bigger" }), "the viewer has its own").toBeNull();
    press("Show its text, marked");
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
  });

  it("says when none of the words are in this file", async () => {
    open(PDF, { found: ok({ parts: [{ text: "Led a team.", match: false }], matches: 0 }) });
    expect((await pages()).dataset["words"]).toBe("");
    expect((await screen.findByText(/None of the words of/)).textContent).toBe("None of the words of finance OR SAP are in this file");
    expect(bar().getAllByRole("button").map((b) => b.textContent), "nothing to go to").toEqual(["Stop marking"]);
  });

  it("offers its text where its pages write the words in another way", async () => {
    drawn.places = [];
    open(PDF);
    expect((await screen.findByText(/were not found on these pages/)).textContent).toBe("The words of finance OR SAP were not found on these pages.");
    press("Show its text, marked");
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
  });

  it("stays open where it was read when it is renamed or made the main CV", async () => {
    const { becomes } = open(PDF);
    const shown = await pages();
    fireEvent.click(await screen.findByRole("button", { name: "Go to the first" }));
    await becomes({ ...PDF, fileName: "Main CV.pdf", updatedAt: "2026-12-01T00:00:00Z" });
    expect(await pages("Main CV.pdf"), "the very same pages").toBe(shown);
    expect(shown.dataset["at"]).toBe("0");
    expect(fetchFile).toHaveBeenCalledTimes(1);
  });

  it("is shown all the same when the words cannot be looked up", async () => {
    open(PDF, { found: failure("INTERNAL", "Something went wrong on our side.", undefined, 500) });
    expect(await pages()).toBeTruthy();
    expect(await screen.findByRole("alert")).toBeTruthy();
    press("Stop marking");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a Word CV opened from a search", () => {
  const word = (pdfStatus: Document["pdfStatus"]) => cv("cv.docx", WORD, { pdfStatus });

  it("shows its text, marked, until its pages are made, then those", async () => {
    const { becomes } = open(word("queued"));
    expect(await screen.findByText("SAP", { selector: "pre mark" })).toBeTruthy();
    expect(screen.getByText(/Making a preview of the Word file/)).toBeTruthy();
    await becomes(word("ready"));
    await waitFor(async () => { expect((await pages("cv.docx")).dataset["words"]).toBe("finance,sap"); });
    expect(fetchFile).toHaveBeenCalledWith("/v1/documents/doc_1/pdf", "application/pdf", expect.anything());
    expect(document.querySelector("pre.extracted")).toBeNull();
  });

  it("is read again once its pages are made anew", async () => {
    const { becomes } = open(word("ready"));
    await pages("cv.docx");
    await becomes({ ...word("ready"), updatedAt: "2026-12-01T00:00:00Z" });
    await waitFor(() => { expect(fetchFile).toHaveBeenCalledTimes(2); });
    expect(await pages("cv.docx")).toBeTruthy();
  });

  it("keeps to its text after Stop marking while there is nothing else to show", async () => {
    const { becomes } = open(word("queued"));
    await screen.findByText("SAP", { selector: "pre mark" });
    press("Stop marking");
    expect(screen.getByText("text of cv.docx")).toBeTruthy();
    expect(document.querySelector("mark, .marking")).toBeNull();
    await becomes(word("ready"));
    expect((await pages("cv.docx")).dataset["words"]).toBe("");
  });
});

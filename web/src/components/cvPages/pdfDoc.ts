// The program that draws a PDF's pages inside HyPlug (pdf.js, Apache-2.0),
// fetched the first time a CV is shown beside a list, never before. One worker
// reads every CV: starting one takes longer than reading a CV.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";

export type PdfDoc = PDFDocumentProxy;
export type PdfPage = PDFPageProxy;
type Library = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type Ready = { pdfjs: Library; worker: InstanceType<Library["PDFWorker"]> };

/** A page at 100 %: a PDF counts in points (72 to the inch), a screen in pixels (96). */
export const PIXELS = 96 / 72;

let ready: Promise<Ready> | null = null;

async function load(): Promise<Ready> {
  // The build for browsers a few years old, its worker as a file of HyPlug's own: the page's security rules run no other.
  const [pdfjs, { default: Reader }] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker"),
  ]);
  return { pdfjs, worker: new pdfjs.PDFWorker({ port: new Reader() as unknown as null }) };
}

/** The library, fetched once (again after a fetch that failed, when the connection dropped). */
export function pdfLibrary(): Promise<Ready> {
  ready ??= load().catch((e: unknown) => { ready = null; throw e; });
  return ready;
}

/** Opens a PDF. Let go of it with closePdf when it is no longer shown. */
export async function openPdf(file: Blob): Promise<PdfDoc> {
  const { pdfjs, worker } = await pdfLibrary();
  const files = new URL(__PDF_FILES__, document.baseURI).href;
  return pdfjs.getDocument({
    data: await file.arrayBuffer(), worker,
    // Fetched only for a CV that needs them (web/pdfFiles.ts).
    cMapUrl: `${files}cmaps/`, standardFontDataUrl: `${files}standard_fonts/`, wasmUrl: `${files}wasm/`,
    useWasm: false, // the page's security rules run none
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  }).promise;
}

/** Lets go of a PDF and all it holds; the worker stays for the next one. */
export function closePdf(doc: PdfDoc): void {
  doc.loadingTask.destroy().catch(() => undefined);
}

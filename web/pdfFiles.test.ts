// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { ViteDevServer } from "vite";
import { describe, expect, it, vi } from "vitest";

import { pdfFiles, pdfFilesOf } from "./pdfFiles";

const library = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const { version } = JSON.parse(readFileSync(join(library, "package.json"), "utf8")) as { version: string };

describe("the CV viewer's own files", () => {
  it("are the letter tables, the stand-in fonts and the scan readers without WebAssembly, each with its licence, under the library's version", () => {
    const { folder, files } = pdfFilesOf(library);
    expect(folder).toBe(`assets/pdfjs-${version}`);
    const names = [...files.keys()].map((n) => n.replace(`${folder}/`, ""));
    for (const wanted of ["cmaps/UniGB-UCS2-H.bcmap", "standard_fonts/LiberationSans-Regular.ttf", "standard_fonts/FoxitSerif.pfb",
      "wasm/jbig2_nowasm_fallback.js", "wasm/openjpeg_nowasm_fallback.js", "cmaps/LICENSE"]) expect(names).toContain(wanted);
    for (const part of ["standard_fonts", "wasm"]) expect(names.some((n) => n.startsWith(`${part}/LICENSE`)), `${part}'s licence`).toBe(true);
    expect(names.some((n) => n.endsWith(".wasm")), "HyPlug's security rules run no WebAssembly").toBe(false);
    for (const [name, path] of files) expect(existsSync(path), name).toBe(true);
  });

  it("go into the built app, which knows where they are", () => {
    const plugin = pdfFiles();
    const config = plugin.config as () => { define: Record<string, string> };
    expect(config().define.__PDF_FILES__).toBe(JSON.stringify(`/assets/pdfjs-${version}/`));
    const emitted: { type: string; fileName: string; source: Buffer }[] = [];
    (plugin.generateBundle as unknown as (this: { emitFile: (f: never) => void }) => void).call({ emitFile: (f: never) => { emitted.push(f); } });
    expect(emitted).toHaveLength(pdfFilesOf(library).files.size);
    const font = emitted.find((f) => f.fileName === `assets/pdfjs-${version}/standard_fonts/LiberationSans-Regular.ttf`);
    expect(font?.type).toBe("asset");
    expect(font?.source.equals(readFileSync(join(library, "standard_fonts/LiberationSans-Regular.ttf")))).toBe(true);
  });

  it("are served while developing, and nothing else of the library is", () => {
    const uses: ((req: IncomingMessage, res: ServerResponse, next: () => void) => void)[] = [];
    (pdfFiles().configureServer as (server: ViteDevServer) => void)({ middlewares: { use: (f: never) => { uses.push(f); } } } as unknown as ViteDevServer);
    const get = (url: string) => {
      const setHeader = vi.fn(), end = vi.fn(), next = vi.fn();
      uses[0]?.({ url } as unknown as IncomingMessage, { setHeader, end } as unknown as ServerResponse, next);
      return { setHeader, end, next };
    };
    const reader = get(`/assets/pdfjs-${version}/wasm/jbig2_nowasm_fallback.js?import`);
    expect(reader.setHeader).toHaveBeenCalledWith("Content-Type", "text/javascript");
    expect(reader.end).toHaveBeenCalledTimes(1);
    expect(reader.next).not.toHaveBeenCalled();
    for (const other of ["/", `/assets/pdfjs-${version}/package.json`, `/assets/pdfjs-${version}/cmaps/../package.json`]) {
      const answer = get(other);
      expect(answer.end, other).not.toHaveBeenCalled();
      expect(answer.next, other).toHaveBeenCalledTimes(1);
    }
  });
});

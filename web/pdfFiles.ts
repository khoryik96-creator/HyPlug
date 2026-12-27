// What the CV viewer (pdf.js: src/components/cvPages) fetches only for a CV
// that needs it, added to the app as plain files: tables of Chinese, Japanese
// and Korean letters, stand-ins for the fonts a PDF may name without holding
// them, and the readers of three kinds of scan (JBIG2, fax and JPEG 2000)
// that need no WebAssembly, which the page's security rules do not run. The
// folder is named after the library's version, so an update never mixes two.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";

/** The folders of the library, and which of their files (their licences go with them). */
const FOLDERS: Record<string, RegExp> = {
  cmaps: /\.bcmap$|^LICENSE/,
  standard_fonts: /\.(pfb|ttf)$|^LICENSE/,
  wasm: /_nowasm_fallback\.js$|^LICENSE/,
};

/** The library's files the app serves: address (from the site's root) to the file. */
export function pdfFilesOf(library: string): { folder: string; files: Map<string, string> } {
  const { version } = JSON.parse(readFileSync(join(library, "package.json"), "utf8")) as { version: string };
  const folder = `assets/pdfjs-${version}`;
  const files = new Map<string, string>();
  for (const [name, wanted] of Object.entries(FOLDERS)) {
    for (const file of readdirSync(join(library, name)).sort()) {
      if (wanted.test(file)) files.set(`${folder}/${name}/${file}`, join(library, name, file));
    }
  }
  return { folder, files };
}

/** Serves the files while developing and adds them to the built app; the app knows where (__PDF_FILES__). */
export function pdfFiles(library = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"))): Plugin {
  const { folder, files } = pdfFilesOf(library);
  return {
    name: "hiringplug-pdf-files",
    config: () => ({ define: { __PDF_FILES__: JSON.stringify(`/${folder}/`) } }),
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = files.get((req.url ?? "").split("?")[0]?.slice(1) ?? "");
        if (!path) { next(); return; }
        res.setHeader("Content-Type", path.endsWith(".js") ? "text/javascript" : "application/octet-stream");
        res.end(readFileSync(path));
      });
    },
    generateBundle() {
      for (const [fileName, path] of files) this.emitFile({ type: "asset", fileName, source: readFileSync(path) });
    },
  };
}

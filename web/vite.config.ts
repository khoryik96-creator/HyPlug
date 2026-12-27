import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";

import { appVersion } from "./appVersion.ts";
import { companionStore } from "./companionStore.ts";
import { companionZip } from "./companionZip.ts";
import { pdfFiles } from "./pdfFiles.ts";
import { securityHeaders } from "./securityHeaders.ts";
import { whatsNew } from "./whatsNew.ts";

// In development the API runs on :8080 (`task dev`); Vite proxies to it so
// the browser sees one origin. HP_DEV_API points it elsewhere (two copies of
// the app side by side, e.g. http://localhost:8081).
const api = process.env.HP_DEV_API ?? "http://localhost:8080";

export default defineConfig({
  // HyPlug's version (the VERSION file, raised with every update): in the top bar and in
  // /version.json, which open tabs ask to learn of an update. The LinkedIn companion, zipped
  // for its download button (Settings › LinkedIn companion), and packaged for the Chrome Web
  // Store (uploaded by the owner). What's new in each version (docs/whats-new.md), shown after an update.
  // The files the CV viewer fetches for a CV that needs them (fonts, character tables, scan readers).
  plugins: [react(), appVersion(new URL("../VERSION", import.meta.url).pathname), whatsNew(new URL("../docs/whats-new.md", import.meta.url).pathname),
    companionZip(new URL("../extension/linkedin-companion/", import.meta.url).pathname),
    companionStore(new URL("../extension/linkedin-companion/", import.meta.url).pathname, new URL("../extension/store/", import.meta.url).pathname),
    pdfFiles()],
  server: {
    port: 5173,
    proxy: {
      "/v1": api,
      "/openapi.json": api,
    },
  },
  // `vite preview` serves the built app as nginx does: same proxy, same security headers.
  preview: {
    port: 4173,
    headers: securityHeaders(new URL("../deploy/security-headers.conf", import.meta.url).pathname),
    proxy: {
      "/v1": api,
      "/openapi.json": api,
    },
  },
  test: {
    environment: "jsdom",
    exclude: [...configDefaults.exclude, "e2e/**"], // browser tests: pnpm e2e
  },
});

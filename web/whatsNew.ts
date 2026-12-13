// HyPlug's What's new (docs/whats-new.md, one entry for each VERSION): read
// when the app is built into __WHATS_NEW__, the entries newest first, for the
// panel shown after an update and the full list in the top bar
// (src/components/whatsNew). A file written wrong stops the build, saying
// which line; whatsNew.test.ts checks the file has the current VERSION.
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

import { parseWhatsNew } from "./src/components/whatsNew/entries.ts";

export function whatsNew(listPath: string): Plugin {
  return {
    name: "hyplug-whats-new",
    config() {
      const entries = parseWhatsNew(readFileSync(listPath, "utf8"));
      return { define: { __WHATS_NEW__: JSON.stringify(entries) } };
    },
  };
}

// A pill button that opens a panel (Stages on a job, and the like) is lit while
// its panel is open, so it reads as the one to click again to close it.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });

it("lights a pill button while the panel it opens is open", () => {
  const style = document.createElement("style");
  style.textContent = ["theme.css", "styles.css", "search-reader.css"].map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  document.body.innerHTML = `<button class="pill-btn" aria-expanded="false" id="shut">Stages</button><button class="pill-btn" aria-expanded="true" id="open">Stages</button>`;
  // The rules that colour each one's background (jsdom does not work out var() colours).
  const lit = (id: string) => [...(style.sheet?.cssRules ?? [])].filter((r): r is CSSStyleRule => r instanceof CSSStyleRule)
    .filter((r) => r.style.getPropertyValue("background") !== "" || r.style.getPropertyValue("background-color") !== "")
    .filter((r) => r.selectorText.includes("pill-btn"))
    .filter((r) => r.selectorText.split(/,\s*(?![^(]*\))/).some((sel) => !sel.includes(":hover") && (document.getElementById(id) as HTMLElement).matches(sel)))
    .map((r) => r.selectorText);
  expect(lit("open").length).toBeGreaterThan(lit("shut").length);
});

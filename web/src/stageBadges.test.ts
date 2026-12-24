// A stage tag at Screening ("badge screening") is a tag like the others: the
// screening call's two-column page layout (.screening) never stretches it
// across the stage history or a job card, nor does an offer's line on one
// (article.offer) or an interview's box a tag at that stage.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });

it("keeps every stage tag inline, Screening too", () => {
  const style = document.createElement("style");
  style.textContent = ["theme.css", "styles.css"].map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  document.body.innerHTML = `<div class="screening" id="call"></div>`
    + ["applied", "screening", "submitted", "interview", "offer", "placed"].map((s) => `<span class="badge ${s}">${s}</span>`).join("");
  for (const tag of document.querySelectorAll<HTMLElement>(".badge")) expect(getComputedStyle(tag).display, tag.className).toBe("inline-flex");
  expect(getComputedStyle(document.getElementById("call") as HTMLElement).display, "the screening call's layout").toBe("grid");
});

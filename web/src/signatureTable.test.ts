// A signature's table, in its own box and in the message it is added to,
// shows as it is sent: none of the app's own cell room and grey lines, which
// no one who gets the email sees. A table in the message itself is as before.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });

it("draws a signature's table as a mail app does", () => {
  const style = document.createElement("style");
  style.textContent = ["theme.css", "styles.css"].map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  const table = '<table><tbody><tr><td>Dana Lim</td><td style="border-left: 2px solid red; padding: 0 0 0 12px">Northwind</td></tr><tr><td>x</td></tr></tbody></table>';
  document.body.innerHTML = `<section class="panel email-signature"><div class="rich-box">${table}</div></section>`
    + `<div class="rich-box"><div data-signature="true">${table}</div></div><div class="rich-box" id="message">${table}</div>`;
  const drawn = (box: string) => {
    const all = document.querySelector<HTMLElement>(`${box} table`), [plain, own] = document.querySelectorAll<HTMLElement>(`${box} td`);
    if (!all || !plain || !own) throw new Error("not rendered");
    return [getComputedStyle(all).borderTopWidth, getComputedStyle(all).borderCollapse, getComputedStyle(plain).paddingTop, getComputedStyle(plain).borderBottomWidth,
      getComputedStyle(own).paddingLeft, getComputedStyle(own).borderLeftWidth];
  };
  for (const box of [".email-signature .rich-box", "[data-signature]"]) expect(drawn(box), box).toEqual(["0px", "separate", "1px", "0px", "12px", "2px"]);
  expect(drawn("#message")[1]).toBe("collapse");
});

// A contact's email, mobile and office phone are one size on the contact
// card, side by side. The candidate card's big second and third figures
// (salary, notice) once made a contact's phone numbers almost twice the size
// of the email, and a wide email column left the mobile far from it.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });

function contactCard() {
  const style = document.createElement("style");
  style.textContent = ["theme.css", "styles.css", "candidate-workspace.css"]
    .map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  document.body.innerHTML = `<section class="banner candidate-banner contact-banner"><div class="banner-strip">
    <div><span class="label">Email</span><span class="figure small">siti.aminah@kenanga.example</span></div>
    <div><span class="label">Mobile</span><span class="figure small plate-phone">+60 12-884 2210</span></div>
    <div><span class="label">Office phone</span><span class="figure small">+60 3-2100 0000</span></div>
  </div></section>`;
}

it("shows a contact's email, mobile and office phone at one size", () => {
  contactCard();
  const sizes = [...document.querySelectorAll<HTMLElement>(".figure")].map((f) => getComputedStyle(f).fontSize);
  expect(sizes).toEqual(["14px", "14px", "14px"]);
});

it("puts a contact's mobile right after the email, and shows Copied without moving them", () => {
  contactCard();
  const strip = document.querySelector<HTMLElement>(".banner-strip");
  if (!strip) throw new Error("not rendered");
  // The email and the mobile are as wide as what they hold; the office phone takes what is left.
  expect(getComputedStyle(strip).gridTemplateColumns).toBe("minmax(0px, max-content) minmax(0px, max-content) minmax(140px, 1fr)");
  const done = document.createElement("span");
  done.className = "copy-done";
  document.querySelector(".figure")?.append(done);
  expect(getComputedStyle(done).position).toBe("absolute");
});

// A contact's email, mobile and office phone are one size on the contact
// card. The candidate card's big second and third figures (salary, notice)
// once made a contact's phone numbers almost twice the size of the email.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, expect, it } from "vitest";

afterEach(() => { document.head.innerHTML = ""; document.body.innerHTML = ""; });

it("shows a contact's email, mobile and office phone at one size", () => {
  const style = document.createElement("style");
  style.textContent = ["theme.css", "styles.css", "candidate-workspace.css"]
    .map((f) => readFileSync(join(process.cwd(), "src", f), "utf8")).join("\n");
  document.head.append(style);
  document.body.innerHTML = `<section class="banner candidate-banner contact-banner"><div class="banner-strip">
    <div><span class="label">Email</span><span class="figure small">siti.aminah@kenanga.example</span></div>
    <div><span class="label">Mobile</span><span class="figure small plate-phone">+60 12-884 2210</span></div>
    <div><span class="label">Office phone</span><span class="figure small">+60 3-2100 0000</span></div>
  </div></section>`;
  const sizes = [...document.querySelectorAll<HTMLElement>(".figure")].map((f) => getComputedStyle(f).fontSize);
  expect(sizes).toEqual(["14px", "14px", "14px"]);
});

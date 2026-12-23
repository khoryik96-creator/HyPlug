// Pictures by their id: a company's banner from those loaded already, one of
// a person's signature fetched, also in an Outlook draft opened again, whose
// pictures come back as the email's own parts (cid:) no page can show (1.254.6).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as pictureUrl from "./pictureUrl";
import { showBanners } from "./richText";

const OWN = "ebn_01jdx3p4q5r6s7t8v9w0x1y2z3";
const BANNER = "ebn_01jdx3p4q5r6s7t8v9w0x1y2z4";
const message = (html: string) => { const el = document.createElement("div"); el.innerHTML = html; return el; };
const src = (el: HTMLElement) => el.querySelector("img")?.getAttribute("src");

describe("showBanners", () => {
  let fetched: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { fetched = vi.spyOn(pictureUrl, "pictureUrl").mockImplementation((id) => Promise.resolve(`blob:${id}`)); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("fetches a signature's picture by its id in a draft opened again", async () => {
    const el = message(`<img src="cid:${OWN}" data-banner-id="${OWN}" width="300">`);
    const later = vi.fn();
    showBanners(el, { [BANNER]: "blob:company" }, later);
    await vi.waitFor(() => { expect(src(el)).toBe(`blob:${OWN}`); });
    expect(later).toHaveBeenCalledOnce();
    showBanners(el, {}, later); // shown already: not asked for again
    expect(fetched).toHaveBeenCalledOnce();
  });

  it("shows a company's banner from those loaded, and one that came meanwhile is left as it is", async () => {
    const el = message(`<img src="cid:${BANNER}" data-banner-id="${BANNER}">`);
    showBanners(el, { [BANNER]: "blob:company" });
    expect(src(el)).toBe("blob:company");
    expect(fetched).not.toHaveBeenCalled();

    const draft = message(`<img src="cid:${BANNER}" data-banner-id="${BANNER}">`); // opened before the banners are loaded
    const later = vi.fn();
    showBanners(draft, {}, later);
    showBanners(draft, { [BANNER]: "blob:company" }, later);
    await Promise.resolve();
    await Promise.resolve();
    expect(src(draft)).toBe("blob:company");
    expect(later).not.toHaveBeenCalled();
  });
});

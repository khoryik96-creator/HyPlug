// How wide a picture is shown: as it was where it was copied from, never
// blown up to its own size (1.254.6).
import { afterEach, describe, expect, it, vi } from "vitest";

import { readyPicture } from "./pictures";

/** A picture of this size (jsdom loads none). */
function pictureOf(width: number, height: number) {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:picture", revokeObjectURL: () => undefined }));
  vi.stubGlobal("Image", class {
    naturalWidth = width;
    naturalHeight = height;
    onload = () => undefined;
    set src(_: string) { queueMicrotask(() => { this.onload(); }); }
  });
  return new File(["x"], "linkedin.png", { type: "image/png" });
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("a picture made ready", () => {
  it("draws a line made of a dot of colour as the line it was, not as a square as high as it is wide", async () => {
    const drew: number[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: (...a: number[]) => { drew.push(a.slice(1)); } } as unknown as null);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => { done(new Blob(["line"], { type: "image/png" })); });
    const ready = await readyPicture(pictureOf(1, 1), "Line", 480, { height: 2, most: undefined });
    expect(drew).toEqual([[0, 0, 960, 4]]);
    expect([ready.width, await ready.file.text()]).toEqual([480, "line"]);
    drew.length = 0;
    await readyPicture(pictureOf(480, 2), "Line", 480, { height: 2, most: undefined }); // its own proportions: as it is
    await readyPicture(pictureOf(1200, 300), "Banner", 480, { height: 60, most: undefined }); // a picture to look at keeps its own
    expect(drew).toEqual([]);
  });

  const width = async (blob: Blob, ...asked: [number?, { height?: number; most?: number }?]) =>
    (await readyPicture(blob, "Picture", asked[0], { height: asked[1]?.height, most: asked[1]?.most })).width;

  it("is as wide as its height makes it, by its own proportions", async () => {
    const icon = pictureOf(96, 96);
    expect(await width(icon, undefined, { height: 24 })).toBe(24);
    expect(await width(pictureOf(400, 100), undefined, { height: 40 })).toBe(160);
  });

  it("is no wider than its max-width, and its own size when nothing is said", async () => {
    const icon = pictureOf(96, 96);
    expect(await width(icon, undefined, { most: 24 })).toBe(24);
    expect(await width(icon, undefined, { height: 48, most: 24 })).toBe(24);
    expect(await width(icon, undefined, { most: 200 })).toBe(96);
    expect(await width(icon)).toBe(96);
    expect(await width(icon, 60, { height: 24 })).toBe(60);
    expect(await width(pictureOf(2000, 500))).toBe(600); // as wide as an email
  });
});

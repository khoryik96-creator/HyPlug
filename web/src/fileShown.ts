// Which files the browser shows in the page (a PDF, or a picture it can
// draw). Pictures Chrome and Edge cannot draw, an iPhone picture in Apple's
// HEIC format (1.118.0) or a scan in TIFF, are read for their text like any
// picture, but offered to download instead of shown broken.
export const HEIC = "image/heic";

/** The pictures every browser draws in a page (of those uploads may be). */
const DRAWN = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp"]);

/** Whether the page can show this file as it is. */
export const browserShows = (contentType: string): boolean => contentType === "application/pdf" || DRAWN.has(contentType);

/** Said where a picture the browser cannot draw would be shown. */
export function notShown(contentType: string): string {
  const what = contentType === HEIC ? "An iPhone picture (HEIC)" : contentType === "image/tiff" ? "A TIFF picture" : "This picture";
  return `${what}: browsers cannot show it here. Download it to look at it; its text is read all the same.`;
}
